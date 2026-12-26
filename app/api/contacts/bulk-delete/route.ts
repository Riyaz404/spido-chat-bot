import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

export async function POST(request: Request) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return apiError('Request body must be valid JSON.')
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return apiError('Invalid bulk-delete request.')
  }

  const contactIds = (body as { contactIds?: unknown }).contactIds
  if (!Array.isArray(contactIds) || contactIds.length < 1 || contactIds.length > 500
    || contactIds.some((id) => typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id))) {
    return apiError('Select between 1 and 500 valid contacts.')
  }

  const ids = [...new Set(contactIds)]
  const { data, error } = await auth.supabase
    .from('contacts')
    .delete()
    .eq('user_id', auth.user.id)
    .in('id', ids)
    .select('id')

  if (error) return apiError('Supabase could not delete the selected contacts. Check the contacts table DELETE grant and RLS policy.', 500)
  const deletedIds = data.map((contact) => contact.id)
  if (!deletedIds.length) {
    return apiError('Supabase deleted no selected contacts. The records may be missing or blocked by the contacts DELETE policy.', 403)
  }
  return NextResponse.json({ success: true, deleted: deletedIds.length, deletedIds })
}
