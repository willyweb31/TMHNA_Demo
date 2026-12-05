import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './AuthProvider'

export default function RequireAuth({ children }) {
  const { session, profile, loading } = useAuth()
  const location = useLocation()

  if (loading) return <p className="page-status">Loading…</p>
  if (!session || !profile) return <Navigate to="/login" replace state={{ from: location }} />
  return children
}
