import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { DEMO_PASSWORD, useAuth } from '../auth/AuthProvider'
import { DEMO_USERS, homeFor } from '../lib/personas'
import { MOCK_MODE } from '../mocks'

// Entry screen (12/9): one button per demo role, no credential fields. The page used to be a
// login form; Microsoft Defender Safe Links flagged a new domain whose first page asked for a
// password, so each role button now enters the demo directly (see AuthProvider.enterAs).
export default function EnterDemo() {
  const { session, profile, profileError, loading, enterAs, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [error, setError] = useState(null)
  const [busyEmail, setBusyEmail] = useState(null)
  const misconfigured = !MOCK_MODE && !DEMO_PASSWORD

  // Once the profile loads, go where this persona works (or back to where they were headed)
  useEffect(() => {
    if (!profile) return
    const destination = location.state?.from
    navigate({
      pathname: destination?.pathname ?? homeFor(profile.persona),
      search: destination?.search ?? location.search,
    }, { replace: true })
  }, [profile, navigate, location.search, location.state])

  async function enter(email) {
    if (busyEmail) return
    setBusyEmail(email)
    setError(null)
    const { error } = await enterAs(email)
    if (error) setError(`Couldn't enter the demo: ${error.message}`)
    setBusyEmail(null)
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

          <div className="muted-light">Academic prototype, IU MSIS x TMHNA case. No real data.</div>
        </div>

        <div className="login-card">
          <h1 className="wordmark wordmark-dark" style={{ margin: 0, fontSize: 'inherit' }}>Choose a demo role</h1>
          <p className="muted-sm">
            Each role sees the same live system. What a role may approve, and up to what dollar limit, is enforced by the database.
          </p>

          <div className="persona-picker">
            {DEMO_USERS.map((u) => (
              <button
                key={u.email}
                type="button"
                className={`persona-chip ${busyEmail === u.email ? 'active' : ''}`}
                onClick={() => enter(u.email)}
                disabled={Boolean(busyEmail) || loading || misconfigured}
              >
                <div>
                  <strong>{u.name}, {u.label}</strong>
                  <span>{u.hint}</span>
                </div>
                <span className="mono nowrap" style={{ fontSize: '0.78rem', whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {busyEmail === u.email ? 'Entering…' : 'Enter demo →'}
                </span>
              </button>
            ))}
          </div>

          {misconfigured && (
            <div className="banner banner-refusal" style={{ marginTop: '0.85rem' }}>
              <span>Configuration error: this build has no VITE_DEMO_PASSWORD, so the roles can't open. Add it in Vercel and redeploy.</span>
            </div>
          )}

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
                  Choose another role
                </button>
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
