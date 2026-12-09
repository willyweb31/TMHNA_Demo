import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import RequireAuth from './auth/RequireAuth'
import Header from './components/Header'
import EnterDemo from './pages/EnterDemo'
import Assistant from './pages/Assistant'
import ControlTower from './pages/ControlTower'
import Approvals from './pages/Approvals'

function Shell() {
  return (
    <RequireAuth>
      <Header />
      <main>
        <Outlet />
      </main>
    </RequireAuth>
  )
}

export default function App() {
  const { search, state } = useLocation()
  return (
    <Routes>
      {/* The root is the role picker; /login is kept as a redirect so old links still work */}
      <Route path="/" element={<EnterDemo />} />
      <Route path="/login" element={<Navigate to={`/${search}`} replace state={state} />} />
      <Route element={<Shell />}>
        <Route path="/assistant" element={<Assistant />} />
        <Route path="/control-tower" element={<ControlTower />} />
        <Route path="/approvals" element={<Approvals />} />
      </Route>
      <Route path="*" element={<Navigate to={`/${search}`} replace />} />
    </Routes>
  )
}
