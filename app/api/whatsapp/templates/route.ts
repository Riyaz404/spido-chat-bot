import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'
import { getMetaConfig, MetaApiError, metaRequest } from '@/lib/meta'

type MetaTemplate = {
  id?: string
  name?: string
  status?: string
  category?: string
  language?: string
  components?: unknown[]
}

const maxImageBytes = 5 * 1024 * 1024
const maxVideoBytes = 16 * 1024 * 1024

function isSupportedTemplateMedia(file: File) {
  if (file.size === 0) return false
  if (file.type === 'image/jpeg') return file.size <= maxImageBytes
  if (file.type === 'image/png') return file.size <= maxImageBytes
  if (file.type === 'video/mp4') return file.size <= maxVideoBytes
  return false
}

function hasValidMediaSignature(file: File, bytes: Uint8Array) {
  if (file.type === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (file.type === 'image/png') return bytes.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10'
  if (file.type === 'video/mp4') return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70
  return false
}

async function uploadTemplateMedia(file: File, bytes: Uint8Array, appId: string) {
  const query = new URLSearchParams({
    file_name: file.name,
    file_length: String(file.size),
    file_type: file.type,
  })
  const session = await metaRequest(`${appId}/uploads?${query}`, { method: 'POST' })
  const sessionId = typeof session.id === 'string' ? session.id : ''
  if (!/^upload:[\w-]+$/.test(sessionId)) {
    throw new MetaApiError('Meta did not return a valid media upload session.', 502)
  }

  const uploaded = await metaRequest(sessionId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', file_offset: '0' },
    body: bytes,
  })
  if (typeof uploaded.h !== 'string' || !uploaded.h) {
    throw new MetaApiError('Meta did not return a media handle for the template header.', 502)
  }
  return uploaded.h
}

export async function GET() {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const config = getMetaConfig()
  if (!config.configured || !config.businessAccountId) {
    return apiError('Configure WhatsApp credentials before syncing templates.', 503)
  }

  try {
    let path = `${config.businessAccountId}/message_templates?fields=id,name,status,category,language,components&limit=100`
    const templates: MetaTemplate[] = []
    for (let page = 0; page < 20; page++) {
      const payload = await metaRequest(path)
      if (Array.isArray(payload.data)) templates.push(...payload.data as MetaTemplate[])
      const paging = typeof payload.paging === 'object' && payload.paging !== null
        ? payload.paging as Record<string, unknown>
        : null
      const next = typeof paging?.next === 'string' ? paging.next : null
      if (!next) break
      const nextUrl = new URL(next)
      const versionPrefix = `/${config.version}/`
      if (nextUrl.host !== 'graph.facebook.com' || !nextUrl.pathname.startsWith(versionPrefix)) {
        return apiError('Meta returned an invalid template pagination URL.', 502)
      }
      if (page === 19) return apiError('Template sync reached its 20-page safety limit; refine the template catalog and retry.', 502)
      path = `${nextUrl.pathname.slice(versionPrefix.length)}${nextUrl.search}`
    }
    const rows = templates.flatMap((template) => {
      if (!template.name || !template.language || !template.status || !template.category) return []
      return [{
        user_id: auth.user.id,
        meta_template_id: template.id ?? null,
        name: template.name,
        language: template.language,
        status: template.status,
        category: template.category,
        components: template.components ?? [],
        synced_at: new Date().toISOString(),
      }]
    })

    if (rows.length) {
      const { error } = await auth.supabase
        .from('whatsapp_templates')
        .upsert(rows, { onConflict: 'user_id,name,language' })
      if (error) return apiError('Meta templates were fetched but could not be saved to Supabase.', 500)
    }

    return NextResponse.json({ templates: rows })
  } catch (error) {
    const message = error instanceof MetaApiError ? error.message : 'Unable to sync WhatsApp templates.'
    return apiError(message, error instanceof MetaApiError ? error.status : 502)
  }
}

export async function POST(request: Request) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error
  const config = getMetaConfig()
  if (!config.configured || !config.businessAccountId) {
    return apiError('Configure WhatsApp credentials before creating templates.', 503)
  }

  let input: unknown
  let mediaFile: File | null = null
  try {
    if (request.headers.get('content-type')?.includes('multipart/form-data')) {
      const formData = await request.formData()
      input = JSON.parse(String(formData.get('details') ?? ''))
      const file = formData.get('file')
      if (file instanceof File) mediaFile = file
    } else {
      input = await request.json()
    }
  } catch {
    return apiError('Template details must be valid JSON or multipart form data.')
  }
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return apiError('Invalid template details.')
  const value = input as Record<string, unknown>
  const name = typeof value.name === 'string' ? value.name.trim().toLowerCase() : ''
  const category = typeof value.category === 'string' ? value.category.toUpperCase() : ''
  const language = typeof value.language === 'string' ? value.language : 'en_US'
  const headerFormat = typeof value.headerFormat === 'string'
    ? value.headerFormat.toUpperCase()
    : typeof value.header === 'string' && value.header.trim() ? 'TEXT' : 'NONE'
  const header = typeof value.header === 'string' ? value.header.trim() : ''
  const body = typeof value.body === 'string' ? value.body.trim() : ''
  if (!/^[a-z0-9_]{1,512}$/.test(name)) return apiError('Template names must use lowercase letters, numbers, and underscores.')
  if (!['MARKETING', 'UTILITY', 'AUTHENTICATION'].includes(category)) return apiError('Choose a valid WhatsApp template category.')
  if (!/^[a-z]{2}_[A-Z]{2}$/.test(language)) return apiError('Use a valid WhatsApp language code such as en_US.')
  if (!['NONE', 'TEXT', 'IMAGE', 'VIDEO'].includes(headerFormat)) return apiError('Choose no header, text, image, or video.')
  if (headerFormat === 'TEXT' && mediaFile) return apiError('Text headers cannot include a media file.')
  if (headerFormat !== 'IMAGE' && headerFormat !== 'VIDEO' && mediaFile) return apiError('A media file is only valid for an image or video header.')
  if ((headerFormat === 'IMAGE' || headerFormat === 'VIDEO') && !mediaFile) return apiError('Choose an image or video file for the media header.')
  if (header.length > 60 || /\{\{/.test(header)) return apiError('Text headers must be 60 characters or fewer and cannot contain variables.')
  if (headerFormat !== 'TEXT' && header) return apiError('Text is only allowed when the header format is TEXT.')
  if (headerFormat === 'TEXT' && !header) return apiError('Enter text for the text header, or choose no header.')
  if (headerFormat === 'IMAGE' && mediaFile?.type !== 'image/jpeg' && mediaFile?.type !== 'image/png') {
    return apiError('Image headers require a JPG or PNG file.')
  }
  if (headerFormat === 'VIDEO' && mediaFile?.type !== 'video/mp4') return apiError('Video headers require an MP4 file.')
  if (mediaFile && !isSupportedTemplateMedia(mediaFile)) {
    return apiError('Image headers must be JPG or PNG up to 5 MB; video headers must be MP4 up to 16 MB.')
  }
  if (!body || body.length > 1024) return apiError('Template body must contain 1–1024 characters.')
  const indexes = Array.from(body.matchAll(/\{\{\s*(\d+)\s*\}\}/g), (match) => Number(match[1]))
  const parameterCount = Math.max(0, ...indexes)
  if (indexes.some((index) => index < 1 || index > 10) || new Set(indexes).size !== parameterCount
    || Array.from({ length: parameterCount }, (_, index) => index + 1).some((index) => !indexes.includes(index))) {
    return apiError('Use template variables in sequential order, from {{1}} through at most {{10}}.')
  }
  try {
    let headerHandle: string | null = null
    if (mediaFile && (headerFormat === 'IMAGE' || headerFormat === 'VIDEO')) {
      const bytes = new Uint8Array(await mediaFile.arrayBuffer())
      if (!hasValidMediaSignature(mediaFile, bytes)) {
        throw new MetaApiError('The selected media file does not match its declared format.', 400)
      }
      if (!config.appId) {
        throw new MetaApiError('Set WHATSAPP_APP_ID on the server to upload media template headers.', 503)
      }
      headerHandle = await uploadTemplateMedia(mediaFile, bytes, config.appId)
    }
    const components = [
      ...(headerFormat === 'TEXT' ? [{ type: 'HEADER', format: 'TEXT', text: header }] : []),
      ...(headerHandle ? [{ type: 'HEADER', format: headerFormat, example: { header_handle: [headerHandle] } }] : []),
      {
        type: 'BODY',
        text: body,
        ...(parameterCount ? { example: { body_text: [Array.from({ length: parameterCount }, (_, index) => `Example ${index + 1}`)] } } : {}),
      },
    ]
    const result = await metaRequest(`${config.businessAccountId}/message_templates`, {
      method: 'POST',
      body: JSON.stringify({
        name,
        category,
        language,
        components,
      }),
    })
    const { error } = await auth.supabase
      .from('whatsapp_templates')
      .upsert({
        user_id: auth.user.id,
        meta_template_id: typeof result.id === 'string' ? result.id : null,
        name,
        category,
        language,
        status: 'PENDING',
        components,
        synced_at: new Date().toISOString(),
      }, { onConflict: 'user_id,name,language' })
    if (error) return apiError('Meta received the template request, but the local template cache could not be updated.', 500)
    return NextResponse.json({ template: { name, category, language, status: 'PENDING' } }, { status: 201 })
  } catch (error) {
    const message = error instanceof MetaApiError ? error.message : 'Unable to create the WhatsApp template.'
    return apiError(message, error instanceof MetaApiError ? error.status : 502)
  }
}
