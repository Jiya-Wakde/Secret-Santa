import { supabase } from '../supabase'

function requireSupabase() {
  if (!supabase) throw new Error('Supabase is not configured. Add the project URL and publishable key to .env.')
  return supabase
}

export async function registerAccount({ email, password, displayName, address, next = '/dashboard' }) {
  const client = requireSupabase()
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
    options: {
      emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
      data: {
        display_name: displayName.trim(),
        address_line1: address.addressLine1.trim(),
        address_line2: address.addressLine2?.trim() || null,
        city: address.city.trim(),
        state: address.state.trim(),
        postal_code: address.postalCode.trim(),
        delivery_instructions: address.deliveryInstructions?.trim() || null,
      },
    },
  })
  if (error) throw error
  return data
}

export async function signIn(email, password) {
  const { data, error } = await requireSupabase().auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw error
  return data
}

export async function signOut() {
  const { error } = await requireSupabase().auth.signOut()
  if (error) throw error
}

export async function reauthenticateWithPassword(email, password) {
  const { data, error } = await requireSupabase().auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw error
  return data
}

export async function beginAccountDeletionProviderReauth(provider) {
  const redirectTo = `${window.location.origin}/auth/callback?next=delete-account`
  const { data, error } = await requireSupabase().auth.signInWithOAuth({
    provider,
    options: { redirectTo, queryParams: { prompt: 'login' } },
  })
  if (error) throw error
  if (!data?.url) throw new Error('The identity provider did not start a fresh sign-in.')
  window.location.assign(data.url)
}

export async function clearLocalSession() {
  const { error } = await requireSupabase().auth.signOut({ scope: 'local' })
  if (error) throw error
}

export async function resendVerification(email) {
  const { error } = await requireSupabase().auth.resend({ type: 'signup', email: email.trim() })
  if (error) throw error
}

export async function requestPasswordReset(email) {
  const { error } = await requireSupabase().auth.resetPasswordForEmail(email.trim(), {
    redirectTo: `${window.location.origin}/reset-password`,
  })
  if (error) throw error
}

export async function updatePassword(password) {
  const { error } = await requireSupabase().auth.updateUser({ password })
  if (error) throw error
}
