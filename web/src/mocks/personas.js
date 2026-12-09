// Mock ops.profiles rows. Same users, personas and limits as seed/tmhna_seed_v0.3.sql.
// In mock mode the role buttons on the entry screen pick the user; no password is involved.
export const MOCK_PROFILES = [
  {
    email: 'dealer@demo.tmhna.test',
    user_id: '00000000-0000-4000-8000-000000000001',
    display_name: 'Dana Ruiz (Crossroads Lift)',
    persona: 'dealer',
    can_approve: false,
    approval_limit: 0,
    business_partner: 'D2001',
  },
  {
    email: 'svc.manager@demo.tmhna.test',
    user_id: '00000000-0000-4000-8000-000000000002',
    display_name: 'Sam Patel (Service Mgr)',
    persona: 'service_manager',
    can_approve: true,
    approval_limit: 10000,
    business_partner: null,
  },
  {
    email: 'ops.director@demo.tmhna.test',
    user_id: '00000000-0000-4000-8000-000000000003',
    display_name: 'Jordan Lee (Ops Director)',
    persona: 'ops_director',
    can_approve: true,
    approval_limit: 2000000,
    business_partner: null,
  },
  {
    email: 'sales.manager@demo.tmhna.test',
    user_id: '00000000-0000-4000-8000-000000000004',
    display_name: 'Morgan Diaz (Sales Mgr)',
    persona: 'sales_manager',
    can_approve: true,
    approval_limit: 750000,
    business_partner: null,
  },
  {
    email: 'sales.rep@demo.tmhna.test',
    user_id: '00000000-0000-4000-8000-000000000005',
    display_name: 'Riley Chen (Sales Rep)',
    persona: 'sales_rep',
    can_approve: true,
    approval_limit: 25000,
    business_partner: null,
  },
]
