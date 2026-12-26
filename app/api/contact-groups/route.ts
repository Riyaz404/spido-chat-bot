import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

const PAGE_SIZE = 1000

export async function GET() {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const { data: groups, error: groupsError } = await auth.supabase
    .from('contact_groups')
    .select('id,name')
    .order('name')
  if (groupsError) return apiError('Unable to load contact groups. Run the latest Supabase schema.', 500)

  const memberships: Array<{ group_id: string; contact_id: string }> = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await auth.supabase
      .from('contact_group_memberships')
      .select('group_id,contact_id')
      .range(offset, offset + PAGE_SIZE - 1)
    if (error) return apiError('Unable to load contact group memberships.', 500)
    memberships.push(...data)
    if (data.length < PAGE_SIZE) break
  }

  return NextResponse.json({
    groups: groups.map((group) => ({
      id: group.id,
      name: group.name,
      contactIds: memberships
        .filter((membership) => membership.group_id === group.id)
        .map((membership) => membership.contact_id),
    })),
  })
}
