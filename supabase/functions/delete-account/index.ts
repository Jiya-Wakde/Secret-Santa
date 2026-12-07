import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const projectUrl = Deno.env.get('SUPABASE_URL') ?? ''
const publishableKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
  .split(',').map((origin) => origin.trim()).filter(Boolean)

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })

function corsHeaders(origin: string) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  }
}

function readClaims(token: string) {
  const encoded = token.split('.')[1]
  if (!encoded) return null
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as { sub?: string; auth_time?: number }
  } catch { return null }
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin') ?? ''
  if (!origin || !allowedOrigins.includes(origin)) return json({ error: 'This app origin is not allowed.' }, 403)
  const headers = corsHeaders(origin)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, headers)
  if (!projectUrl || !publishableKey || !serviceKey) return json({ error: 'Account deletion is not configured on the server.' }, 503, headers)

  const authorization = request.headers.get('authorization') ?? ''
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
  if (!token) return json({ error: 'Sign in again before deleting your account.' }, 401, headers)

  const userClient = createClient(projectUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: userData, error: userError } = await userClient.auth.getUser(token)
  const user = userData.user
  if (userError || !user || !user.email_confirmed_at) {
    return json({ error: 'A verified sign-in is required to delete your account.' }, 401, headers)
  }

  // The access token has been validated by Auth above. Require a fresh login so
  // this destructive operation cannot be authorized by a long-lived session.
  const claims = readClaims(token)
  const now = Math.floor(Date.now() / 1000)
  if (claims?.sub !== user.id || !Number.isFinite(Number(claims?.auth_time))
      || now - Number(claims.auth_time) > 5 * 60 || Number(claims.auth_time) > now + 30) {
    return json({ error: 'Please verify your identity again, then confirm account deletion.' }, 401, headers)
  }

  const admin = createClient(projectUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Explain host blockers before invoking Auth Admin. The database trigger is
  // the final race-safe guard and prevents destructive deletion if membership
  // changes between this check and the Auth operation.
  const { data: hostedGroups, error: hostQueryError } = await admin
    .from('exchange_groups')
    .select('id,name,group_members!group_members_group_id_fkey(user_id)')
    .eq('host_id', user.id)
  if (hostQueryError) return json({ error: 'Could not check your group ownership. Please retry.' }, 500, headers)
  const blockedGroups = (hostedGroups ?? [])
    .filter((group) => (group.group_members ?? []).some((member) => member.user_id !== user.id))
    .map(({ id, name, group_members }) => ({ id, name, memberCount: group_members.length }))
  if (blockedGroups.length) {
    return json({
      error: 'Transfer hosting or delete each group with other members before deleting your account.',
      blockedGroups,
    }, 409, headers)
  }

  const { data: assignments, error: assignmentError } = await admin
    .from('assignments').select('group_id').or(`giver_id.eq.${user.id},recipient_id.eq.${user.id}`)
  if (assignmentError) return json({ error: 'Could not check your active exchanges. Please retry.' }, 500, headers)
  const assignmentGroupIds = [...new Set((assignments ?? []).map((row) => row.group_id))]
  if (assignmentGroupIds.length) {
    const { data: groups, error: groupError } = await admin
      .from('exchange_groups').select('id,name').in('id', assignmentGroupIds)
    if (groupError) return json({ error: 'Could not check your active exchanges. Please retry.' }, 500, headers)
    return json({
      error: 'Your name is part of a drawn exchange. Ask its host to delete that group before deleting your account.',
      blockedGroups: groups ?? [],
    }, 409, headers)
  }

  // No user ID is accepted from the request body. The deleted ID always comes
  // from the authenticated, freshly reverified Supabase user.
  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id, false)
  if (deleteError) {
    // Auth deletion and its database cascades roll back together if the profile
    // guard detects a concurrent group/draw change.
    return json({ error: 'Account deletion was blocked by a group or exchange that must remain intact. Refresh and review your groups.' }, 409, headers)
  }

  return json({ deleted: true }, 200, headers)
})
