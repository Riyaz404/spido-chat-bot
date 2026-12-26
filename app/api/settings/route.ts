import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function GET() {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const { data, error } = await auth.supabase.from('workspace_settings')
    .select('workspace_name,workspace_slug,business_description,timezone,notification_preferences,updated_at')
    .maybeSingle()
  if (error) return apiError('Unable to load workspace settings.', 500)
  return NextResponse.json({
    settings: data ?? {
      workspace_name: 'Spido Workspace',
      workspace_slug: 'spido-workspace',
      business_description: '',
      timezone: 'UTC',
      notification_preferences: {},
    },
  })
}

export async function PUT(request: Request) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error
  let input: unknown
  try {
    input = await request.json()
  } catch {
    return apiError('Request body must be valid JSON.')
  }
  if (!isRecord(input)) return apiError('Invalid workspace settings.')

  const workspaceName = typeof input.workspaceName === 'string' ? input.workspaceName.trim() : ''
  const slug = typeof input.workspaceSlug === 'string' ? input.workspaceSlug.trim().toLowerCase() : ''
  const description = typeof input.businessDescription === 'string' ? input.businessDescription.trim() : ''
  const timezone = typeof input.timezone === 'string' ? input.timezone : 'UTC'
  if (!workspaceName || workspaceName.length > 120) return apiError('Workspace name must contain 1–120 characters.')
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80) return apiError('Workspace URL can contain lowercase letters, numbers, and hyphens.')
  if (description.length > 1000) return apiError('Business description is too long.')
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone })
  } catch {
    return apiError('Choose a valid IANA timezone.')
  }

  const { data, error } = await auth.supabase.from('workspace_settings')
    .upsert({
      user_id: auth.user.id,
      workspace_name: workspaceName,
      workspace_slug: slug,
      business_description: description,
      timezone,
    })
    .select('workspace_name,workspace_slug,business_description,timezone,notification_preferences,updated_at')
    .single()
  if (error) return apiError('Unable to save workspace settings.', 500)
  return NextResponse.json({ settings: data })
}
