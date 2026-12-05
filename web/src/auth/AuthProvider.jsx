import { createContext, useContext, useEffect, useState } from 'react'
import { supabase, ops } from '../lib/supabase'

const AuthContext = createContext(null)

// Holds the Supabase session and the signed-in user's row from ops.profiles.
export function AuthProvider({ children }) {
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
    if (!userId) return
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
        else if (!data) setProfileError('Signed in, but this user has no row in ops.profiles. Check the seed file.')
        setProfile(data ?? null)
        setProfileLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  const value = {
    session,
    profile,
    // also loading in the render between a new session and its profile fetch starting
    loading: !sessionReady || profileLoading || (!!userId && !profile && !profileError),
    profileError,
    signIn: (email, password) => supabase.auth.signInWithPassword({ email, password }),
    signOut: () => supabase.auth.signOut(),
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
