import { NextResponse } from 'next/server'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { createSupabaseServerClient, isSupabaseConfigured } from '@/lib/supabase/server'

type AuthResult = { error: NextResponse } | { supabase: SupabaseClient; user: User }

export async function requireUser(): Promise<AuthResult> {
  if (!isSupabaseConfigured()) {
    return {
      error: NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 }),
    }
  }

  const supabase = await createSupabaseServerClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) {
    return {
      error: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }),
    }
  }

  return { supabase, user }
}

export function isApiError(value: AuthResult): value is { error: NextResponse } {
  return 'error' in value
}

export function apiError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status })
}
