'use client'

import { useActionState } from 'react'
import { ArrowRight, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react'
import { loginDemoAction } from '@/app/actions/auth'

export default function SpidoLogin({ configured, production, authMode }: { configured: boolean; production: boolean; authMode: 'demo' | 'supabase' }) {
  const [state, formAction, pending] = useActionState(loginDemoAction, { error: '' })

  return (
    <main className="login-shell">
      <div className="login-glow login-glow-one" />
      <div className="login-glow login-glow-two" />
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand">
          <span className="login-brand-mark">S</span>
          <span>spido</span>
        </div>
        <div className="login-heading">
          <span className="login-eyebrow"><ShieldCheck size={14} /> PRIVATE WORKSPACE</span>
          <h1 id="login-title">Welcome back</h1>
          <p>Sign in to continue to your Spido workspace.</p>
        </div>

        <form action={formAction} className="login-form">
          <label htmlFor="login-id">{authMode === 'supabase' ? 'Work email' : 'Login ID'}</label>
          <div className="login-input-wrap">
            <KeyRound size={17} aria-hidden="true" />
            <input id="login-id" name="loginId" type={authMode === 'supabase' ? 'email' : 'text'} autoComplete={authMode === 'supabase' ? 'email' : 'username'} placeholder={authMode === 'supabase' ? 'you@company.com' : 'Enter your login ID'} required />
          </div>

          <label htmlFor="login-password">Password</label>
          <div className="login-input-wrap">
            <LockKeyhole size={17} aria-hidden="true" />
            <input id="login-password" name="password" type="password" autoComplete="current-password" placeholder="Enter your password" required />
          </div>

          {state.error && <p className="login-error" role="alert">{state.error}</p>}
          {!configured && <p className="login-setup-note">{production ? 'Test sign-in is disabled in production. Set up Supabase Auth before inviting real users.' : <>Configure the local test-login values in <code>.env.local</code> to enable sign-in.</>}</p>}

          <button type="submit" className="login-submit" disabled={pending || !configured}>
            <span>{pending ? 'Signing in…' : 'Sign in securely'}</span>
            <ArrowRight size={17} />
          </button>
        </form>

        <div className="login-security-note">
          <LockKeyhole size={15} />
          <span>Test access only. This temporary login is not a replacement for production authentication.</span>
        </div>
      </section>
      <footer className="login-footer">SPIDO WORKSPACE <span>·</span> PRIVATE TEST ACCESS</footer>
    </main>
  )
}
