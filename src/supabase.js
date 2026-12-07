import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

function validateSupabaseConfig(candidateUrl, candidateKey) {
  if (!candidateUrl || !candidateKey) {
    return 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.'
  }

  let parsedUrl
  try {
    parsedUrl = new URL(candidateUrl)
  } catch {
    return 'VITE_SUPABASE_URL must be a valid HTTPS URL (localhost may use HTTP).'
  }

  const isLocalHttp = parsedUrl.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsedUrl.hostname)
  if (parsedUrl.protocol !== 'https:' && !isLocalHttp) {
    return 'VITE_SUPABASE_URL must use HTTPS outside localhost.'
  }

  if (/^(your_|placeholder|change-me)/i.test(candidateKey)) {
    return 'VITE_SUPABASE_PUBLISHABLE_KEY is still a placeholder.'
  }

  // Accept current publishable keys and legacy anon JWT keys, but reject
  // service-role/secret JWTs if one is accidentally put in a VITE_ variable.
  if (candidateKey.startsWith('sb_publishable_')) return ''
  if (candidateKey.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(atob(candidateKey.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
      if (payload.role === 'anon') return ''
      if (payload.role === 'service_role') {
        return 'A service-role key cannot be used in frontend configuration.'
      }
    } catch {
      return 'VITE_SUPABASE_PUBLISHABLE_KEY is not a valid publishable or anon key.'
    }
  }

  return 'VITE_SUPABASE_PUBLISHABLE_KEY must be a Supabase publishable key or legacy anon key.'
}

export const supabaseConfigError = validateSupabaseConfig(url, publishableKey)
export const isSupabaseConfigured = supabaseConfigError === ''

// Supabase's publishable key is intended for browser use. Secret/service keys
// must never be placed in VITE_ variables or imported by frontend modules.
export const supabase = isSupabaseConfigured
  ? createClient(url, publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null
