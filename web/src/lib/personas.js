// Demo sign-in shortcuts. Must match the users created in seed/tmhna_seed_v0.2.sql.
// Emails are public; passwords are typed by the presenter and never shipped in the bundle.
// The persona, approver flag and limit come from ops.profiles after sign-in, not from here.
export const DEMO_USERS = [
  { email: 'dealer@demo.tmhna.test', label: 'Dealer', hint: 'Crossroads Lift Co. parts counter' },
  { email: 'svc.manager@demo.tmhna.test', label: 'Service manager', hint: 'Approver, limit $10,000' },
  { email: 'ops.director@demo.tmhna.test', label: 'Ops director', hint: 'Second approver, limit $50,000' },
]

export const PERSONA_LABELS = {
  dealer: 'Dealer',
  parts_counter: 'Parts counter',
  service_manager: 'Service manager',
  ops_director: 'Ops director',
  planner: 'Planner',
  buyer: 'Buyer',
  finance_analyst: 'Finance analyst',
}

// Where each persona lands after sign-in. Navigation only: the database decides
// who can approve, so every signed-in user can still open every route.
export function homeFor(persona) {
  return ['service_manager', 'ops_director'].includes(persona) ? '/control-tower' : '/assistant'
}
