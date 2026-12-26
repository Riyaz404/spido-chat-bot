import { NextResponse } from 'next/server'
import { isApiError, requireUser } from '@/lib/api-auth'
import { getMetaConfig, metaRequest, MetaApiError } from '@/lib/meta'

export async function GET() {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const config = getMetaConfig()
  if (!config.configured || !config.phoneNumberId) {
    return NextResponse.json({ connected: false, configured: false })
  }

  try {
    const phone = await metaRequest(`${config.phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating`)
    return NextResponse.json({
      connected: true,
      configured: true,
      phoneNumberId: phone.id,
      displayPhoneNumber: phone.display_phone_number,
      verifiedName: phone.verified_name,
      qualityRating: phone.quality_rating,
      webhookUrl: `${process.env.NEXT_PUBLIC_APP_URL ?? ''}/api/webhooks/whatsapp`,
      webhookReady: process.env.NEXT_PUBLIC_APP_URL?.startsWith('https://') ?? false,
    })
  } catch (error) {
    const message = error instanceof MetaApiError ? error.message : 'Unable to reach WhatsApp right now.'
    const status = error instanceof MetaApiError ? error.status : 502
    return NextResponse.json({ connected: false, configured: true, error: message }, { status })
  }
}
