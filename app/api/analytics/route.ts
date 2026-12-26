import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

export async function GET() {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const today = new Date()
  const firstDay = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 29))

  const [contacts, leads, guests, optedIn, sent, delivered, read, failed, dailyMessages] = await Promise.all([
    auth.supabase.from('contacts').select('id', { count: 'exact', head: true }),
    auth.supabase.from('contacts').select('id', { count: 'exact', head: true }).eq('category', 'Lead'),
    auth.supabase.from('contacts').select('id', { count: 'exact', head: true }).eq('category', 'Guest'),
    auth.supabase.from('contacts').select('id', { count: 'exact', head: true }).eq('opted_in', true).not('consent_at', 'is', null),
    auth.supabase.from('messages').select('id', { count: 'exact', head: true }).eq('direction', 'outbound').gte('created_at', since),
    auth.supabase.from('messages').select('id', { count: 'exact', head: true }).eq('direction', 'outbound').eq('status', 'delivered').gte('created_at', since),
    auth.supabase.from('messages').select('id', { count: 'exact', head: true }).eq('direction', 'outbound').eq('status', 'read').gte('created_at', since),
    auth.supabase.from('messages').select('id', { count: 'exact', head: true }).eq('direction', 'outbound').eq('status', 'failed').gte('created_at', since),
    auth.supabase.from('messages').select('created_at').eq('direction', 'outbound').gte('created_at', since).limit(10000),
  ])
  const results = [contacts, leads, guests, optedIn, sent, delivered, read, failed, dailyMessages]
  if (results.some((result) => result.error)) return apiError('Unable to calculate workspace analytics.', 500)

  const dailySent = Array.from({ length: 30 }, () => 0)
  for (const message of dailyMessages.data ?? []) {
    const index = Math.floor((new Date(message.created_at).getTime() - firstDay.getTime()) / 86400000)
    if (index >= 0 && index < dailySent.length) dailySent[index]++
  }

  return NextResponse.json({
    analytics: {
      contacts: contacts.count ?? 0,
      leads: leads.count ?? 0,
      guests: guests.count ?? 0,
      optedIn: optedIn.count ?? 0,
      sent: sent.count ?? 0,
      delivered: delivered.count ?? 0,
      read: read.count ?? 0,
      failed: failed.count ?? 0,
      dailySent,
    },
  })
}
