import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const envError =
  !url || !anonKey
    ? 'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy web/.env.example to web/.env.local and fill it in.'
    : null

// The anon key is public by design. Row level security and the ops triggers
// are what protect the data, not this key.
export const supabase = envError ? null : createClient(url, anonKey)

// Exposed schemas (Supabase Settings > API): ops and kg. s4 is never exposed.
export const ops = () => supabase.schema('ops')
export const kg = () => supabase.schema('kg')

export const N8N_URL = import.meta.env.VITE_N8N_URL ?? ''
