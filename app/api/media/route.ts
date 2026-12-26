import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

const allowedTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'application/pdf',
])
const maxFileSize = 16 * 1024 * 1024

export async function GET() {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const { data, error } = await auth.supabase.from('media_assets')
    .select('id,storage_path,name,mime_type,size_bytes,created_at')
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) return apiError('Unable to load media library.', 500)

  const signedAssets = await Promise.all(data.map(async (asset) => {
    const { data: signed, error: signedError } = await auth.supabase.storage
      .from('spido-media')
      .createSignedUrl(asset.storage_path, 60 * 10)
    if (signedError) return { error: signedError.message }
    return { asset: { ...asset, url: signed.signedUrl } }
  }))
  const failed = signedAssets.find((result) => 'error' in result)
  if (failed && 'error' in failed) return apiError('Unable to create a private preview URL for one or more files.', 500)
  return NextResponse.json({ assets: signedAssets.flatMap((result) => 'asset' in result ? [result.asset] : []) })
}

export async function POST(request: Request) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const formData = await request.formData()
  const file = formData.get('file')
  if (!(file instanceof File)) return apiError('Choose a file to upload.')
  if (file.size < 1 || file.size > maxFileSize) return apiError('Files must be between 1 byte and 16 MB.')
  if (!allowedTypes.has(file.type)) return apiError('Only JPG, PNG, WebP, MP4, and PDF files are allowed.')

  const safeName = file.name.normalize('NFKC').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'upload'
  const path = `${auth.user.id}/${randomUUID()}-${safeName}`
  const { error: uploadError } = await auth.supabase.storage.from('spido-media').upload(
    path,
    Buffer.from(await file.arrayBuffer()),
    { contentType: file.type, upsert: false },
  )
  if (uploadError) return apiError('Unable to upload file to Supabase Storage.', 500)

  const { data, error } = await auth.supabase.from('media_assets')
    .insert({
      user_id: auth.user.id,
      storage_path: path,
      name: safeName,
      mime_type: file.type,
      size_bytes: file.size,
    })
    .select('id,storage_path,name,mime_type,size_bytes,created_at')
    .single()

  if (error) {
    const { error: cleanupError } = await auth.supabase.storage.from('spido-media').remove([path])
    if (cleanupError) return apiError('Upload succeeded but saving its library record failed; remove the orphaned file from Supabase Storage.', 500)
    return apiError('Unable to save media library record.', 500)
  }

  const { data: signed, error: signedError } = await auth.supabase.storage.from('spido-media').createSignedUrl(path, 60 * 10)
  if (signedError) return apiError('File uploaded, but a preview link could not be created.', 500)
  return NextResponse.json({ asset: { ...data, url: signed.signedUrl } }, { status: 201 })
}
