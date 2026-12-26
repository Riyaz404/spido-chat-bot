import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const { id } = await params
  const deleteContacts = new URL(request.url).searchParams.get('deleteContacts') === 'true'

  if (deleteContacts) {
    const { data, error } = await auth.supabase.rpc('delete_contact_group_and_contacts', {
      p_group_id: id,
    })
    if (error) {
      if (error.message?.includes('Contact group not found')) {
        return apiError('Contact group not found.', 404)
      }
      return apiError('Supabase could not delete every contact in this group. Verify the contacts DELETE grant and RLS policy, then apply the latest supabase/schema.sql.', 500)
    }
    if (typeof data !== 'number') return apiError('Supabase did not confirm the group deletion. Apply the latest supabase/schema.sql.', 500)
    return NextResponse.json({ success: true, deletedContacts: data })
  }

  const { error, count } = await auth.supabase
    .from('contact_groups')
    .delete({ count: 'exact' })
    .eq('id', id)
    .eq('user_id', auth.user.id)
  if (error) return apiError('Unable to delete the contact group.', 500)
  if (!count) return apiError('Contact group not found.', 404)
  return NextResponse.json({ success: true, deletedContacts: 0 })
}
