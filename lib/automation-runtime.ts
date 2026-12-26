import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { getMetaConfig, metaRequest } from '@/lib/meta'

const SUPPORTED_NODE_TYPES = new Set(['text_message', 'button_message', 'wait', 'assign', 'end'])
const MAX_AUTOMATION_NODES = 20
const MAX_OUTBOUND_NODES = 2
const MAX_WAIT_MINUTES = 30 * 24 * 60

type FlowNode = { id?: string; type: string; text: string; options?: string[] }
type AutomationRun = {
  id: string
  user_id: string
  automation_id: string
  conversation_id: string
  current_node_index: number
  last_inbound_message_id: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseWaitMinutes(value: string) {
  const match = value.trim().match(/^wait(?:\s+for)?\s+(\d+)\s+(minute|minutes|min|hour|hours|day|days)$/i)
  if (!match) return null
  const amount = Number(match[1])
  const unit = match[2].toLowerCase()
  const multiplier = unit.startsWith('min') ? 1 : unit.startsWith('hour') ? 60 : 1440
  const minutes = amount * multiplier
  return Number.isSafeInteger(minutes) && minutes > 0 && minutes <= MAX_WAIT_MINUTES ? minutes : null
}

export function validateAutomationForActivation(trigger: string, configuration: Record<string, unknown>) {
  if (trigger !== 'A contact sends a message') return 'Only the incoming WhatsApp message trigger is supported by the current worker.'
  if (!Array.isArray(configuration.nodes) || configuration.nodes.length === 0) return 'Add at least one flow step before activating.'
  if (configuration.nodes.length > MAX_AUTOMATION_NODES) return `Flows can contain at most ${MAX_AUTOMATION_NODES} steps.`
  if (configuration.nodes.filter((node) => isRecord(node) && ['text_message', 'button_message'].includes(String(node.type))).length > MAX_OUTBOUND_NODES) {
    return `Flows can send at most ${MAX_OUTBOUND_NODES} automated messages per run.`
  }

  for (let index = 0; index < configuration.nodes.length; index += 1) {
    const raw = configuration.nodes[index]
    if (!isRecord(raw) || typeof raw.type !== 'string' || !SUPPORTED_NODE_TYPES.has(raw.type)) {
      return 'This flow contains a component that is not supported by the current worker. Remove unsupported steps before activating.'
    }
    if (raw.type === 'text_message' || raw.type === 'button_message') {
      if (typeof raw.text !== 'string' || !raw.text.trim() || raw.text.length > 1024) {
        return `Step ${index + 1} needs message text between 1 and 1,024 characters.`
      }
    }
    if (raw.type === 'button_message') {
      if (!Array.isArray(raw.options) || raw.options.length < 1 || raw.options.length > 3
        || raw.options.some((option) => typeof option !== 'string' || !option.trim() || option.length > 20)) {
        return `Button step ${index + 1} needs 1–3 reply choices, each no longer than 20 characters.`
      }
    }
    if (raw.type === 'wait' && (typeof raw.text !== 'string' || parseWaitMinutes(raw.text) === null)) {
      return `Wait step ${index + 1} must use a duration such as "Wait 1 hour" (maximum 30 days).`
    }
  }
  return null
}

export async function enqueueAutomationForInbound(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
  messageId: string,
) {
  const { data: conversation, error: conversationError } = await supabase.from('conversations')
    .select('handoff_requested_at')
    .eq('id', conversationId)
    .eq('user_id', userId)
    .maybeSingle()
  if (conversationError) throw new Error('Unable to check the conversation handoff state.')
  if (!conversation || conversation.handoff_requested_at) return null

  const { data: activeRun, error: activeRunError } = await supabase.from('automation_runs')
    .select('id,status')
    .eq('user_id', userId)
    .eq('conversation_id', conversationId)
    .in('status', ['pending', 'processing', 'waiting_reply', 'waiting_time'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (activeRunError) throw new Error('Unable to check active bot flow runs.')

  if (activeRun?.status === 'waiting_reply') {
    const { data, error } = await supabase.from('automation_runs')
      .update({ status: 'pending', last_inbound_message_id: messageId, next_run_at: new Date().toISOString() })
      .eq('id', activeRun.id)
      .eq('status', 'waiting_reply')
      .select('id')
      .maybeSingle()
    if (error) throw new Error('Unable to resume the bot flow after a customer reply.')
    return data?.id ?? null
  }
  if (activeRun) return null

  const { data: automation, error: automationError } = await supabase.from('automations')
    .select('id')
    .eq('user_id', userId)
    .eq('trigger_type', 'A contact sends a message')
    .eq('is_active', true)
    .maybeSingle()
  if (automationError) throw new Error('Unable to find an active bot flow.')
  if (!automation) return null

  const { data: run, error: runError } = await supabase.from('automation_runs')
    .insert({
      user_id: userId,
      automation_id: automation.id,
      conversation_id: conversationId,
      trigger_message_id: messageId,
      last_inbound_message_id: messageId,
      current_node_index: 0,
      status: 'pending',
    })
    .select('id')
    .maybeSingle()
  if (runError?.code === '23505') return null
  if (runError) throw new Error('Unable to queue the bot flow.')
  return run?.id ?? null
}

export async function claimAndProcessAutomationRun(supabase: SupabaseClient, runId: string) {
  const { data: run, error } = await supabase.from('automation_runs')
    .update({ status: 'processing', claimed_at: new Date().toISOString() })
    .eq('id', runId)
    .eq('status', 'pending')
    .select('id,user_id,automation_id,conversation_id,current_node_index,last_inbound_message_id')
    .maybeSingle()
  if (error) throw new Error('Unable to claim the bot flow run.')
  if (run) await processClaimedAutomationRun(supabase, run as AutomationRun)
}

export async function processClaimedAutomationRun(supabase: SupabaseClient, run: AutomationRun) {
  try {
    await processRunSteps(supabase, run)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Bot flow execution failed.'
    const { error: updateError } = await supabase.from('automation_runs')
      .update({ status: 'failed', last_error: message.slice(0, 500), claimed_at: null })
      .eq('id', run.id)
      .eq('status', 'processing')
    if (updateError) throw new Error(`${message} Failed to record the bot flow error.`)
    throw error
  }
}

async function processRunSteps(supabase: SupabaseClient, run: AutomationRun) {
  const { data: automation, error: automationError } = await supabase.from('automations')
    .select('id,name,trigger_type,configuration,is_active')
    .eq('id', run.automation_id)
    .eq('user_id', run.user_id)
    .maybeSingle()
  if (automationError) throw new Error('Unable to load the bot flow.')
  if (!automation || !automation.is_active) {
    await updateRun(supabase, run.id, { status: 'completed', last_error: null, claimed_at: null })
    return
  }

  const configuration = isRecord(automation.configuration) ? automation.configuration : {}
  const activationError = validateAutomationForActivation(automation.trigger_type, configuration)
  if (activationError) throw new Error(activationError)
  const nodes = configuration.nodes as FlowNode[]

  const { data: conversation, error: conversationError } = await supabase.from('conversations')
    .select('id,contact_id,handoff_requested_at,contact:contacts(id,name,phone_e164,email,city)')
    .eq('id', run.conversation_id)
    .eq('user_id', run.user_id)
    .maybeSingle()
  if (conversationError) throw new Error('Unable to load the bot flow conversation.')
  if (!conversation) throw new Error('The bot flow conversation no longer exists.')
  const contactValue = conversation.contact
  const contact = Array.isArray(contactValue) ? contactValue[0] : contactValue
  if (!isRecord(contact) || typeof contact.id !== 'string' || typeof contact.phone_e164 !== 'string') {
    throw new Error('The bot flow recipient is unavailable.')
  }

  let nodeIndex = run.current_node_index
  while (nodeIndex < nodes.length) {
    const node = nodes[nodeIndex]
    if (node.type === 'end') {
      await updateRun(supabase, run.id, { status: 'completed', current_node_index: nodeIndex + 1, claimed_at: null, last_error: null })
      return
    }
    if (node.type === 'assign') {
      const { error } = await supabase.from('conversations')
        .update({ handoff_requested_at: new Date().toISOString() })
        .eq('id', conversation.id)
        .eq('user_id', run.user_id)
      if (error) throw new Error('Unable to request a human handoff.')
      await updateRun(supabase, run.id, { status: 'handed_off', current_node_index: nodeIndex + 1, claimed_at: null, last_error: null })
      return
    }
    if (node.type === 'wait') {
      const minutes = parseWaitMinutes(node.text)
      if (minutes === null) throw new Error('Wait step has an invalid duration.')
      await updateRun(supabase, run.id, {
        status: 'waiting_time',
        current_node_index: nodeIndex + 1,
        next_run_at: new Date(Date.now() + minutes * 60_000).toISOString(),
        claimed_at: null,
        last_error: null,
      })
      return
    }

    const { data: lastInbound, error: inboundError } = await supabase.from('messages')
      .select('created_at')
      .eq('user_id', run.user_id)
      .eq('conversation_id', conversation.id)
      .eq('direction', 'inbound')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (inboundError) throw new Error('Unable to verify the WhatsApp reply window.')
    if (!lastInbound || Date.now() - Date.parse(lastInbound.created_at) > 24 * 60 * 60 * 1000) {
      throw new Error('The 24-hour WhatsApp reply window expired; the flow was paused before sending.')
    }

    const config = getMetaConfig()
    if (!config.configured || !config.phoneNumberId) throw new Error('WhatsApp Cloud API is not configured.')
    const bodyText = node.text
      .replaceAll('{{first_name}}', String(contact.name).split(/\s+/)[0])
      .replaceAll('{{name}}', String(contact.name))
      .replaceAll('{{phone}}', contact.phone_e164)
      .replaceAll('{{city}}', typeof contact.city === 'string' ? contact.city : '')
      .replaceAll('{{email}}', typeof contact.email === 'string' ? contact.email : '')
    const isButtons = node.type === 'button_message'
    const messageBody = isButtons
      ? `${bodyText}\n${(node.options ?? []).map((option) => `• ${option}`).join('\n')}`
      : bodyText
    const { data: message, error: messageInsertError } = await supabase.from('messages')
      .insert({
        user_id: run.user_id,
        conversation_id: conversation.id,
        direction: 'outbound',
        message_type: isButtons ? 'interactive' : 'text',
        body: messageBody,
        status: 'sending',
      })
      .select('id')
      .single()
    if (messageInsertError) throw new Error('Unable to create the bot message record.')

    let response: Record<string, unknown>
    try {
      response = await metaRequest(`${config.phoneNumberId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: contact.phone_e164.slice(1),
          ...(isButtons ? {
            type: 'interactive',
            interactive: {
              type: 'button',
              body: { text: bodyText },
              action: {
                buttons: (node.options ?? []).map((title, index) => ({
                  type: 'reply',
                  reply: { id: `flow_${run.id}_${index}`, title },
                })),
              },
            },
          } : {
            type: 'text',
            text: { preview_url: false, body: bodyText },
          }),
        }),
      })
    } catch (error) {
      const { error: markFailedError } = await supabase.from('messages').update({ status: 'failed' }).eq('id', message.id).eq('user_id', run.user_id)
      if (markFailedError) throw new Error('WhatsApp send failed and the local message status could not be updated.')
      throw error
    }
    const resultMessages = response.messages
    const messageId = Array.isArray(resultMessages)
      && isRecord(resultMessages[0])
      && typeof resultMessages[0].id === 'string'
      ? resultMessages[0].id
      : null
    if (!messageId) throw new Error('WhatsApp returned no message ID; review the run before retrying.')

    const { error: messageUpdateError } = await supabase.from('messages')
      .update({ whatsapp_message_id: messageId, status: 'sent' })
      .eq('id', message.id)
      .eq('user_id', run.user_id)
    if (messageUpdateError) throw new Error('WhatsApp accepted a bot message, but its delivery record could not be saved. Review before retrying.')
    const { error: conversationUpdateError } = await supabase.from('conversations')
      .update({ last_message_at: new Date().toISOString(), handoff_requested_at: null })
      .eq('id', conversation.id)
      .eq('user_id', run.user_id)
    if (conversationUpdateError) throw new Error('WhatsApp accepted a bot message, but conversation history could not be updated.')

    nodeIndex += 1
    if (isButtons) {
      await updateRun(supabase, run.id, {
        status: 'waiting_reply',
        current_node_index: nodeIndex,
        next_run_at: null,
        claimed_at: null,
        last_error: null,
      })
      return
    }
    await updateRun(supabase, run.id, { current_node_index: nodeIndex })
  }

  await updateRun(supabase, run.id, { status: 'completed', claimed_at: null, last_error: null })
}

async function updateRun(supabase: SupabaseClient, runId: string, update: Record<string, unknown>) {
  const { error } = await supabase.from('automation_runs')
    .update(update)
    .eq('id', runId)
    .eq('status', 'processing')
  if (error) throw new Error('Unable to save bot flow progress.')
}
