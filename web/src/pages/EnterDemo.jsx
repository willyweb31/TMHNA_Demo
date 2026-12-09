import { useEffect, useRef, useState } from 'react'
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
  // After Switch role, the previous session is still being closed for a moment. Entering a new role
  // before that finishes would let the old sign-out log the new person out, so wait for it.
  const closingPrevious = Boolean(location.state?.switching && session)

  // Close the previous role's session here, on the role screen (not in the header), so the page
  // guard never sees a missing session on a protected page. signOut always clears it (see AuthProvider).
  // `entering` marks a role button click in progress: the session that appears then is the NEW
  // person's and must never be closed (in mock mode it appears before the switching flag clears).
  const closing = useRef(false)
  const entering = useRef(false)
  useEffect(() => {
    if (!location.state?.switching || !session || closing.current || entering.current) return
    closing.current = true
    signOut().finally(() => { closing.current = false })
  }, [location.state, session, signOut])

  // Once the profile loads, go where this persona works (or back to where they were headed).
  // Two guards against a stale profile: during Switch role the old profile is still loaded for a
  // moment (switching flag), and right after a new role enters, the previous person's profile can
  // linger until the new one loads (so the profile must belong to the current session's user).
  const sessionUserId = session?.user?.id
  useEffect(() => {
    if (!profile || (location.state?.switching && !entering.current)) return
    if (!sessionUserId || profile.user_id !== sessionUserId) return
    // After a Switch role, a remembered page belongs to the previous role (e.g. after pressing Back),
    // so only a genuine deep link from a fresh visit is honoured.
    const switched = sessionStorage.getItem('demo-switched')
    const destination = switched ? null : location.state?.from
    sessionStorage.removeItem('demo-switched')
    navigate({
      pathname: destination?.pathname ?? homeFor(profile.persona),
      search: destination?.search ?? location.search,
    }, { replace: true })
  }, [profile, sessionUserId, navigate, location.search, location.state])

  async function enter(email) {
    if (busyEmail || closingPrevious) return
    entering.current = true
    setBusyEmail(email)
    setError(null)
    // The buttons only enable once the previous session is closed, so the switching flag can go now.
    // Clearing it before signing in matters: while it is set, the effect above closes any session,
    // which would sign the new person straight back out.
    if (location.state?.switching) navigate({ pathname: '/', search: location.search }, { replace: true })
    const { error } = await enterAs(email)
    if (error) {
      setError(`Couldn't enter the demo: ${error.message}`)
      entering.current = false
    }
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
            <p className="login-tagline">The AI proposes. The database decides.</p>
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

          <div className="persona-picker" aria-live="polite" aria-busy={Boolean(busyEmail) || closingPrevious}>
            {DEMO_USERS.map((u) => (
              <button
                key={u.email}
                type="button"
                className={`persona-chip ${busyEmail === u.email ? 'active' : ''}`}
                onClick={() => enter(u.email)}
                disabled={Boolean(busyEmail) || closingPrevious || loading || misconfigured}
              >
                <div>
                  <strong>{u.name}, {u.label}</strong>
                  <span>{u.hint}</span>
                </div>
                <span className="mono nowrap" style={{ fontSize: '0.78rem', whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {busyEmail === u.email ? 'Entering…' : closingPrevious ? 'One moment…' : 'Enter demo →'}
                </span>
              </button>
            ))}
          </div>

          {misconfigured && (
            <div className="banner banner-refusal" role="alert" style={{ marginTop: '0.85rem' }}>
              <span>Configuration error: this build has no VITE_DEMO_PASSWORD, so the roles can't open. Add it in Vercel and redeploy.</span>
            </div>
          )}

          {error && (
            <div className="banner banner-refusal" role="alert" style={{ marginTop: '0.85rem' }}>
              <span>{error}</span>
            </div>
          )}

          {session && profileError && (
            <div className="banner banner-refusal" role="alert" style={{ marginTop: '0.85rem' }}>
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
