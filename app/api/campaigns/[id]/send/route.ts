import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'
import { getMetaConfig, MetaApiError, metaRequest } from '@/lib/meta'
import { isAuthorizedCronRequest } from '@/lib/cron-auth'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'

export const maxDuration = 60
const BATCH_SIZE = 10
const RECIPIENT_LIMIT = 500
const MEMBERSHIP_PAGE_SIZE = 1000

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const cronWorker = isAuthorizedCronRequest(request)
  let supabase: SupabaseClient
  let userId: string
  if (cronWorker) {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return apiError('Background worker Supabase configuration is incomplete.', 503)
    }
    supabase = createSupabaseAdminClient()
    const { id } = await params
    const { data: campaignOwner, error } = await supabase.from('campaigns')
      .select('user_id')
      .eq('id', id)
      .maybeSingle()
    if (error) return apiError('Unable to load campaign owner.', 500)
    if (!campaignOwner) return apiError('Campaign not found.', 404)
    userId = campaignOwner.user_id
  } else {
    const auth = await requireUser()
    if (isApiError(auth)) return auth.error
    supabase = auth.supabase
    userId = auth.user.id
  }

  const config = getMetaConfig()
  if (!config.configured || !config.phoneNumberId) return apiError('Configure WhatsApp Cloud API before sending campaigns.', 503)

  const { id } = await params
  const { data: campaign, error: campaignError } = await supabase.from('campaigns')
    .select('id,user_id,name,status,template_name,template_language,template_parameters,audience_category,audience_group_id,sent_count,failed_count')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  if (campaignError) return apiError('Unable to load campaign.', 500)
  if (!campaign) return apiError('Campaign not found.', 404)
  if (!campaign.template_name) return apiError('Choose an approved WhatsApp template before sending.', 400)
  if (!['draft', 'scheduled', 'sending', 'failed'].includes(campaign.status)) {
    return apiError('This campaign is not eligible to send.', 409)
  }

  const { data: template, error: templateError } = await supabase.from('whatsapp_templates')
    .select('name,status,components')
    .eq('name', campaign.template_name)
    .eq('language', campaign.template_language)
    .eq('user_id', userId)
    .maybeSingle()
  if (templateError) return apiError('Unable to verify campaign template.', 500)
  if (!template || template.status.toUpperCase() !== 'APPROVED') {
    return apiError('The selected WhatsApp template is not currently approved.', 400)
  }
  const bodyComponent = template.components.find((component: unknown) =>
    typeof component === 'object' && component !== null && 'type' in component && component.type === 'BODY')
  const bodyText = typeof bodyComponent === 'object' && bodyComponent !== null && 'text' in bodyComponent && typeof bodyComponent.text === 'string'
    ? bodyComponent.text
    : ''
  const parameterMatches = [...bodyText.matchAll(/\{\{\s*(\d+)\s*\}\}/g)]
  const parameterCount = Math.max(0, ...parameterMatches.map((match) => Number(match[1])))
  const templateParameters = campaign.template_parameters as unknown[]
  if (templateParameters.length !== parameterCount) {
    return apiError(`This template requires ${parameterCount} body parameter${parameterCount === 1 ? '' : 's'}. Update the campaign parameters before sending.`, 400)
  }

  const eligibleContacts: Array<{ id: string; phone_e164: string; name: string; email: string | null; city: string | null }> = []
  if (campaign.audience_group_id) {
    for (let offset = 0; eligibleContacts.length < RECIPIENT_LIMIT; offset += MEMBERSHIP_PAGE_SIZE) {
      const { data: memberships, error: membershipsError } = await supabase
        .from('contact_group_memberships')
        .select('contact_id')
        .eq('user_id', userId)
        .eq('group_id', campaign.audience_group_id)
        .range(offset, offset + MEMBERSHIP_PAGE_SIZE - 1)
      if (membershipsError) return apiError('Unable to load campaign group members.', 500)
      if (!memberships.length) break

      let contactsQuery = supabase.from('contacts')
        .select('id,phone_e164,name,email,city')
        .eq('user_id', userId)
        .in('id', memberships.map((membership) => membership.contact_id))
        .eq('opted_in', true)
        .not('consent_at', 'is', null)
      if (campaign.audience_category) contactsQuery = contactsQuery.eq('category', campaign.audience_category)
      const { data: pageContacts, error: contactsError } = await contactsQuery
        .limit(RECIPIENT_LIMIT - eligibleContacts.length)
      if (contactsError) return apiError('Unable to load eligible campaign recipients.', 500)
      eligibleContacts.push(...pageContacts)
      if (memberships.length < MEMBERSHIP_PAGE_SIZE) break
    }
  } else {
    let contactsQuery = supabase.from('contacts')
      .select('id,phone_e164,name,email,city')
      .eq('user_id', userId)
      .eq('opted_in', true)
      .not('consent_at', 'is', null)
    if (campaign.audience_category) contactsQuery = contactsQuery.eq('category', campaign.audience_category)
    const { data, error: contactsError } = await contactsQuery.limit(RECIPIENT_LIMIT)
    if (contactsError) return apiError('Unable to load eligible campaign recipients.', 500)
    eligibleContacts.push(...data)
  }
  if (!eligibleContacts.length) return apiError('There are no opted-in contacts in this campaign audience.', 400)
  const contacts = eligibleContacts

  const contactIds = contacts.map((contact) => contact.id)
  const { data: existingRecipients, error: recipientError } = await supabase.from('campaign_recipients')
    .select('contact_id,status')
    .eq('campaign_id', id)
    .eq('user_id', userId)
    .in('contact_id', contactIds)
  if (recipientError) return apiError('Unable to check campaign send history.', 500)

  const existingByContact = new Map((existingRecipients ?? []).map((item) => [item.contact_id, item.status]))
  const unprocessed = contacts.filter((contact) => !['sent', 'delivered', 'read', 'processing'].includes(existingByContact.get(contact.id) ?? ''))
  if (!unprocessed.length) {
    return NextResponse.json({ sent: 0, failed: 0, remaining: 0, message: 'All eligible recipients have already been processed.' })
  }

  const recipientRows = unprocessed.map((contact) => ({
    user_id: userId,
    campaign_id: campaign.id,
    contact_id: contact.id,
    status: 'pending',
  }))
  const { error: insertRecipientsError } = await supabase.from('campaign_recipients')
    .upsert(recipientRows, { onConflict: 'campaign_id,contact_id', ignoreDuplicates: true })
  if (insertRecipientsError) return apiError('Unable to prepare campaign recipients.', 500)

  const { data: claimed, error: claimError } = cronWorker
    ? await supabase.rpc('claim_campaign_recipients_for_user', { p_campaign_id: id, p_user_id: userId, p_limit: BATCH_SIZE })
    : await supabase.rpc('claim_campaign_recipients', { p_campaign_id: id, p_limit: BATCH_SIZE })
  if (claimError) return apiError('Unable to safely claim campaign recipients. Re-run the latest Supabase schema.', 500)
  if (!claimed?.length) return apiError('Another campaign worker is processing this campaign. Refresh shortly.', 409)

  const claimedRecipients = claimed as Array<{ id: string; contact_id: string }>
  const claimedContacts = claimedRecipients.flatMap((recipient) => {
    const contact = contacts.find((eligible) => eligible.id === recipient.contact_id)
    return contact ? [{ ...contact, recipientId: recipient.id }] : []
  })
  if (claimedContacts.length !== claimed.length) return apiError('A claimed campaign contact is no longer eligible.', 409)

  const { data: conversations, error: conversationsError } = await supabase.from('conversations')
    .upsert(claimedContacts.map((contact) => ({
      user_id: userId,
      contact_id: contact.id,
      status: 'open',
      last_message_at: new Date().toISOString(),
    })), { onConflict: 'user_id,contact_id' })
    .select('id,contact_id')
  if (conversationsError) {
    await supabase.from('campaign_recipients')
      .update({ status: 'pending' })
        .in('id', claimedRecipients.map((recipient) => recipient.id))
        .eq('user_id', userId)
    return apiError('Unable to prepare campaign conversations.', 500)
  }
  const conversationRows = conversations as Array<{ id: string; contact_id: string }> | null
  const conversationByContact = new Map((conversationRows ?? []).map((conversation) => [conversation.contact_id, conversation.id]))

  const { error: statusError } = await supabase.from('campaigns')
    .update({ status: 'sending', total_recipients: eligibleContacts.length })
    .eq('id', id)
    .eq('user_id', userId)
  if (statusError) {
    await supabase.from('campaign_recipients')
      .update({ status: 'pending' })
      .in('id', claimedRecipients.map((recipient) => recipient.id))
      .eq('user_id', userId)
    return apiError('Unable to mark campaign as sending.', 500)
  }

  let sent = 0
  let failed = 0
  const results = await Promise.all(claimedContacts.map(async (contact) => {
    let acceptedMessageId: string | null = null
    try {
      const response = await metaRequest(`${config.phoneNumberId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: contact.phone_e164.slice(1),
          type: 'template',
          template: {
            name: campaign.template_name,
            language: { code: campaign.template_language },
            ...(templateParameters.length ? {
              components: [{
                type: 'body',
                parameters: (templateParameters as string[]).map((value) => ({
                  type: 'text',
                  text: value
                    .replaceAll('{{name}}', contact.name)
                    .replaceAll('{{phone}}', contact.phone_e164)
                    .replaceAll('{{city}}', contact.city ?? '')
                    .replaceAll('{{email}}', contact.email ?? ''),
                })),
              }],
            } : {}),
          },
        }),
      })
      const resultMessages = response.messages
      const messageId = Array.isArray(resultMessages)
        && typeof resultMessages[0] === 'object'
        && resultMessages[0] !== null
        && 'id' in resultMessages[0]
        && typeof resultMessages[0].id === 'string'
        ? resultMessages[0].id
        : null
      if (!messageId) throw new MetaApiError('WhatsApp returned no message ID.', 502)
      acceptedMessageId = messageId
      const conversationId = conversationByContact.get(contact.id)
      if (!conversationId) throw new Error('WhatsApp accepted the message, but its conversation could not be found.')
      const { error: messageInsertError } = await supabase.from('messages').insert({
        user_id: userId,
        conversation_id: conversationId,
        whatsapp_message_id: messageId,
        direction: 'outbound',
        message_type: 'template',
        body: `[Template: ${campaign.template_name}]`,
        status: 'sent',
        template_name: campaign.template_name,
      })
      if (messageInsertError) throw new Error('WhatsApp accepted the message, but its history could not be saved.')
      const { error } = await supabase.from('campaign_recipients')
        .update({ status: 'sent', whatsapp_message_id: messageId, error_message: null })
        .eq('id', contact.recipientId)
        .eq('user_id', userId)
        .eq('status', 'processing')
      if (error) throw new Error('WhatsApp accepted a message, but its status could not be saved.')
      return { sent: 1, failed: 0, messageId, contactId: contact.id }
    } catch (error) {
      if (acceptedMessageId) return { sent: 0, failed: 0, error: 'WhatsApp accepted a message, but Spido could not save its delivery record. Reconcile this recipient before retrying.' }
      const message = error instanceof MetaApiError ? error.message : 'Provider request failed.'
      const { error: updateError } = await supabase.from('campaign_recipients')
        .update({ status: 'failed', error_message: message.slice(0, 500) })
        .eq('id', contact.recipientId)
        .eq('user_id', userId)
      if (updateError) return { sent: 0, failed: 0, error: 'Unable to save failed recipient status.' }
      return { sent: 0, failed: 1 }
    }
  }))

  sent = results.reduce((total, result) => total + result.sent, 0)
  failed = results.reduce((total, result) => total + result.failed, 0)
  if (results.some((result) => 'error' in result && result.error !== undefined)) {
    const message = results.find((result) => 'error' in result)?.error
    return apiError(typeof message === 'string' ? message : 'Some provider results could not be saved. Check campaign recipients before retrying.', 500)
  }

  const { data: recipientStatuses, error: pendingError } = await supabase.from('campaign_recipients')
    .select('status')
    .eq('campaign_id', id)
    .eq('user_id', userId)
  if (pendingError) return apiError('Messages were processed, but campaign progress could not be refreshed.', 500)

  const remaining = (recipientStatuses ?? []).filter((item) => ['pending', 'processing'].includes(item.status)).length
  const totalSent = (recipientStatuses ?? []).filter((item) => ['sent', 'delivered', 'read'].includes(item.status)).length
  const totalFailed = (recipientStatuses ?? []).filter((item) => item.status === 'failed').length
  const { error: updateCampaignError } = await supabase.from('campaigns')
    .update({
      status: remaining ? 'sending' : totalFailed ? 'failed' : 'completed',
      sent_count: totalSent,
      failed_count: totalFailed,
    })
    .eq('id', id)
    .eq('user_id', userId)
  if (updateCampaignError) return apiError('Messages were processed, but campaign totals could not be saved.', 500)

  return NextResponse.json({
    sent,
    failed,
    remaining,
    message: remaining ? 'Batch complete. Send the next batch to continue.' : totalFailed ? 'Campaign finished with failed recipients. Retry to reprocess failed recipients.' : 'Campaign complete.',
  })
}
