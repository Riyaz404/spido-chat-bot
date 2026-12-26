import { cookies } from 'next/headers'
import SpidoLogin from '@/components/spido-login'
import SunshineWorkspace from '@/components/sunshine-workspace'
import { isDemoLoginEnabled, isValidDemoSession, SESSION_COOKIE } from '@/lib/demo-auth'
import { createSupabaseServerClient, isSupabaseConfigured } from '@/lib/supabase/server'

export default async function Page() {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (user) return <SunshineWorkspace mode="supabase" />
    return <SpidoLogin configured={true} production={process.env.NODE_ENV === 'production'} authMode="supabase" />
  }

  const cookieStore = await cookies()
  const session = cookieStore.get(SESSION_COOKIE)?.value

  if (!isValidDemoSession(session)) {
    return <SpidoLogin configured={isDemoLoginEnabled()} production={process.env.NODE_ENV === 'production'} authMode="demo" />
  }

  return <SunshineWorkspace mode="demo" />
}
