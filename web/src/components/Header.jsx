import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { PERSONA_LABELS } from '../lib/personas'

const money = (n) => Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

export default function Header() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()

  async function switchPersona() {
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <header className="header">
      <div className="wordmark">TMHNA Agent Console</div>
      <nav>
        <NavLink to="/assistant">Assistant</NavLink>
        <NavLink to="/control-tower">Control Tower</NavLink>
        <NavLink to="/approvals">Approvals</NavLink>
      </nav>
      {profile && (
        <div className="who">
          <span>{profile.display_name}</span>
          <span className="badge">{PERSONA_LABELS[profile.persona] ?? profile.persona}</span>
          {profile.can_approve && <span className="muted-light">limit {money(profile.approval_limit)}</span>}
          <button type="button" className="btn-ghost" onClick={switchPersona}>
            Switch persona
          </button>
        </div>
      )}
    </header>
  )
}
