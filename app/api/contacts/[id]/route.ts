import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

const categories = ['Lead', 'Guest', 'Customer'] as const

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return apiError('Request body must be valid JSON.')
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return apiError('Invalid contact update.')

  const input = body as Record<string, unknown>
  const update: Record<string, unknown> = {}
  if (typeof input.category === 'string' && categories.includes(input.category as typeof categories[number])) {
    update.category = input.category
    update.status = input.category === 'Customer' ? 'Converted' : input.category === 'Guest' ? 'New guest' : 'New'
  }
  if (typeof input.status === 'string' && input.status.trim() && input.status.length <= 120) update.status = input.status.trim()
  if (typeof input.optedIn === 'boolean') {
    if (input.optedIn) {
      if (typeof input.consentSource !== 'string' || !input.consentSource.trim()) {
        return apiError('A consent source is required to record WhatsApp opt-in.')
      }
      update.opted_in = true
      update.consent_source = input.consentSource.trim().slice(0, 200)
      update.consent_at = new Date().toISOString()
    } else {
      update.opted_in = false
      update.consent_at = null
    }
  }
  if (!Object.keys(update).length) return apiError('No valid contact changes were provided.')

  const { id } = await params
  const { data, error } = await auth.supabase
    .from('contacts')
    .update(update)
    .eq('id', id)
    .select('id,name,phone_e164,email,city,category,status,source,opted_in,consent_source,consent_at,created_at')
    .maybeSingle()

  if (error) return apiError('Unable to update contact.', 500)
  if (!data) return apiError('Contact not found.', 404)
  return NextResponse.json({ contact: { ...data, phone: data.phone_e164 } })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const { id } = await params
  const { data, error } = await auth.supabase
    .from('contacts')
    .delete()
    .eq('id', id)
    .eq('user_id', auth.user.id)
    .select('id')

  if (error) return apiError('Supabase could not delete this contact. Check the contacts table DELETE grant and RLS policy.', 500)
  if (!data.length) return apiError('Contact was not deleted. It may not exist or may be blocked by the contacts DELETE policy.', 404)
  return NextResponse.json({ success: true })
}
