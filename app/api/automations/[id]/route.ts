import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'
import { getMetaConfig, MetaApiError, metaRequest } from '@/lib/meta'
import { validateAutomationForActivation } from '@/lib/automation-runtime'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error
  let input: unknown
  try {
    input = await request.json()
  } catch {
    return apiError('Request body must be valid JSON.')
  }
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return apiError('Invalid automation update.')
  const value = input as Record<string, unknown>
  const update: Record<string, unknown> = {}
  if (typeof value.name === 'string' && value.name.trim() && value.name.length <= 160) update.name = value.name.trim()
  if (typeof value.trigger === 'string' && value.trigger.trim() && value.trigger.length <= 160) update.trigger_type = value.trigger.trim()
  if (typeof value.configuration === 'object' && value.configuration !== null && !Array.isArray(value.configuration)) {
    update.configuration = value.configuration
  }
  if (value.active === false) update.is_active = false
  const { id } = await params
  if (value.active === true) {
    const { data: existing, error: existingError } = await auth.supabase.from('automations')
      .select('trigger_type,configuration')
      .eq('id', id)
      .maybeSingle()
    if (existingError) return apiError('Unable to load the bot flow before activation.', 500)
    if (!existing) return apiError('Automation flow not found.', 404)
    const trigger = typeof update.trigger_type === 'string' ? update.trigger_type : existing.trigger_type
    const configuration = update.configuration && typeof update.configuration === 'object'
      ? update.configuration as Record<string, unknown>
      : existing.configuration as Record<string, unknown>
    const validationError = validateAutomationForActivation(trigger, configuration)
    if (validationError) return apiError(validationError, 409)
    const meta = getMetaConfig()
    if (!meta.configured || !process.env.WHATSAPP_APP_SECRET || !process.env.WHATSAPP_VERIFY_TOKEN
      || !process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_OWNER_USER_ID !== auth.user.id) {
      return apiError('Configure Supabase webhook credentials and WhatsApp Cloud API for this owner before activating a flow.', 503)
    }
    try {
      await metaRequest(`${meta.phoneNumberId}?fields=id`)
    } catch (error) {
      return apiError(error instanceof MetaApiError ? error.message : 'Unable to verify WhatsApp credentials before activation.', 503)
    }
    const { data: otherActive, error: activeError } = await auth.supabase.from('automations')
      .select('id')
      .eq('trigger_type', trigger)
      .eq('is_active', true)
      .neq('id', id)
      .limit(1)
      .maybeSingle()
    if (activeError) return apiError('Unable to check active bot flows.', 500)
    if (otherActive) return apiError('Pause the currently active inbound flow before activating another.', 409)
    update.is_active = true
  }
  if (!Object.keys(update).length) return apiError('No valid automation changes were provided.')

  const { data, error } = await auth.supabase.from('automations')
    .update(update)
    .eq('id', id)
    .select('id,name,trigger_type,configuration,is_active,updated_at')
    .maybeSingle()
  if (error?.code === '23505') return apiError('Pause the currently active inbound flow before activating another.', 409)
  if (error) return apiError('Unable to update automation.', 500)
  if (!data) return apiError('Automation flow not found.', 404)
  return NextResponse.json({ automation: data })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error
  const { id } = await params
  const { error, count } = await auth.supabase.from('automations').delete({ count: 'exact' }).eq('id', id)
  if (error) return apiError('Unable to delete automation.', 500)
  if (!count) return apiError('Automation flow not found.', 404)
  return NextResponse.json({ success: true })
}
