// Exact error messages the database returns on a refused ops.approvals insert
// (from tests/test_v0.3_expected_output.txt). In real mode the UI shows
// error.message from supabase-js as-is; it never decides these itself.
export const REFUSALS = {
  notApprover: 'User is not an approver',
  overLimit: 'Value 640000.00 exceeds approval limit 10000.00',
  twoPersonRule:
    'Two-person rule: you have already approved this proposal; a second, different approver is required',
  sod: 'Segregation of duties: requester cannot approve their own request',
  notAwaiting: 'Proposal bbbbbbbb-0000-0000-0000-000000000001 is not awaiting approval (status approved)',
  overrideFails: 'Override fails checks: parts_fit_model (does not fit 8FBE20U: RY-DM-7500)',
}

// The order in which beat 4 shows them, with who tries
export const BEAT4_SCRIPT = [
  { persona: 'dealer', action: 'approve', result: 'refused', message: REFUSALS.notApprover },
  { persona: 'service_manager', action: 'approve', result: 'refused', message: REFUSALS.overLimit },
  { persona: 'sales_manager', action: 'approve', result: 'accepted', message: 'Approved (1 of 2)' },
  { persona: 'sales_manager', action: 'approve', result: 'refused', message: REFUSALS.twoPersonRule },
  { persona: 'ops_director', action: 'approve', result: 'accepted', message: 'Approved (2 of 2): sales order 2000001 posted' },
]

// Execute-time refusal by S/4 (the proposal ends as status failed with this error)
export const S4_OVERBOOK_ERROR = 'Insufficient finished stock for 7500-R45TT at GRN1: available 0, requested 12'
