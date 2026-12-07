import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import webpush from 'npm:web-push@3.6.7'

const projectUrl = Deno.env.get('SUPABASE_URL') ?? ''
const publishableKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? ''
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
function validPushEndpoint(value: string) {
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    const allowedHost = host === 'fcm.googleapis.com'
      || host.endsWith('.push.apple.com')
      || host.endsWith('.push.services.mozilla.com')
      || host.endsWith('.notify.windows.com')
      || host === 'updates.push.services.mozilla.com'
    return url.protocol === 'https:' && allowedHost
  } catch { return false }
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin') ?? ''
  if (!origin || !allowedOrigins.includes(origin)) return json({ error: 'Origin is not allowed.' }, 403)
  const headers = corsHeaders(origin)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, headers)

  const authorization = request.headers.get('authorization') ?? ''
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
  if (!token) return json({ error: 'Sign in to manage notifications.' }, 401, headers)
  if (!projectUrl || !publishableKey || !serviceKey) return json({ error: 'Notification service is not configured.' }, 503, headers)

  const userClient = createClient(projectUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: 'Bearer ' + token } },
  })
  const { data: userData, error: userError } = await userClient.auth.getUser(token)
  if (userError || !userData.user?.email_confirmed_at) return json({ error: 'Verified sign-in required.' }, 401, headers)
  const userId = userData.user.id
  const admin = createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  let input: { action?: string; subscription?: PushSubscriptionJSON; messageId?: string }
  try { input = await request.json() } catch { return json({ error: 'Invalid request body.' }, 400, headers) }

  if (input.action === 'status') {
    const ready = Boolean(vapidPublicKey && vapidPrivateKey && vapidSubject && allowedOrigins.includes(origin))
    const endpoint = input.subscription?.endpoint
    if (!ready || typeof endpoint !== 'string' || !validPushEndpoint(endpoint)) {
      return json({ ready, subscribed: false }, 200, headers)
    }
    const { data: saved, error } = await admin.from('notification_subscriptions')
      .select('id').eq('user_id', userId).eq('endpoint', endpoint).maybeSingle()
    if (error) return json({ error: 'Could not verify the saved notification subscription.' }, 500, headers)
    return json({ ready, subscribed: Boolean(saved) }, 200, headers)
  }

  if (input.action === 'subscribe' || input.action === 'unsubscribe') {
    const subscription = input.subscription
    if (!subscription?.endpoint || typeof subscription.endpoint !== 'string' || !validPushEndpoint(subscription.endpoint)) {
      return json({ error: 'Invalid push endpoint.' }, 400, headers)
    }
    if (input.action === 'unsubscribe') {
      const { error } = await admin.from('notification_subscriptions')
        .delete().eq('user_id', userId).eq('endpoint', subscription.endpoint)
      if (error) return json({ error: 'Could not remove the notification subscription.' }, 500, headers)
      return json({ ok: true }, 200, headers)
    }
    if (!subscription.keys?.p256dh || !subscription.keys?.auth
      || subscription.keys.p256dh.length > 256 || subscription.keys.auth.length > 256) {
      return json({ error: 'Invalid push subscription keys.' }, 400, headers)
    }
    const { data: existing, error: lookupError } = await admin.from('notification_subscriptions')
      .select('user_id').eq('endpoint', subscription.endpoint).maybeSingle()
    if (lookupError) return json({ error: 'Could not verify the notification subscription.' }, 500, headers)
    if (existing && existing.user_id !== userId) return json({ error: 'That notification subscription belongs to another account.' }, 403, headers)
    const { error } = await admin.from('notification_subscriptions').upsert({
      user_id: userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth_secret: subscription.keys.auth,
    }, { onConflict: 'endpoint' })
    if (error) return json({ error: 'Could not save the notification subscription.' }, 500, headers)
    return json({ ok: true }, 200, headers)
  }

  if (input.action !== 'deliver' || !input.messageId || !/^[0-9a-f-]{36}$/i.test(input.messageId)) {
    return json({ error: 'Unsupported notification operation.' }, 400, headers)
  }
  if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
    return json({ error: 'Web Push VAPID keys are not configured.' }, 503, headers)
  }

  // This JWT-scoped RPC verifies that the caller is the audit sender for this
  // exact message. It returns only the recipient ID, never content or identity.
  const { data: recipientId, error: authorizationError } = await userClient
    .rpc('get_my_sent_letter_recipient', { p_message_id: input.messageId })
  if (authorizationError || !recipientId) return json({ error: 'Letter notification is not authorized.' }, 403, headers)

  const { data: subscriptions, error: subscriptionError } = await admin
    .from('notification_subscriptions').select('id,endpoint,p256dh,auth_secret').eq('user_id', recipientId)
  if (subscriptionError) return json({ error: 'Could not load notification destinations.' }, 500, headers)

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)
  const payload = JSON.stringify({
    title: 'You received a new anonymous Christmas letter!',
    body: 'Open Santa’s mailbox to read it.',
    url: '/mailbox',
  })
  await Promise.all((subscriptions ?? []).map(async (row) => {
    try {
      await webpush.sendNotification({
        endpoint: row.endpoint,
        keys: { p256dh: row.p256dh, auth: row.auth_secret },
      }, payload)
    } catch (error) {
      const status = Number((error as { statusCode?: number })?.statusCode)
      if (status === 404 || status === 410) {
        await admin.from('notification_subscriptions').delete().eq('id', row.id).eq('user_id', recipientId)
      }
    }
  }))
  return json({ ok: true }, 200, headers)
})

