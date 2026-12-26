import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

const categories = ['Lead', 'Guest', 'Customer'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function GET() {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const { data, error } = await auth.supabase
    .from('campaigns')
    .select('id,name,status,template_name,template_language,template_parameters,audience_category,audience_group_id,scheduled_at,total_recipients,sent_count,failed_count,created_at')
    .order('created_at', { ascending: false })
    .limit(500)

  if (error) return apiError('Unable to load campaigns.', 500)
  return NextResponse.json({ campaigns: data })
}

export async function POST(request: Request) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  let input: unknown
  try {
    input = await request.json()
  } catch {
    return apiError('Request body must be valid JSON.')
  }
  if (!isRecord(input)) return apiError('Invalid campaign details.')

  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const templateName = typeof input.templateName === 'string' ? input.templateName.trim() : ''
  const templateLanguage = typeof input.templateLanguage === 'string' ? input.templateLanguage : 'en_US'
  const templateParameters = Array.isArray(input.templateParameters) ? input.templateParameters : []
  const audienceCategory = categories.find((item) => item === input.audienceCategory) ?? null
  const audienceGroupId = input.audienceGroupId === undefined || input.audienceGroupId === null
    ? null
    : typeof input.audienceGroupId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.audienceGroupId)
      ? input.audienceGroupId
      : undefined
  const scheduledAt = typeof input.scheduledAt === 'string' && !Number.isNaN(Date.parse(input.scheduledAt))
    ? new Date(input.scheduledAt).toISOString()
    : null
  if (!name || name.length > 160) return apiError('Campaign name must contain 1–160 characters.')
  if (templateName && !/^[a-z0-9_]{1,512}$/.test(templateName)) return apiError('Select a valid approved template.')
  if (!/^[a-z]{2}_[A-Z]{2}$/.test(templateLanguage)) return apiError('Use a valid WhatsApp language code such as en_US.')
  if (templateParameters.length > 10 || templateParameters.some((value) => typeof value !== 'string' || value.length > 1024)) {
    return apiError('Template messages support up to 10 text parameters.')
  }
  if (input.scheduledAt && !scheduledAt) return apiError('Scheduled date is invalid.')
  if (scheduledAt && Date.parse(scheduledAt) <= Date.now()) return apiError('Campaign schedule must be in the future.')
  if (audienceGroupId === undefined) return apiError('Select a valid contact group.')
  if (audienceGroupId) {
    const { data: group, error: groupError } = await auth.supabase
      .from('contact_groups')
      .select('id')
      .eq('id', audienceGroupId)
      .maybeSingle()
    if (groupError) return apiError('Unable to verify the selected contact group.', 500)
    if (!group) return apiError('Selected contact group was not found.', 404)
  }

  const { data, error } = await auth.supabase
    .from('campaigns')
    .insert({
      user_id: auth.user.id,
      name,
      status: scheduledAt ? 'scheduled' : 'draft',
      template_name: templateName || null,
      template_language: templateLanguage,
      template_parameters: templateParameters,
      audience_category: audienceCategory,
      audience_group_id: audienceGroupId,
      scheduled_at: scheduledAt,
    })
    .select('id,name,status,template_name,template_language,audience_category,audience_group_id,scheduled_at,total_recipients,sent_count,failed_count,created_at')
    .single()

  if (error) return apiError('Unable to save campaign.', 500)
  return NextResponse.json({ campaign: data }, { status: 201 })
}
