import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { PERSONA_LABELS } from '../lib/personas'
import { formatMoney, isDevMode } from '../lib/format'
import { useMockDemo } from '../lib/mockStore'
import { MOCK_MODE, MOCK_PROFILES } from '../mocks'

export default function Header() {
  const { profile, enterAs } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const mockSnap = useMockDemo()
  const devChrome = isDevMode(location.search)

  const awaitingCount = MOCK_MODE
    ? mockSnap.proposals.filter((p) => p.status === 'awaiting_approval').length
    : null

  // Switch role only goes to the role screen; EnterDemo closes the session once it is there. Ending
  // the session here instead would let RequireAuth redirect first and remember this page as "from",
  // so the next role would land on the previous role's page. The sessionStorage flag tells EnterDemo
  // to ignore any "from" picked up later (e.g. pressing Back to an old page) for the next entry.
  function switchRole() {
    sessionStorage.setItem('demo-switched', '1')
    navigate({ pathname: '/', search: location.search }, { replace: true, state: { switching: true } })
  }

  async function handleQuickSwitch(e) {
    const email = e.target.value
    if (!email) return
    await enterAs(email)
  }

  return (
    <header className="header">
      <div className="header-brand">
        <div className="wordmark">TMHNA Agent Console</div>
        {MOCK_MODE && devChrome && <span className="mock-pill">Mock Mode</span>}
      </div>

      <nav aria-label="Primary navigation">
        <NavLink to={`/assistant${location.search}`}>Assistant</NavLink>
        <NavLink to={`/approvals${location.search}`}>
          Approvals
          {awaitingCount != null && awaitingCount > 0 && (
            <span className="nav-count" title="Proposals awaiting human approval">
              {awaitingCount}
            </span>
          )}
        </NavLink>
        <NavLink to={`/control-tower${location.search}`}>Control Tower</NavLink>
      </nav>

      {profile && (
        <div className="who">
          <div className="who-identity">
            <span className="who-name">{profile.display_name}</span>
            <span className="badge">{PERSONA_LABELS[profile.persona] ?? profile.persona}</span>
            <span className="muted-light num nowrap">
              {profile.can_approve
                ? `Limit ${formatMoney(profile.approval_limit)}`
                : profile.business_partner
                  ? `Dealer ${profile.business_partner}`
                  : 'No approval authority'}
            </span>
          </div>

          {MOCK_MODE ? (
            <>
              <select
                aria-label="Switch demo role"
                className="persona-select"
                value={profile.email ?? ''}
                onChange={handleQuickSwitch}
              >
                {MOCK_PROFILES.map((u) => (
                  <option key={u.email} value={u.email}>
                    {PERSONA_LABELS[u.persona] ?? u.persona} (
                    {u.can_approve ? formatMoney(u.approval_limit) : 'No approve'})
                  </option>
                ))}
              </select>
              <button type="button" className="btn-ghost" onClick={switchRole}>
                Switch role
              </button>
            </>
          ) : (
            <button type="button" className="btn-ghost" onClick={switchRole}>
              Switch role
            </button>
          )}
        </div>
      )}
    </header>
  )
}
