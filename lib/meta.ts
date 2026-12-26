import 'server-only'

type MetaResponse = Record<string, unknown>

export class MetaApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'MetaApiError'
  }
}

export function getMetaConfig() {
  const version = process.env.WHATSAPP_GRAPH_API_VERSION
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN
  const appId = process.env.WHATSAPP_APP_ID
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  const businessAccountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID

  return {
    version,
    accessToken,
    appId,
    phoneNumberId,
    businessAccountId,
    configured: Boolean(version && accessToken && phoneNumberId && businessAccountId),
  }
}

export async function metaRequest(path: string, init: RequestInit = {}): Promise<MetaResponse> {
  const config = getMetaConfig()
  if (!config.version || !config.accessToken) {
    throw new MetaApiError('WhatsApp API version and access token must be configured on the server.', 503)
  }

  const response = await fetch(`https://graph.facebook.com/${config.version}/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  })

  const payload = await response.json().catch(() => ({})) as MetaResponse
  if (!response.ok) {
    const error = payload.error as { message?: unknown } | undefined
    const message = typeof error?.message === 'string' ? error.message : 'WhatsApp API request failed.'
    throw new MetaApiError(message, response.status)
  }
  return payload
}
