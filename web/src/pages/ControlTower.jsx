import { Link } from 'react-router-dom'

// Screen 2 (SPEC.md section 10): live activity feed + device simulator.
// The approvals queue lives on its own route (/approvals).
// TODO: Realtime on ops.events, ops.agent_runs, ops.audit_log filtered by demo_session_id,
// grouped by run_id; simulator buttons POST to /telemetry/iwarehouse, /telemetry/myinsights,
// /event/bin-low; Reset button POSTs /reset.
export default function ControlTower() {
  return (
    <section className="page">
      <h1>Control Tower</h1>
      <p className="muted">
        Live activity for the current demo session. Decisions happen on <Link to="/approvals">Approvals</Link>.
      </p>
      <div className="grid-2">
        <div className="panel">
          <h2>Activity feed</h2>
          <p className="placeholder">One row per step, grouped by run_id.</p>
        </div>
        <div className="panel">
          <h2>Device simulator</h2>
          <p className="placeholder">Bin low (Line 3) · Raymond fault (iWAREHOUSE) · Toyota fault (MyInsights)</p>
          <p className="placeholder">AMR mission status · Reset demo</p>
        </div>
      </div>
    </section>
  )
}
