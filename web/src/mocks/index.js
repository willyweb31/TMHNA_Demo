// Mock mode: design the UI with no Supabase project, no n8n and no real passwords.
// Turn on with VITE_MOCK=true in web/.env.local. Only honored by the dev server
// (npm run dev); a production build (npm run build) ignores it, so the deployed
// site can never run on fake data or a fake sign-in.
//
// All data here matches the real shapes in SPEC.md section 7 and the real numbers
// from seed v0.3. When wiring a screen to real data, keep the same field names.
export const MOCK_MODE = import.meta.env.DEV && import.meta.env.VITE_MOCK === 'true'

export * from './personas'
export * from './fleetOrder'
export * from './faults'
export * from './refusals'
export * from './activity'
