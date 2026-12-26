import { NextResponse } from 'next/server'
import { isApiError, requireUser } from '@/lib/api-auth'

export async function GET() {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  return NextResponse.json({
    members: [{
      id: auth.user.id,
      name: auth.user.user_metadata.full_name ?? auth.user.email ?? 'Workspace owner',
      email: auth.user.email ?? '',
      role: 'Owner',
      status: 'Active',
    }],
    invitationsEnabled: false,
  })
}
