import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { DEMO_USERS, homeFor } from '../lib/personas'

export default function Login() {
  const { session, profile, profileError, loading, signIn, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  // Once the profile loads, go where this persona works (or back to where they were headed)
  useEffect(() => {
    if (profile) navigate(location.state?.from?.pathname ?? homeFor(profile.persona), { replace: true })
  }, [profile, navigate, location.state])

  async function onSubmit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await signIn(email.trim(), password)
    if (error) setError(error.message)
    setBusy(false)
  }

  return (
    <div className="login">
      <div className="login-card">
        <div className="wordmark wordmark-dark">TMHNA Agent Console</div>
        <p className="muted">Sign in as a demo persona. Your role and approval limit come from the database.</p>

        <div className="persona-picker">
          {DEMO_USERS.map((u) => (
            <button
              key={u.email}
              type="button"
              className={`persona-chip ${email === u.email ? 'active' : ''}`}
              onClick={() => setEmail(u.email)}
            >
              <strong>{u.label}</strong>
              <span>{u.hint}</span>
            </button>
          ))}
        </div>

        <form onSubmit={onSubmit}>
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </label>
          <button className="btn-primary" type="submit" disabled={busy || loading}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        {error && <p className="error">{error}</p>}
        {session && profileError && (
          <p className="error">
            {profileError}{' '}
            <button type="button" className="link" onClick={signOut}>
              Sign out
            </button>
          </p>
        )}
      </div>
    </div>
  )
}
