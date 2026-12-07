import { supabase } from '../supabase'

function client() {
  if (!supabase) throw new Error('Supabase is not configured. Add the project URL and publishable key to .env.')
  return supabase
}

async function rpc(name, args) {
  const { data, error } = await client().rpc(name, args)
  if (error) throw error
  return data
}

export const createGroup = (input) => rpc('create_secret_santa_group', {
  p_name: input.name,
  p_description: input.description || null,
  p_max_members: Number(input.maxMembers || 7),
  p_deadline: input.deadline || null,
})

export const previewInvite = (code) => rpc('preview_secret_santa_invite', { p_invite_code: code })
export const joinGroup = (code) => rpc('join_secret_santa_group', { p_invite_code: code })
export const setGroupReady = (groupId, ready) => rpc('set_secret_santa_ready', {
  p_group_id: groupId,
  p_is_ready: ready,
})
export const closeRegistration = (groupId) => rpc('close_secret_santa_registration', { p_group_id: groupId })
export const editGroup = (groupId, input) => rpc('update_secret_santa_group', {
  p_group_id: groupId,
  p_name: input.name,
  p_description: input.description || null,
  p_max_members: Number(input.maxMembers),
  p_deadline: input.deadline || null,
})
export const removeGroupMember = (groupId, memberId) => rpc('remove_secret_santa_member', {
  p_group_id: groupId,
  p_member_id: memberId,
})
export const deleteGroup = (groupId) => rpc('delete_secret_santa_group', { p_group_id: groupId })
export const transferGroupHost = (groupId, newHostId) => rpc('transfer_secret_santa_group_host', {
  p_group_id: groupId,
  p_new_host_id: newHostId,
})
export async function deleteMyAccount({ password, confirmation }) {
  const { data, error } = await client().functions.invoke('delete-account', {
    body: { password, confirmation },
  })
  if (error) {
    const context = error.context
    let details = null
    try { details = context && typeof context.json === 'function' ? await context.json() : null } catch {}
    const message = details?.error || error.message || 'Your account could not be deleted.'
    const failure = new Error(message)
    if (details?.blockedGroups) failure.blockedGroups = details.blockedGroups
    throw failure
  }
  return data
}
export const startDraw = (groupId) => rpc('start_secret_santa_draw', { target_group: groupId })
export const openEnvelope = (groupId, packetId) => rpc('open_secret_santa_packet', {
  target_group: groupId,
  target_packet: packetId,
})
export const getMyAssignment = (groupId) => rpc('get_my_secret_santa_assignment', { p_group_id: groupId })
export const sendLetter = (groupId, content) => rpc('send_anonymous_letter', {
  p_group_id: groupId,
  p_content: content,
})
export const markLetterRead = (messageId) => rpc('mark_secret_santa_letter_read', { p_message_id: messageId })
export const updateProfile = (input) => rpc('update_my_santa_profile', {
  p_display_name: input.displayName,
  p_address_line1: input.addressLine1,
  p_address_line2: input.addressLine2 || null,
  p_city: input.city,
  p_state: input.state,
  p_postal_code: input.postalCode,
  p_delivery_instructions: input.deliveryInstructions || null,
})

export async function getMyProfile(userId) {
  const { data, error } = await client().from('profiles').select('id,display_name,created_at,updated_at').eq('id', userId).single()
  if (error) throw error
  return data
}

export async function getMyAddress(userId) {
  const { data, error } = await client().from('private_addresses')
    .select('user_id,address_line1,address_line2,city,state,postal_code,delivery_instructions')
    .eq('user_id', userId).maybeSingle()
  if (error) throw error
  return data
}

export async function getMyGroups(userId) {
  const { data: memberships, error: membershipError } = await client().from('group_members')
    .select('group_id,role,is_ready').eq('user_id', userId)
  if (membershipError) throw membershipError
  if (!memberships?.length) return []
  const ids = memberships.map((membership) => membership.group_id)
  const { data: groups, error: groupsError } = await client().from('exchange_groups')
    .select('id,name,description,host_id,invite_code,status,registration_open,max_members,deadline,created_at,draw_started_at,completed_at')
    .in('id', ids)
  if (groupsError) throw groupsError
  return Promise.all((groups || []).map(async (group) => {
    const { count, error } = await client().from('group_members').select('user_id', { count: 'exact', head: true }).eq('group_id', group.id)
    if (error) throw error
    return { ...group, memberCount: count || 0, myRole: memberships.find((m) => m.group_id === group.id)?.role }
  }))
}

export async function getGroupDetails(groupId) {
  const db = client()
  const [groupResult, membersResult, packetsResult] = await Promise.all([
    db.from('exchange_groups').select('*').eq('id', groupId).single(),
    db.from('group_members').select('group_id,user_id,role,is_ready,joined_at,profiles(display_name)').eq('group_id', groupId).order('joined_at'),
    db.from('packets').select('id,envelope_no,status,opened_at').eq('group_id', groupId).order('envelope_no'),
  ])
  for (const result of [groupResult, membersResult, packetsResult]) if (result.error) throw result.error
  return { group: groupResult.data, members: membersResult.data || [], packets: packetsResult.data || [] }
}

export async function getLetters(userId, groupId = null) {
  let query = client().from('messages')
    .select('id,group_id,recipient_id,content,created_at,is_read,read_at')
    .eq('recipient_id', userId)
    .order('created_at', { ascending: false })
  if (groupId) query = query.eq('group_id', groupId)
  const { data, error } = await query
  if (error) throw error
  return data || []
}

let realtimeChannelSequence = 0
function uniqueRealtimeChannelName(prefix, id) {
  const instance = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${++realtimeChannelSequence}`
  return `${prefix}-${id}-${instance}`
}

export function subscribeToMailbox(userId, onChange) {
  if (!userId || typeof onChange !== 'function') return () => {}
  const db = client()
  // Multiple mounted consumers (Mailbox and BottomNav) and StrictMode effect
  // replay must not reuse a topic that already has a subscribed channel.
  const channel = db.channel(uniqueRealtimeChannelName('mailbox', userId))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `recipient_id=eq.${userId}` }, onChange)
    .subscribe()
  return () => { void db.removeChannel(channel) }
}

export function subscribeToGroup(groupId, onChange) {
  if (!groupId || typeof onChange !== 'function') return () => {}
  const db = client()
  const channel = db.channel(uniqueRealtimeChannelName('group', groupId))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter: `group_id=eq.${groupId}` }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'exchange_groups', filter: `id=eq.${groupId}` }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'packets', filter: `group_id=eq.${groupId}` }, onChange)
    .subscribe()
  return () => { void db.removeChannel(channel) }
}

export async function notifyNewLetter(messageId) {
  const { data, error } = await client().functions.invoke('push-notifications', { body: { action: 'deliver', messageId } })
  if (error) throw error
  return data
}

export async function getPushReadiness(subscription = null, timeout = 8000) {
  const { data, error } = await client().functions.invoke('push-notifications', {
    body: { action: 'status', subscription: subscription?.toJSON?.() || subscription },
    timeout,
  })
  if (error) throw error
  return data
}

export async function updatePushSubscription(subscription, action = 'subscribe') {
  const { data, error } = await client().functions.invoke('push-notifications', {
    body: { action, subscription: subscription?.toJSON?.() || subscription },
    timeout: 10000,
  })
  if (error) throw error
  return data
}

export function errorMessage(error, fallback = 'That little bit of Christmas magic did not work. Please try again.') {
  const message = String(error?.message || '')
  const lower = message.toLowerCase()
  if (lower.includes('verified') || lower.includes('email verification')) return 'Please verify your email before continuing.'
  if (lower.includes('invite') && (lower.includes('invalid') || lower.includes('not found'))) return 'That invitation code could not be found.'
  if (lower.includes('already a member') || lower.includes('already joined')) return 'You are already part of this group.'
  if (lower.includes('full') || lower.includes('capacity')) return 'This group has reached its guest limit.'
  if (lower.includes('ready')) return 'Everyone needs to be ready before the draw begins.'
  if (lower.includes('already opened') || lower.includes('already been opened')) return 'That envelope has already been opened.'
  if (lower.includes('permission') || error?.code === '42501') return 'You do not have permission to do that.'
  if (lower.includes('password')) return 'Check your email and password, then try again.'
  if (lower.includes('duplicate key')) return 'That invitation code is already in use. Please try again.'
  return message && message.length < 180 ? message : fallback
}
