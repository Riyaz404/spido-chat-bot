import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { after, NextResponse } from 'next/server'
import { claimAndProcessAutomationRun, enqueueAutomationForInbound } from '@/lib/automation-runtime'

export const maxDuration = 60

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validSignature(rawBody: string, header: string | null, secret: string) {
  if (!header?.startsWith('sha256=')) return false
  const received = Buffer.from(header.slice(7), 'hex')
  const expected = createHmac('sha256', secret).update(rawBody).digest()
  return received.length === expected.length && timingSafeEqual(received, expected)
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const mode = searchParams.get('hub.mode')
  const token = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')
  const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN

  if (!expectedToken) return NextResponse.json({ error: 'Webhook verification token is not configured.' }, { status: 503 })
  if (mode === 'subscribe' && token === expectedToken && challenge) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  return NextResponse.json({ error: 'Webhook verification failed.' }, { status: 403 })
}

export async function POST(request: Request) {
  const appSecret = process.env.WHATSAPP_APP_SECRET
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const ownerId = process.env.SUPABASE_OWNER_USER_ID
  if (!appSecret || !supabaseUrl || !serviceRoleKey || !ownerId) {
    return NextResponse.json({ error: 'Webhook server configuration is incomplete.' }, { status: 503 })
  }

  const rawBody = await request.text()
  if (!validSignature(rawBody, request.headers.get('x-hub-signature-256'), appSecret)) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 })
  }

  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid webhook JSON.' }, { status: 400 })
  }
  if (!isRecord(payload) || !Array.isArray(payload.entry)) {
    return NextResponse.json({ error: 'Unsupported webhook payload.' }, { status: 400 })
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const eventKey = createHash('sha256').update(rawBody).digest('hex')
  const { error: eventError } = await supabase.from('whatsapp_webhook_events').upsert({
    event_key: eventKey,
    event_type: 'whatsapp',
    payload,
  }, { onConflict: 'event_key', ignoreDuplicates: true })
  if (eventError) return NextResponse.json({ error: 'Unable to persist webhook event.' }, { status: 500 })

  const automationRunIds: string[] = []
  for (const entryValue of payload.entry) {
    if (!isRecord(entryValue) || !Array.isArray(entryValue.changes)) continue
    for (const changeValue of entryValue.changes) {
      if (!isRecord(changeValue) || !isRecord(changeValue.value)) continue
      const value = changeValue.value

      if (Array.isArray(value.statuses)) {
        for (const statusValue of value.statuses) {
          if (!isRecord(statusValue) || typeof statusValue.id !== 'string' || typeof statusValue.status !== 'string') continue
          if (!['sent', 'delivered', 'read', 'failed'].includes(statusValue.status)) continue
          const { data: message, error: messageLookupError } = await supabase.from('messages')
            .select('status')
            .eq('user_id', ownerId)
            .eq('whatsapp_message_id', statusValue.id)
            .maybeSingle()
          if (messageLookupError) return NextResponse.json({ error: 'Unable to locate the message status record.' }, { status: 500 })
          if (!message) continue

          const rank: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 }
          const nextStatus = rank[message.status] > rank[statusValue.status] ? message.status : statusValue.status
          const { error: messageUpdateError } = await supabase.from('messages')
            .update({ status: nextStatus })
            .eq('user_id', ownerId)
            .eq('whatsapp_message_id', statusValue.id)
          if (messageUpdateError) return NextResponse.json({ error: 'Unable to save message status.' }, { status: 500 })

          const { data: recipient, error: recipientUpdateError } = await supabase.from('campaign_recipients')
            .update({ status: nextStatus })
            .eq('user_id', ownerId)
            .eq('whatsapp_message_id', statusValue.id)
            .select('campaign_id')
            .maybeSingle()
          if (recipientUpdateError) return NextResponse.json({ error: 'Unable to save campaign recipient status.' }, { status: 500 })
          if (recipient) {
            const { data: statuses, error: statusesError } = await supabase.from('campaign_recipients')
              .select('status')
              .eq('user_id', ownerId)
              .eq('campaign_id', recipient.campaign_id)
            if (statusesError) return NextResponse.json({ error: 'Unable to refresh campaign delivery totals.' }, { status: 500 })
            const recipientStatuses = statuses ?? []
            const sentCount = recipientStatuses.filter((item) => ['sent', 'delivered', 'read'].includes(item.status)).length
            const failedCount = recipientStatuses.filter((item) => item.status === 'failed').length
            const inProgress = recipientStatuses.some((item) => ['pending', 'processing'].includes(item.status))
            const { error: campaignUpdateError } = await supabase.from('campaigns')
              .update({
                sent_count: sentCount,
                failed_count: failedCount,
                status: inProgress ? 'sending' : failedCount ? 'failed' : 'completed',
              })
              .eq('user_id', ownerId)
              .eq('id', recipient.campaign_id)
            if (campaignUpdateError) return NextResponse.json({ error: 'Unable to update campaign delivery totals.' }, { status: 500 })
          }
        }
      }

      if (!Array.isArray(value.messages)) continue
      const profileName = Array.isArray(value.contacts) && isRecord(value.contacts[0]) && isRecord(value.contacts[0].profile)
        ? value.contacts[0].profile.name
        : undefined

      for (const incomingValue of value.messages) {
        if (!isRecord(incomingValue) || typeof incomingValue.from !== 'string' || typeof incomingValue.id !== 'string') continue
        const phone = `+${incomingValue.from}`
        const name = typeof profileName === 'string' && profileName.trim() ? profileName.trim() : phone

        const { data: existingContact, error: contactLookupError } = await supabase.from('contacts')
          .select('id')
          .eq('user_id', ownerId)
          .eq('phone_e164', phone)
          .maybeSingle()
        if (contactLookupError) return NextResponse.json({ error: 'Unable to locate the incoming contact.' }, { status: 500 })

        let contactId = existingContact?.id
        if (!contactId) {
          const { data: newContact, error } = await supabase.from('contacts')
            .insert({
              user_id: ownerId,
              name,
              phone_e164: phone,
              category: 'Lead',
              status: 'New inbound',
              source: 'WhatsApp',
              opted_in: false,
            })
            .select('id')
            .single()
          if (error) return NextResponse.json({ error: 'Unable to create the incoming contact.' }, { status: 500 })
          contactId = newContact.id
        }

        const { data: conversation, error: conversationError } = await supabase.from('conversations')
          .upsert({
            user_id: ownerId,
            contact_id: contactId,
            status: 'open',
            last_message_at: new Date().toISOString(),
          }, { onConflict: 'user_id,contact_id' })
          .select('id')
          .single()
        if (conversationError) return NextResponse.json({ error: 'Unable to open the incoming conversation.' }, { status: 500 })

        const textBody = isRecord(incomingValue.text) && typeof incomingValue.text.body === 'string'
          ? incomingValue.text.body
          : isRecord(incomingValue.interactive) && isRecord(incomingValue.interactive.button_reply) && typeof incomingValue.interactive.button_reply.title === 'string'
            ? incomingValue.interactive.button_reply.title
            : isRecord(incomingValue.interactive) && isRecord(incomingValue.interactive.list_reply) && typeof incomingValue.interactive.list_reply.title === 'string'
              ? incomingValue.interactive.list_reply.title
              : `[${typeof incomingValue.type === 'string' ? incomingValue.type : 'Unsupported'} message]`
        const { data: storedMessage, error: messageError } = await supabase.from('messages').upsert({
          user_id: ownerId,
          conversation_id: conversation.id,
          whatsapp_message_id: incomingValue.id,
          direction: 'inbound',
          message_type: typeof incomingValue.type === 'string' ? incomingValue.type : 'unknown',
          body: textBody.slice(0, 4096),
          status: 'received',
        }, { onConflict: 'user_id,whatsapp_message_id', ignoreDuplicates: true })
          .select('id')
          .maybeSingle()
        if (messageError) return NextResponse.json({ error: 'Unable to save incoming message.' }, { status: 500 })
        if (storedMessage) {
          try {
            const runId = await enqueueAutomationForInbound(supabase, ownerId, conversation.id, storedMessage.id)
            if (runId) automationRunIds.push(runId)
          } catch (error) {
            console.error('Unable to queue incoming WhatsApp bot flow', error)
            return NextResponse.json({ error: 'Unable to queue the incoming message for automation.' }, { status: 500 })
          }
        }
      }
    }
  }

  if (automationRunIds.length) {
    after(async () => {
      for (const runId of automationRunIds) {
        try {
          await claimAndProcessAutomationRun(supabase, runId)
        } catch (error) {
          console.error('Incoming WhatsApp bot flow failed', runId, error)
        }
      }
    })
  }

  return NextResponse.json({ received: true })
}
