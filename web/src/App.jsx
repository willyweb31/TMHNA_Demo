import { Navigate, Outlet, Route, Routes } from 'react-router-dom'
import RequireAuth from './auth/RequireAuth'
import Header from './components/Header'
import Login from './pages/Login'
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
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Shell />}>
        <Route path="/assistant" element={<Assistant />} />
        <Route path="/control-tower" element={<ControlTower />} />
        <Route path="/approvals" element={<Approvals />} />
      </Route>
      <Route path="*" element={<Navigate to="/assistant" replace />} />
    </Routes>
  )
}
