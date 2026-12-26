import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  let input: unknown
  try {
    input = await request.json()
  } catch {
    return apiError('Request body must be valid JSON.')
  }
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return apiError('Invalid campaign update.')

  const values = input as Record<string, unknown>
  const update: Record<string, unknown> = {}
  if (typeof values.name === 'string' && values.name.trim() && values.name.length <= 160) update.name = values.name.trim()
  if (typeof values.status === 'string' && ['draft', 'scheduled'].includes(values.status)) update.status = values.status
  if (typeof values.templateName === 'string') update.template_name = values.templateName.trim() || null
  if (typeof values.audienceCategory === 'string' && ['Lead', 'Guest', 'Customer'].includes(values.audienceCategory)) {
    update.audience_category = values.audienceCategory
  }
  if (Object.hasOwn(values, 'audienceGroupId')) {
    if (values.audienceGroupId === null) {
      update.audience_group_id = null
    } else if (typeof values.audienceGroupId === 'string'
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(values.audienceGroupId)) {
      const { data: group, error: groupError } = await auth.supabase
        .from('contact_groups')
        .select('id')
        .eq('id', values.audienceGroupId)
        .maybeSingle()
      if (groupError) return apiError('Unable to verify the selected contact group.', 500)
      if (!group) return apiError('Selected contact group was not found.', 404)
      update.audience_group_id = group.id
    } else {
      return apiError('Select a valid contact group.')
    }
  }
  if (!Object.keys(update).length) return apiError('No valid campaign changes were provided.')

  const { id } = await params
  const { data, error } = await auth.supabase.from('campaigns')
    .update(update)
    .eq('id', id)
    .eq('status', 'draft')
    .select('id,name,status,template_name,template_language,template_parameters,audience_category,audience_group_id,scheduled_at,total_recipients,sent_count,failed_count,created_at')
    .maybeSingle()
  if (error) return apiError('Unable to update campaign.', 500)
  if (!data) return apiError('Draft campaign not found or can no longer be edited.', 404)
  return NextResponse.json({ campaign: data })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error
  const { id } = await params
  const { error, count } = await auth.supabase.from('campaigns')
    .delete({ count: 'exact' })
    .eq('id', id)
    .eq('status', 'draft')
  if (error) return apiError('Unable to delete campaign.', 500)
  if (!count) return apiError('Draft campaign not found or can no longer be deleted.', 404)
  return NextResponse.json({ success: true })
}
