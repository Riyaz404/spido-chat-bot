import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error
  const { id } = await params
  const { data: asset, error: lookupError } = await auth.supabase.from('media_assets')
    .select('id,storage_path')
    .eq('id', id)
    .maybeSingle()
  if (lookupError) return apiError('Unable to locate media item.', 500)
  if (!asset) return apiError('Media item not found.', 404)

  const { error: storageError } = await auth.supabase.storage.from('spido-media').remove([asset.storage_path])
  if (storageError) return apiError('Unable to delete file from Supabase Storage.', 500)
  const { error } = await auth.supabase.from('media_assets').delete().eq('id', id)
  if (error) return apiError('File was removed but its media record could not be deleted.', 500)
  return NextResponse.json({ success: true })
}
