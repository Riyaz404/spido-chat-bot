import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

export async function GET() {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const { data, error } = await auth.supabase
    .from('conversations')
    .select('id,status,handoff_requested_at,last_message_at,contact:contacts(id,name,phone_e164,email,city,category,status,source,opted_in,consent_source,consent_at),messages(id,direction,body,status,created_at)')
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .limit(200)

  if (error) return apiError('Unable to load conversations.', 500)
  return NextResponse.json({ conversations: data })
}
