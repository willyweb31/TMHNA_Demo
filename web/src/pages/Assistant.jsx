// Screen 1 (SPEC.md section 10): dealer / parts counter chat.
// TODO: POST {run_id, message} to `${N8N_URL}/chat` with the bearer token (SPEC section 7),
// render reply + citation chips, side panel for the truck or part in focus.
const SUGGESTED = [
  'Is a hydraulic pump for truck SN 1042 in stock near Columbus?',
  'What does fault E-221 on RYM-7741 usually mean?',
  'Order a spare drive motor for Muscatine.',
]

export default function Assistant() {
  return (
    <section className="page">
      <h1>Assistant</h1>
      <p className="muted">Chat with the orchestrator. Answers cite stock, SOP or knowledge-graph sources.</p>
      <div className="panel">
        <p className="muted">Suggested prompts</p>
        <ul>
          {SUGGESTED.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        <p className="placeholder">Chat thread goes here (WF4 not built yet).</p>
      </div>
    </section>
  )
}
