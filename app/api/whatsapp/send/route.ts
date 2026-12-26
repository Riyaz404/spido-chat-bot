import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'
import { getMetaConfig, MetaApiError, metaRequest } from '@/lib/meta'

type SendInput = {
  contactId?: unknown
  text?: unknown
  templateName?: unknown
  templateLanguage?: unknown
  parameters?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function POST(request: Request) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  let input: SendInput
  try {
    input = await request.json() as SendInput
  } catch {
    return apiError('Request body must be valid JSON.')
  }
  if (typeof input.contactId !== 'string') return apiError('A contact is required.')

  const { data: contact, error: contactError } = await auth.supabase
    .from('contacts')
    .select('id,phone_e164,opted_in,consent_at')
    .eq('id', input.contactId)
    .maybeSingle()
  if (contactError) return apiError('Unable to load recipient.', 500)
  if (!contact) return apiError('Recipient not found.', 404)

  const isTemplate = typeof input.templateName === 'string' && input.templateName.length > 0
  const text = typeof input.text === 'string' ? input.text.trim() : ''
  if (!isTemplate && (!text || text.length > 4096)) return apiError('Message text must contain 1–4096 characters.')

  let templateLanguage = typeof input.templateLanguage === 'string' ? input.templateLanguage : 'en_US'
  if (isTemplate) {
    if (!contact.opted_in || !contact.consent_at) {
      return apiError('An explicit recorded WhatsApp opt-in is required before sending a template.', 403)
    }
    const { data: template, error } = await auth.supabase
      .from('whatsapp_templates')
      .select('name,language,status')
      .eq('name', input.templateName)
      .eq('language', templateLanguage)
      .maybeSingle()
    if (error) return apiError('Unable to verify the approved template.', 500)
    if (!template || template.status.toUpperCase() !== 'APPROVED') {
      return apiError('Select a template currently approved in WhatsApp Manager.', 400)
    }
    templateLanguage = template.language
  } else {
    const { data: conversation, error } = await auth.supabase
      .from('conversations')
      .select('id')
      .eq('contact_id', contact.id)
      .maybeSingle()
    if (error) return apiError('Unable to check the customer-service window.', 500)
    if (!conversation) return apiError('A customer message in the last 24 hours is required for a free-form reply.', 403)
    const { data: inbound, error: inboundError } = await auth.supabase
      .from('messages')
      .select('created_at')
      .eq('conversation_id', conversation.id)
      .eq('direction', 'inbound')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (inboundError) return apiError('Unable to check the customer-service window.', 500)
    if (!inbound || Date.now() - new Date(inbound.created_at).getTime() > 24 * 60 * 60 * 1000) {
      return apiError('A customer message in the last 24 hours is required for a free-form reply.', 403)
    }
  }

  const config = getMetaConfig()
  if (!config.configured || !config.phoneNumberId) {
    return apiError('Configure the WhatsApp Graph API version, token, phone number ID, and business account ID.', 503)
  }

  const { data: conversation, error: conversationError } = await auth.supabase
    .from('conversations')
    .upsert({ user_id: auth.user.id, contact_id: contact.id, status: 'open' }, { onConflict: 'user_id,contact_id' })
    .select('id')
    .single()
  if (conversationError) return apiError('Unable to create the conversation record.', 500)

  const parameters = Array.isArray(input.parameters) ? input.parameters : []
  if (parameters.length > 10 || parameters.some((value) => typeof value !== 'string' || value.length > 1024)) {
    return apiError('Template messages support up to 10 text parameters.')
  }

  const body = isTemplate
    ? {
        messaging_product: 'whatsapp',
        to: contact.phone_e164.slice(1),
        type: 'template',
        template: {
          name: input.templateName,
          language: { code: templateLanguage },
          ...(parameters.length ? {
            components: [{
              type: 'body',
              parameters: parameters.map((value) => ({ type: 'text', text: value })),
            }],
          } : {}),
        },
      }
    : {
        messaging_product: 'whatsapp',
        to: contact.phone_e164.slice(1),
        type: 'text',
        text: { preview_url: false, body: text },
      }

  const { data: message, error: messageError } = await auth.supabase
    .from('messages')
    .insert({
      user_id: auth.user.id,
      conversation_id: conversation.id,
      direction: 'outbound',
      message_type: isTemplate ? 'template' : 'text',
      body: isTemplate ? `[Template] ${input.templateName}` : text,
      status: 'sending',
      template_name: isTemplate ? input.templateName : null,
    })
    .select('id')
    .single()
  if (messageError) return apiError('Unable to create the outbound message record.', 500)

  try {
    const result = await metaRequest(`${config.phoneNumberId}/messages`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
    const messages = result.messages
    const whatsappMessageId = Array.isArray(messages) && isRecord(messages[0]) && typeof messages[0].id === 'string'
      ? messages[0].id
      : null
    if (!whatsappMessageId) throw new MetaApiError('WhatsApp accepted an unexpected response; message status needs reconciliation.', 502)

    const { error: updateError } = await auth.supabase
      .from('messages')
      .update({ whatsapp_message_id: whatsappMessageId, status: 'sent' })
      .eq('id', message.id)
    if (updateError) return apiError('WhatsApp accepted the message, but its local status could not be updated. Check the inbox before retrying.', 500)

    const { error: conversationUpdateError } = await auth.supabase.from('conversations')
      .update({ last_message_at: new Date().toISOString(), handoff_requested_at: null })
      .eq('id', conversation.id)
      .eq('user_id', auth.user.id)
    if (conversationUpdateError) return apiError('WhatsApp accepted the message, but conversation state could not be updated.', 500)
    return NextResponse.json({ success: true, messageId: whatsappMessageId })
  } catch (error) {
    const details = error instanceof MetaApiError ? error.message : 'WhatsApp could not be reached. Check the server logs and provider status.'
    await auth.supabase.from('messages').update({ status: 'failed' }).eq('id', message.id)
    return apiError(details, error instanceof MetaApiError ? error.status : 502)
  }
}
