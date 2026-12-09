import { createContext, useContext, useEffect, useState } from 'react'
import { supabase, ops } from '../lib/supabase'
import { MOCK_MODE, MOCK_PROFILES } from '../mocks'

const AuthContext = createContext(null)

// Mock mode (dev server only): choosing a role enters as that demo persona.
// No real session exists, so nothing here can reach Supabase.
function MockAuthProvider({ children }) {
  const [profile, setProfile] = useState(null)
  const enterAs = async (email) => {
    const p = MOCK_PROFILES.find((u) => u.email === email)
    if (!p) return { error: { message: 'Mock mode: pick one of the demo roles.' } }
    setProfile(p)
    return { error: null }
  }
  const value = {
    session: profile ? { user: { id: profile.user_id, email: profile.email }, mock: true } : null,
    profile,
    loading: false,
    profileError: null,
    enterAs,
    signOut: async () => setProfile(null),
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function AuthProvider({ children }) {
  return MOCK_MODE ? <MockAuthProvider>{children}</MockAuthProvider> : <RealAuthProvider>{children}</RealAuthProvider>
}

export const DEMO_PASSWORD = import.meta.env.VITE_DEMO_PASSWORD ?? ''

// Holds the Supabase session and the current demo user's row from ops.profiles.
function RealAuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [sessionReady, setSessionReady] = useState(false)
  const [profile, setProfile] = useState(null)
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileError, setProfileError] = useState(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setSessionReady(true)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  const userId = session?.user?.id
  useEffect(() => {
    setProfile(null)
    setProfileError(null)
    if (!userId) {
      setProfileLoading(false)
      return
    }
    let cancelled = false
    setProfileLoading(true)
    ops()
      .from('profiles')
      .select('user_id, display_name, persona, can_approve, approval_limit')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setProfileError(error.message)
        else if (!data) setProfileError('Entered the demo, but this user has no row in ops.profiles. Check the seed file.')
        setProfile(data ?? null)
        setProfileLoading(false)
      })
    return () => {
      cancelled = true
      setProfileLoading(false)
    }
  }, [userId])

  const value = {
    session,
    profile,
    // also loading in the render between a new session and its profile fetch starting
    loading: !sessionReady || profileLoading || (!!userId && !profile && !profileError),
    profileError,
    // One-click demo roles (decided 12/9): each role button still creates a real Supabase session,
    // because the chat (WF4), Reset (WF10), RLS and the approval triggers (SoD, limits, two-person
    // rule) all depend on auth.uid(). The demo-only password is public by design (VITE_ var).
    enterAs: (email) => supabase.auth.signInWithPassword({ email, password: DEMO_PASSWORD }),
    // A normal sign-out also revokes the session on the server; if that call fails (network blip),
    // it keeps the session, which would leave the role screen waiting forever. Fall back to
    // clearing it on this device, which always succeeds.
    signOut: async () => {
      const { error } = await supabase.auth.signOut()
      if (error) await supabase.auth.signOut({ scope: 'local' })
      return { error: null }
    },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
