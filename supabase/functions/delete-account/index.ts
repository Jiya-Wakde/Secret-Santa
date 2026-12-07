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

function logDatabaseError(operation: string, error: { code?: string; message?: string }) {
  // Keep logs useful for diagnosing schema/permission failures without
  // including user IDs, addresses, tokens, or query result data.
  console.error(`[delete-account] ${operation} failed`, {
    code: error.code ?? 'unknown',
    message: error.message ?? 'Unknown database error',
  })
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin') ?? ''
  if (!origin || !allowedOrigins.includes(origin)) return json({ error: 'This app origin is not allowed.' }, 403)
  const headers = corsHeaders(origin)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, headers)
  if (!projectUrl || !publishableKey || !serviceKey) {
    return json({ error: 'Account deletion is not configured on the server.' }, 503, headers)
  }

  const authorization = request.headers.get('authorization') ?? ''
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
  if (!token) return json({ error: 'Sign in before deleting your account.' }, 401, headers)

  const userClient = createClient(projectUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: userData, error: userError } = await userClient.auth.getUser(token)
  const user = userData.user
  if (userError || !user || !user.email_confirmed_at) {
    return json({ error: 'A verified Supabase sign-in is required.' }, 401, headers)
  }
  if (!user.email) return json({ error: 'This account has no email address to reverify.' }, 400, headers)

  let input: { password?: unknown; confirmation?: unknown; userId?: unknown }
  try { input = await request.json() } catch { return json({ error: 'The deletion request must contain valid JSON.' }, 400, headers) }
  if (input.userId !== undefined) {
    return json({ error: 'Do not send a user ID. The account is derived from your signed-in session.' }, 400, headers)
  }
  if (input.confirmation !== 'DELETE') {
    return json({ error: 'Type DELETE exactly to confirm permanent account deletion.' }, 400, headers)
  }
  if (typeof input.password !== 'string' || input.password.length === 0 || input.password.length > 1024) {
    return json({ error: 'Enter your password to verify your identity.' }, 400, headers)
  }

  // Verify the password against Supabase Auth on the server. Do not persist or
  // return the verification session. The user ID always comes from getUser(token).
  const passwordVerifier = createClient(projectUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: verifiedCredentials, error: passwordError } = await passwordVerifier.auth.signInWithPassword({
    email: user.email,
    password: input.password,
  })
  if (passwordError || verifiedCredentials.user?.id !== user.id) {
    return json({ error: 'Password verification failed. Check your password and try again.' }, 401, headers)
  }

  const admin = createClient(projectUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // The deployed schema grants SELECT to authenticated (RLS-protected) users,
  // but not to service_role. Use this verified user's client for group reads;
  // RLS limits the result to groups they belong to. The service-role client is
  // reserved for the Auth Admin API below.
  const { data: hostedGroups, error: hostQueryError } = await userClient
    .from('exchange_groups').select('id,name').eq('host_id', user.id)
  if (hostQueryError) {
    logDatabaseError('owned-groups query', hostQueryError)
    return json({ error: 'We could not verify group ownership, so no changes were made. Please retry or contact support.' }, 500, headers)
  }
  const hostedGroupIds = (hostedGroups ?? []).map((group) => group.id)
  let blockedGroups: Array<{ id: string; name: string; memberCount: number }> = []
  if (hostedGroupIds.length) {
    const { data: otherMemberships, error: memberQueryError } = await userClient
      .from('group_members').select('group_id').in('group_id', hostedGroupIds).neq('user_id', user.id)
    if (memberQueryError) {
      logDatabaseError('owned-group member query', memberQueryError)
      return json({ error: 'We could not verify your group members, so no changes were made. Please retry or contact support.' }, 500, headers)
    }
    const otherMemberCounts = new Map<string, number>()
    for (const membership of otherMemberships ?? []) {
      otherMemberCounts.set(membership.group_id, (otherMemberCounts.get(membership.group_id) ?? 0) + 1)
    }
    blockedGroups = (hostedGroups ?? [])
      .filter((group) => otherMemberCounts.has(group.id))
      .map((group) => ({
        id: group.id,
        name: group.name,
        memberCount: (otherMemberCounts.get(group.id) ?? 0) + 1,
      }))
  }
  if (blockedGroups.length) {
    return json({
      error: 'Transfer hosting or delete each group with other members before deleting your account.',
      blockedGroups,
    }, 409, headers)
  }

  // Deleting a participant in a drawn exchange would invalidate its one-to-one
  // assignments and anonymous-letter audit chain. Keep that exchange intact.
  const { data: memberships, error: membershipError } = await userClient
    .from('group_members').select('group_id').eq('user_id', user.id)
  if (membershipError) {
    logDatabaseError('member-groups query', membershipError)
    return json({ error: 'We could not verify your Secret Santa exchanges, so no changes were made. Please retry or contact support.' }, 500, headers)
  }
  const memberGroupIds = [...new Set((memberships ?? []).map((row) => row.group_id))]
  if (memberGroupIds.length) {
    const { data: groups, error: groupError } = await userClient
      .from('exchange_groups').select('id,name,status').in('id', memberGroupIds).in('status', ['drawing', 'complete'])
    if (groupError) {
      logDatabaseError('drawn-group query', groupError)
      return json({ error: 'We could not verify your Secret Santa exchanges, so no changes were made. Please retry or contact support.' }, 500, headers)
    }
    if (groups?.length) {
    return json({
      error: 'Your account is part of a drawn exchange. Ask its host to delete that group before deleting your account.',
      blockedGroups: groups.map(({ id, name }) => ({ id, name })),
    }, 409, headers)
    }
  }

  // Delete each empty owned group through the existing caller-authorized RPC.
  // userClient carries the verified user's bearer token, so the database checks
  // auth.uid() and host ownership itself. No group ID is accepted from the body.
  for (const group of hostedGroups ?? []) {
    const { error: groupDeleteError } = await userClient.rpc('delete_secret_santa_group', {
      p_group_id: group.id,
    })
    if (groupDeleteError) {
      return json({
        error: `Could not safely delete your empty group “${group.name}”. Refresh and try again.`,
      }, 409, headers)
    }
  }

  // Auth deletion cascades profiles, private addresses, notification
  // subscriptions and eligible open-group memberships under the existing
  // foreign keys. The database guard preserves groups with other members.
  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id, false)
  if (deleteError) {
    return json({
      error: 'Supabase could not delete the account. A group or exchange may need to be resolved first.',
    }, 409, headers)
  }

  return json({ deleted: true }, 200, headers)
})
