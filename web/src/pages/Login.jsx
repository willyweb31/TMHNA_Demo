import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { DEMO_USERS, homeFor } from '../lib/personas'
import { MOCK_MODE } from '../mocks'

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
    if (!profile) return
    const destination = location.state?.from
    navigate({
      pathname: destination?.pathname ?? homeFor(profile.persona),
      search: destination?.search ?? location.search,
    }, { replace: true })
  }, [profile, navigate, location.search, location.state])

  async function onSubmit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await signIn(email.trim(), password)
    if (error) setError(error.message)
    setBusy(false)
  }

  function pickPersona(userEmail) {
    setEmail(userEmail)
    setError(null)
  }

  return (
    <div className="login">
      <div className="login-shell">
        <div className="login-aside">
          <div>
            <div className="wordmark" style={{ fontSize: '1.35rem', marginBottom: '0.6rem' }}>
              TMHNA Agent Console
            </div>
            <h2>The AI proposes. The database decides.</h2>
          </div>

          <ul className="login-points">
            <li>
              <strong>Verified Delivery Dates</strong>
              Fleet dates and plant splits come from deterministic plant capacity, never from an AI estimate.
            </li>
            <li>
              <strong>Jidoka Gate &amp; Dual Approvals</strong>
              Jidoka: stop and call a person when something is off. Database rules assign auto, single, or dual tiers and enforce limits, separation of duties, and the two-person rule.
            </li>
            <li>
              <strong>People &amp; Truck Telemetry</strong>
              Dealer fleet chats and Raymond or Toyota truck faults flow through one governed approval layer.
            </li>
          </ul>

          <div className="muted-light">
            {MOCK_MODE
              ? 'Demo dataset loaded. Pick any role and sign in.'
              : 'Connected to database authentication.'}
          </div>
        </div>

        <div className="login-card">
          <div className="wordmark wordmark-dark">Sign in</div>
          <p className="muted-sm">Select a demo persona. Role, approval authority, and dollar limits are enforced by the database.</p>

          <div className="persona-picker">
            {DEMO_USERS.map((u) => (
              <button
                key={u.email}
                type="button"
                className={`persona-chip ${email === u.email ? 'active' : ''}`}
                onClick={() => pickPersona(u.email)}
              >
                <div>
                  <strong>{u.label}</strong>
                  <span>{u.hint}</span>
                </div>
                <span className="mono" style={{ fontSize: '0.78rem' }}>
                  {email === u.email ? 'Selected' : 'Select'}
                </span>
              </button>
            ))}
          </div>

          <form onSubmit={onSubmit}>
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Pick a persona above or enter email"
                required
                autoComplete="username"
              />
            </label>
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={MOCK_MODE ? 'Any password works in mock mode' : 'Enter password'}
                required={!MOCK_MODE}
                autoComplete="current-password"
              />
            </label>
            <button className="btn-primary btn-block" type="submit" disabled={busy || loading}>
              {busy ? 'Signing in…' : 'Sign in to Console'}
            </button>
          </form>

          {error && (
            <div className="banner banner-refusal" style={{ marginTop: '0.85rem' }}>
              <span>{error}</span>
            </div>
          )}

          {session && profileError && (
            <div className="banner banner-refusal" style={{ marginTop: '0.85rem' }}>
              <span>
                {profileError}{' '}
                <button type="button" className="link" onClick={signOut}>
                  Sign out
                </button>
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
