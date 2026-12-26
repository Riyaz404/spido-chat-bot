import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function GET() {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const { data, error } = await auth.supabase.from('automations')
    .select('id,name,trigger_type,configuration,is_active,created_at,updated_at')
    .order('updated_at', { ascending: false })
    .limit(200)
  if (error) return apiError('Unable to load automation flows.', 500)
  return NextResponse.json({ automations: data })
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
  if (!isRecord(input)) return apiError('Invalid automation flow.')
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const trigger = typeof input.trigger === 'string' ? input.trigger.trim() : ''
  if (!name || name.length > 160 || !trigger || trigger.length > 160) return apiError('Flow name and trigger are required.')
  if (input.active === true) return apiError('Automation activation requires a deployed event worker. Save this flow as a draft for now.', 409)

  const configuration = isRecord(input.configuration) ? input.configuration : {}
  const { data, error } = await auth.supabase.from('automations')
    .insert({
      user_id: auth.user.id,
      name,
      trigger_type: trigger,
      configuration,
      is_active: false,
    })
    .select('id,name,trigger_type,configuration,is_active,created_at')
    .single()
  if (error) return apiError('Unable to save automation flow.', 500)
  return NextResponse.json({ automation: data }, { status: 201 })
}
