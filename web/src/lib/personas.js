// Demo roles on the entry screen. Must match the users created in seed/tmhna_seed_v0.3.sql.
// Each button enters as that user with the demo-only password (VITE_DEMO_PASSWORD, public by design).
// The persona, approver flag and limit come from ops.profiles after entering, not from here.
export const DEMO_USERS = [
  { email: 'dealer@demo.tmhna.test', name: 'Dana Ruiz', label: 'Dealer', hint: 'Crossroads Lift Co., places the fleet order' },
  { email: 'svc.manager@demo.tmhna.test', name: 'Sam Patel', label: 'Service manager', hint: 'Approver, limit $10,000' },
  { email: 'sales.manager@demo.tmhna.test', name: 'Morgan Diaz', label: 'Sales manager', hint: 'Approver, limit $750,000' },
  { email: 'ops.director@demo.tmhna.test', name: 'Jordan Lee', label: 'Ops director', hint: 'Second approver, limit $2,000,000' },
  { email: 'sales.rep@demo.tmhna.test', name: 'Riley Chen', label: 'Sales rep', hint: 'Optional extra, limit $25,000' },
]

export const PERSONA_LABELS = {
  dealer: 'Dealer',
  parts_counter: 'Parts counter',
  service_manager: 'Service manager',
  ops_director: 'Ops director',
  planner: 'Planner',
  buyer: 'Buyer',
  finance_analyst: 'Finance analyst',
  sales_manager: 'Sales manager',
  sales_rep: 'Sales rep',
}

// Where each persona lands after entering the demo. Navigation only: the database decides
// who can approve, so every signed-in user can still open every route.
export function homeFor(persona) {
  return ['service_manager', 'ops_director', 'sales_manager'].includes(persona) ? '/control-tower' : '/assistant'
}
