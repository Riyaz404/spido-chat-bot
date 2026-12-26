'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import {
  createDemoSession,
  isDemoLoginEnabled,
  SESSION_COOKIE,
  verifyDemoCredentials,
} from '@/lib/demo-auth'
import { createSupabaseServerClient, isSupabaseConfigured } from '@/lib/supabase/server'

export async function loginDemoAction(_previousState: { error: string }, formData: FormData) {
  const loginId = String(formData.get('loginId') ?? '').trim()
  const password = String(formData.get('password') ?? '')

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient()
    const { error } = await supabase.auth.signInWithPassword({ email: loginId, password })
    if (error) return { error: 'The email or password is incorrect.' }
    redirect('/')
  }

  if (!isDemoLoginEnabled()) {
    return { error: 'Test login is not configured. Set the local DEMO_LOGIN variables first.' }
  }

  if (!verifyDemoCredentials(loginId, password)) {
    return { error: 'The login ID or password is incorrect.' }
  }

  const cookieStore = await cookies()
  cookieStore.set(SESSION_COOKIE, createDemoSession(loginId), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 8,
  })

  redirect('/')
}

export async function logoutDemoAction() {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient()
    await supabase.auth.signOut()
  }

  const cookieStore = await cookies()
  cookieStore.delete(SESSION_COOKIE)
  redirect('/')
}
