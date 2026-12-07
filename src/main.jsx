import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BrowserRouter, Routes, Route, Link, useNavigate, useParams, Navigate,
  useLocation, useSearchParams,
} from 'react-router-dom'
import {
  Gift, Mail, Users, UserRound, ArrowRight, Copy, Check, LockKeyhole,
  TreePine, Heart, Send, ChevronRight, Plus, KeyRound, MapPin,
  ShieldCheck, Inbox, Sparkles, LogOut, CalendarDays, LoaderCircle, Bell,
  RefreshCw, X, Download, Trash2, ArrowRightLeft,
} from 'lucide-react'
import { supabase, isSupabaseConfigured, supabaseConfigError } from './supabase'
import { getPushUiState } from './utils/pushState'
import { withTimeout } from './utils/withTimeout'
import { getLandingDestinations } from './utils/landingDestinations'
import { getActiveAppServiceWorker } from './services/serviceWorkerService'
import {
  registerAccount, signIn, signOut, resendVerification, requestPasswordReset, updatePassword,
  reauthenticateWithPassword, beginAccountDeletionProviderReauth, clearLocalSession,
} from './services/authService'
import {
  createGroup, previewInvite, joinGroup, setGroupReady, startDraw, openEnvelope, editGroup, removeGroupMember,
  getMyAssignment, sendLetter, markLetterRead, updateProfile, getMyProfile, deleteGroup, transferGroupHost, deleteMyAccount,
  getMyAddress, getMyGroups, getGroupDetails, getLetters, subscribeToMailbox,
  subscribeToGroup, notifyNewLetter, getPushReadiness, updatePushSubscription, closeRegistration, errorMessage,
} from './services/santaService'
import './styles.css'
import santaHero from './assets/santa-hero.png'

const AuthContext = createContext(null)
const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    if (!supabase) { setLoading(false); return undefined }
    let mounted = true
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) { setSession(data.session); setLoading(false) }
    }).catch(() => { if (mounted) setLoading(false) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setLoading(false)
    })
    return () => { mounted = false; subscription.unsubscribe() }
  }, [])
  const value = useMemo(() => ({
    session,
    user: session?.user || null,
    verified: Boolean(session?.user?.email_confirmed_at || session?.user?.confirmed_at),
    loading,
  }), [session, loading])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
const useAuth = () => useContext(AuthContext)

function Footer({ dark = false }) {
  return <footer className={'signature ' + (dark ? 'on-dark' : '')} aria-label="Made with love by Jiya Wakde">
    Made with <Heart size={12} fill="currentColor" aria-hidden="true" /> by Jiya Wakde <span>✧</span>
  </footer>
}
function Brand() {
  return <Link className="brand" to="/"><span className="brand-mark"><Gift size={18} /></span> My Santa</Link>
}
function useLandingDestinations() {
  const { user, verified } = useAuth()
  return getLandingDestinations(user, verified)
}
function TopNav() {
  return <header className="topbar"><Brand /></header>
}
function Snow() {
  return <div className="snow" aria-hidden="true">{Array.from({ length: 15 }, (_, i) =>
    <i key={i} style={{ left: ((i * 37 + 8) % 100) + '%', animationDelay: ((i % 7) * -1.2) + 's', animationDuration: (7 + (i % 5)) + 's', opacity: .25 + (i % 4) * .12 }} />)}</div>
}
function Landing() {
  const destinations = useLandingDestinations()
  const location = useLocation()
  const [installPrompt, setInstallPrompt] = useState(null)
  const [isInstalled, setIsInstalled] = useState(false)
  const [isIOS, setIsIOS] = useState(false)
  useEffect(() => {
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
    const ios = /iphone|ipad|ipod/i.test(window.navigator.userAgent) && !standalone
    setIsInstalled(Boolean(standalone))
    setIsIOS(ios)
    const onBeforeInstallPrompt = (event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    const onAppInstalled = () => {
      setIsInstalled(true)
      setInstallPrompt(null)
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onAppInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onAppInstalled)
    }
  }, [])
  const installApp = async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    await installPrompt.userChoice
    setInstallPrompt(null)
  }
  return <div className="landing"><Snow /><TopNav /><main className="hero">
    <div className="hero-copy"><div className="eyebrow"><Sparkles size={14} /> THE MOST WONDERFUL LITTLE TRADITION</div>
      {location.state?.accountDeleted && <div className="landing-confirmation" role="status">Your account has been permanently deleted. We wish you a warm Christmas.</div>}
      <h1>A little mystery.<br /><em>A lot of magic.</em></h1>
      <p>Gather your favourite people, draw a name, and make someone's Christmas a little brighter.</p>
      <div className="hero-actions">
        <Link className="btn circle-action" to="/dashboard">My circle</Link>
        <Link className="btn btn-cream" to={destinations.create}>Create Secret Santa</Link>
        <Link className="btn btn-outline" to={destinations.join}>Join a group</Link>
      </div>
      {!isInstalled && <div className="install-app-area">
        {installPrompt
          ? <button className="install-app-button" type="button" onClick={installApp}><Download size={16} /> Install My Santa</button>
          : <p className="install-app-hint">{isIOS
            ? 'To install My Santa: in Safari, tap Share, then Add to Home Screen.'
            : 'To install My Santa, open your browser menu and choose Install app or Add to Home Screen.'}</p>}
      </div>}
      <div className="hero-note"><span>✦</span> Made for the people who make your Christmas</div>
    </div><div className="hero-art"><div className="art-halo" /><img src={santaHero} alt="Santa holding a Christmas present" />
      <span className="art-star">✦</span><div className="postmark">A little<br />Christmas<br />magic <span>✉</span></div>
    </div></main><div className="landing-bottom"><span>GATHER · DRAW · GIVE</span><span>EST. WITH LOVE <Heart size={12} /></span></div><Footer dark /></div>
}
function PageFrame({ children, title, subtitle, back = '/dashboard' }) {
  return <div className="paper-page"><header className="inner-nav">
    <Link to={back} aria-label="Back" className="back-link">←</Link><Brand />
    <Link to="/profile" className="avatar" aria-label="Your profile">{useAuth().user?.user_metadata?.display_name?.[0]?.toUpperCase() || 'S'}</Link>
  </header><main className="page-content">
    <div className="page-heading"><div className="eyebrow green-eyebrow"><Sparkles size={13} /> My Santa</div>
      <h1>{title}</h1>{subtitle && <p>{subtitle}</p>}
    </div>{children}
  </main><BottomNav /><Footer /></div>
}
function BottomNav() {
  const { user } = useAuth()
  const [unread, setUnread] = useState(0)
  useEffect(() => {
    if (!user?.id || !supabase) return undefined
    let active = true
    const refresh = async () => {
      try {
        const { count, error } = await supabase.from('messages').select('id', { count: 'exact', head: true }).eq('recipient_id', user.id).eq('is_read', false)
        if (error || !active) return
        setUnread(count || 0)
        if ('setAppBadge' in navigator) { if (count) navigator.setAppBadge(count).catch(() => {}); else navigator.clearAppBadge?.().catch(() => {}) }
      } catch {}
    }
    void refresh()
    const unsubscribe = subscribeToMailbox(user.id, refresh)
    return () => { active = false; unsubscribe() }
  }, [user?.id])
  return <nav className="bottom-nav" aria-label="Main navigation">
    <Link to="/dashboard"><Gift /><span>My groups</span></Link>
    <Link to="/mailbox"><span className="nav-icon-wrap"><Mail />{unread > 0 && <i className="unread-dot" />}</span><span>Mailbox{unread > 0 ? ' · ' + unread : ''}</span></Link>
    <Link to="/profile"><UserRound /><span>Profile</span></Link>
  </nav>
}
function Field({ label, icon: Icon, ...props }) {
  return <label className="field"><span>{label}</span><div className="input-wrap">{Icon && <Icon size={17} />}<input {...props} /></div></label>
}
function Notice({ children, error = false }) {
  return <div className={'notice' + (error ? ' error' : '')} role={error ? 'alert' : 'status'}>{children}</div>
}
function Loading({ children = 'A little Christmas magic…' }) {
  return <div className="loading"><LoaderCircle size={18} className="spin" /> {children}</div>
}
function ConfigNotice() {
  return <PageFrame title="A little setup first" subtitle="Santa’s post office needs its Supabase address.">
    <Notice error>{supabaseConfigError || 'Supabase is not configured. Add its URL and publishable key to .env.'}</Notice>
  </PageFrame>
}

function AuthPage({ mode }) {
  const register = mode === 'register'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [resetMode, setResetMode] = useState(false)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const nextParam = params.get('next')
  const next = nextParam === 'create' ? '/groups/new' : (nextParam || '/dashboard')
  const registerHref = '/register' + (nextParam ? '?next=' + encodeURIComponent(nextParam) : '')
  async function submit(event) {
    event.preventDefault()
    setError('')
    if (!isSupabaseConfigured) { setError(supabaseConfigError); return }
    setBusy(true)
    const data = new FormData(event.currentTarget)
    const email = String(data.get('email') || '')
    try {
      if (resetMode) {
        await requestPasswordReset(email)
        setSent(true)
      } else if (register) {
        const password = String(data.get('password') || '')
        if (password !== data.get('confirm')) throw new Error('Your passwords do not match.')
        await registerAccount({
          email, password, displayName: String(data.get('name') || ''),
          next,
          address: {
            addressLine1: String(data.get('address') || ''),
            addressLine2: String(data.get('addressLine2') || ''),
            city: String(data.get('city') || ''),
            state: String(data.get('state') || ''),
            postalCode: String(data.get('postalCode') || ''),
            deliveryInstructions: String(data.get('instructions') || ''),
          },
        })
        navigate('/verify', { state: { email, next } })
      } else {
        const result = await signIn(email, String(data.get('password') || ''))
        if (!result.user?.email_confirmed_at && !result.user?.confirmed_at) {
          navigate('/verify', { state: { email, next } })
        } else navigate(next)
      }
    } catch (err) { setError(errorMessage(err, 'We could not complete that request. Please try again.')) }
    finally { setBusy(false) }
  }
  return <PageFrame title={register ? 'Come on in' : resetMode ? 'A fresh password' : 'Welcome back'} back="/" subtitle={register ? 'A little Christmas magic starts with you.' : 'Your Christmas circle is waiting.'}>
    {!isSupabaseConfigured && <Notice error>{supabaseConfigError}</Notice>}
    <form className="form-card" onSubmit={submit}>
      {register && <><Field label="Your name" name="name" placeholder="e.g. Jiya Wakde" required maxLength={100} icon={UserRound} />
        <Field label="Email address" name="email" type="email" placeholder="you@example.com" required icon={Mail} />
        <div className="form-row"><Field label="Password" name="password" type="password" required minLength="8" icon={LockKeyhole} />
          <Field label="Confirm password" name="confirm" type="password" required minLength="8" icon={LockKeyhole} /></div>
        <div className="form-divider"><span>Where should the magic arrive?</span></div>
        <Field label="Full delivery address" name="address" placeholder="House number and street" required maxLength={200} icon={MapPin} />
        <Field label="Address line 2 (optional)" name="addressLine2" placeholder="Apartment, suite…" maxLength={200} />
        <div className="form-row three"><Field label="City" name="city" required maxLength={100} />
          <Field label="State" name="state" required maxLength={100} /><Field label="Postal code" name="postalCode" required maxLength={32} /></div>
        <Field label="Delivery notes (optional)" name="instructions" placeholder="Gate code, landmark…" maxLength={1000} />
        <p className="fine-print"><ShieldCheck size={14} /> Your address is stored privately and removed from signup metadata.</p>
      </>}
      {!register && <><Field label="Email address" name="email" type="email" placeholder="you@example.com" required icon={Mail} />
        {!resetMode && <Field label="Password" name="password" type="password" placeholder="Your password" required minLength="8" icon={LockKeyhole} />}
        {resetMode && <Notice>A password reset link will be sent to this email.</Notice>}
        {!resetMode && <button type="button" className="text-action" onClick={() => { setResetMode(true); setError(''); setSent(false) }}>Forgot password?</button>}
      </>}
      {error && <Notice error>{error}</Notice>}
      {sent && <Notice>Check your email for the password reset link.</Notice>}
      <button className="btn btn-green full" disabled={busy || !isSupabaseConfigured}>
        {busy ? 'One little moment…' : resetMode ? 'Send reset link' : register ? 'Create my account' : 'Log in'} <ArrowRight size={17} />
      </button>
      {resetMode && <button type="button" className="text-action" onClick={() => { setResetMode(false); setSent(false) }}>Back to log in</button>}
      {!resetMode && !register && <p className="fine-print"><ShieldCheck size={14} /> Your address stays private, always.</p>}
    </form>
    {!resetMode && <p className="switch-auth">{register ? 'Already in our circle?' : 'New to the circle?'} <Link to={register ? '/login' : registerHref}>{register ? 'Log in' : 'Create an account'}</Link></p>}
  </PageFrame>
}
function Verify() {
  const { user, verified } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const requestedNext = params.get('next') === 'create' ? '/groups/new' : params.get('next') === 'join' ? '/join' : '/dashboard'
  const [email, setEmail] = useState(location.state?.email || user?.email || '')
  const [next] = useState(location.state?.next || requestedNext)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (verified) navigate(next, { replace: true }) }, [verified, next, navigate])
  async function refresh() {
    if (!supabase) return
    setBusy(true); setError('')
    try {
      const { data, error: authError } = await supabase.auth.getUser()
      if (authError) throw authError
      if (data.user?.email_confirmed_at || data.user?.confirmed_at) {
        await supabase.auth.refreshSession()
        navigate(next, { replace: true })
      } else setMessage('Your email is not verified yet. Open the newest link, then try again.')
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  async function resend() {
    setBusy(true); setError(''); setMessage('')
    try { await resendVerification(email); setMessage('A fresh verification letter is on its way.') }
    catch (err) { setError(errorMessage(err, 'We could not send that email. Check the address and try again.')) }
    finally { setBusy(false) }
  }
  return <PageFrame title="Check your post" back="/" subtitle="Verify your email before entering your Christmas circle.">
    <div className="empty-card"><div className="large-icon"><Mail size={28} /></div>
      <p>Tap the verification link in your inbox, then come back here.</p>
      <Field label="Email address" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
      <button className="btn btn-green full" type="button" disabled={busy} onClick={resend}>{busy ? 'One little moment…' : 'Resend verification'} <ArrowRight size={16} /></button>
      <button className="text-action" type="button" disabled={busy} onClick={refresh}>I verified my email</button>
      {message && <Notice>{message}</Notice>}{error && <Notice error>{error}</Notice>}
    </div>
  </PageFrame>
}
function AuthCallback() {
  const { user, verified, loading } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const callbackNext = params.get('next')
  const next = callbackNext === 'create' ? '/groups/new'
    : callbackNext === 'delete-account' ? '/profile?accountDeleteReauth=1'
      : (callbackNext || '/dashboard')
  useEffect(() => {
    if (!loading) navigate(user && verified ? next : '/verify', { replace: true })
  }, [user, verified, loading, navigate, next])
  return <Loading>Finishing your Christmas post…</Loading>
}
function ResetPassword() {
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  async function submit(event) {
    event.preventDefault(); setError('')
    const form = new FormData(event.currentTarget)
    if (form.get('password') !== form.get('confirm')) { setError('Your passwords do not match.'); return }
    setBusy(true)
    try { await updatePassword(String(form.get('password'))); setDone(true); setTimeout(() => navigate('/dashboard'), 1200) }
    catch (err) { setError(errorMessage(err, 'That reset link may have expired. Request a fresh one.')) }
    finally { setBusy(false) }
  }
  return <PageFrame title="A fresh password" back="/" subtitle="Choose a password for your Christmas circle.">
    {done ? <Notice>Your password has been updated.</Notice> : <form className="form-card" onSubmit={submit}>
      <Field label="New password" name="password" type="password" required minLength="8" />
      <Field label="Confirm new password" name="confirm" type="password" required minLength="8" />
      {error && <Notice error>{error}</Notice>}<button className="btn btn-green full" disabled={busy}>Save password <ArrowRight size={16} /></button>
    </form>}
  </PageFrame>
}

function Protected({ children }) {
  const { user, verified, loading } = useAuth()
  const location = useLocation()
  if (!isSupabaseConfigured) return <ConfigNotice />
  if (loading) return <Loading />
  if (!user) return <Navigate to={'/login?next=' + encodeURIComponent(location.pathname + location.search)} replace />
  if (!verified) return <Navigate to="/verify" replace />
  return children
}
function Dashboard() {
  const { user } = useAuth()
  const location = useLocation()
  const [groups, setGroups] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const refresh = useCallback(async () => {
    if (!user) return
    try { setGroups(await getMyGroups(user.id)); setError('') }
    catch (err) { setError(errorMessage(err, 'Your groups could not be loaded.')) }
    finally { setLoading(false) }
  }, [user?.id])
  useEffect(() => { refresh() }, [refresh])
  return <PageFrame title="Your Christmas circle" subtitle="All the little traditions, gathered in one place.">
    {location.state?.deletedGroupName && <Notice>{location.state.deletedGroupName} was deleted. The other group members’ accounts and personal details remain safe.</Notice>}
    <div className="quick-actions">
      <Link to="/groups/new" className="quick-card red-card"><span className="quick-icon"><Plus /></span><b>Start a group</b><small>Gather your people</small><ChevronRight /></Link>
      <Link to="/join" className="quick-card green-card"><span className="quick-icon"><KeyRound /></span><b>Join a group</b><small>Have an invitation?</small><ChevronRight /></Link>
    </div>
    <div className="section-label"><h2>Your groups</h2><span>{groups.length} little circle{groups.length === 1 ? '' : 's'}</span></div>
    {error && <Notice error>{error}</Notice>}
    {loading ? <Loading /> : groups.length === 0 ? <div className="empty-card group-empty">
      <div className="large-icon"><TreePine size={30} /></div><h3>Your story starts here</h3>
      <p>There’s no group on your list just yet. Start one for your favourite people or join with an invite code.</p>
      <Link to="/groups/new" className="inline-link">Create your first group <ArrowRight size={15} /></Link>
    </div> : groups.map((group) => <Link className="group-tile" to={'/groups/' + group.id} key={group.id}>
      <span className="group-tile-icon"><Gift /></span><span><b>{group.name}</b>
        <small>{group.memberCount} of {group.max_members} friends · {group.status}</small></span><ChevronRight />
    </Link>)}
  </PageFrame>
}
function NewGroup() {
  const [error, setError] = useState('')
  const [created, setCreated] = useState(null)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true)
    const data = new FormData(event.currentTarget)
    try {
      const group = await createGroup({ name: data.get('name'), description: data.get('description'), maxMembers: data.get('maxMembers'), deadline: data.get('deadline') ? new Date(String(data.get('deadline')) + 'T23:59:00').toISOString() : null })
      setCreated(group)
    } catch (err) { setError(errorMessage(err, 'The group could not be created. Please retry.')) }
    finally { setBusy(false) }
  }
  return <PageFrame title="Gather your people" subtitle="A circle of friends, a little surprise, a lovely December.">
    {created ? <div className="form-card"><div className="notice"><Check size={16} /> Your circle is ready!</div>
      <h3>{created.groupId && <Link to={'/groups/' + created.groupId}>Open your group <ArrowRight size={15} /></Link>}</h3>
      <p>Share this private invitation code:</p><div className="invite-code"><span className="invite-code-text">{created.inviteCode}</span></div>
      <button className="btn btn-green full" onClick={() => navigator.clipboard?.writeText(window.location.origin + '/join?code=' + created.inviteCode)}>Copy invitation link <Copy size={16} /></button>
      <button className="text-action" onClick={() => navigate('/groups/' + created.groupId)}>Go to group</button>
    </div> : <form className="form-card" onSubmit={submit}>
      <Field name="name" label="Give your group a name" placeholder="The Holly Jolly Crew" required maxLength={100} />
      <label className="field"><span>A little note (optional)</span><textarea name="description" placeholder="Add a little something about your exchange…" rows="3" maxLength={1000} /></label>
      <div className="form-row"><Field name="maxMembers" label="Maximum guests" type="number" min="2" max="40" defaultValue="7" required />
        <Field name="deadline" label="Exchange day (optional)" type="date" /></div>
      <Notice><ShieldCheck size={16} /> Your group gets a private invitation code. Only invited people can join.</Notice>
      {error && <Notice error>{error}</Notice>}<button className="btn btn-green full" disabled={busy}>{busy ? 'Gathering your circle…' : 'Create our circle'} <ArrowRight size={16} /></button>
    </form>}
  </PageFrame>
}
function JoinGroup() {
  const [params] = useSearchParams()
  const [code, setCode] = useState(params.get('code')?.toUpperCase() || '')
  const [group, setGroup] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  useEffect(() => { if (code.length >= 6) findInvite(code) }, [])
  async function findInvite(value = code) {
    setError(''); setBusy(true)
    try { setGroup(await previewInvite(value)) }
    catch (err) { setGroup(null); setError(errorMessage(err, 'We could not find that invitation.')) }
    finally { setBusy(false) }
  }
  async function join() {
    setBusy(true); setError('')
    try { const result = await joinGroup(code); navigate('/groups/' + result.groupId) }
    catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }
  return <PageFrame title="Come join us" subtitle="Enter the little code your host sent you." back="/">
    <form className="form-card" onSubmit={(event) => { event.preventDefault(); findInvite() }}>
      <Field label="Invitation code" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="SANTA-…" required maxLength={32} />
      <Notice>You’ll see the group name before you join. Addresses are always private.</Notice>
      {error && <Notice error>{error}</Notice>}
      {group && <div className="group-tile"><span className="group-tile-icon"><Gift /></span><span><b>{group.name}</b>
        <small>{group.memberCount} of {group.maxMembers} friends · {group.status}</small></span></div>}
      {group ? <button type="button" className="btn btn-green full" onClick={join} disabled={busy || !group.registrationOpen}>Join this circle <ArrowRight size={16} /></button>
        : <button className="btn btn-green full" disabled={busy}>{busy ? 'Looking for your group…' : 'Find my group'} <ArrowRight size={16} /></button>}
    </form>
  </PageFrame>
}
function Group() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [details, setDetails] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const refresh = useCallback(async () => {
    try { setDetails(await getGroupDetails(id)); setError('') }
    catch (err) { setError(errorMessage(err, 'This group could not be loaded.')) }
  }, [id])
  useEffect(() => {
    refresh()
    return subscribeToGroup(id, refresh)
  }, [id, refresh])
  if (error && !details) return <PageFrame title="This circle is private"><Notice error>{error}</Notice></PageFrame>
  if (!details) return <Loading />
  const { group, members } = details
  const host = group.host_id === user?.id
  const allReady = members.length >= 2 && members.every((member) => member.is_ready)
  async function ready(value) {
    setBusy(true); setError(''); setNotice('')
    try { await setGroupReady(id, value); await refresh() }
    catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  async function beginDraw() {
    setBusy(true); setError('')
    try { await startDraw(id); window.location.assign('/drawing/' + id) }
    catch (err) { setError(errorMessage(err, 'The draw could not start. Check readiness and addresses.')) }
    finally { setBusy(false) }
  }
  async function closeRegistration() {
    setBusy(true); setError('')
    try {
      await closeRegistration(id)
      setNotice('Registration is closed. The group can draw when everyone is ready.')
      await refresh()
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  async function saveGroup(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    const form = new FormData(event.currentTarget)
    try {
      await editGroup(id, {
        name: form.get('name'), description: form.get('description'), maxMembers: form.get('maxMembers'),
        deadline: form.get('deadline') ? new Date(String(form.get('deadline')) + 'T23:59:00').toISOString() : null,
      })
      setNotice('Your group details are updated.')
      await refresh()
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  async function removeMember(memberId) {
    setBusy(true); setError('')
    try { await removeGroupMember(id, memberId); await refresh() }
    catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  async function deleteThisGroup() {
    if (busy) return
    setBusy(true); setError('')
    try {
      await deleteGroup(id)
      navigate('/dashboard', { replace: true, state: { deletedGroupName: group.name } })
    } catch (err) { setError(errorMessage(err, 'The group could not be deleted. Please retry.')) }
    finally { setBusy(false) }
  }
  async function transferHosting(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    const form = new FormData(event.currentTarget)
    try {
      await transferGroupHost(id, String(form.get('newHostId') || ''))
      setNotice('Group hosting has been transferred.')
      await refresh()
    } catch (err) { setError(errorMessage(err, 'Hosting could not be transferred.')) }
    finally { setBusy(false) }
  }
  const copyInvite = async () => {
    try { await navigator.clipboard.writeText(window.location.origin + '/join?code=' + group.invite_code); setNotice('Invitation link copied.') }
    catch { setError('Copy was unavailable. You can share the code: ' + group.invite_code) }
  }
  return <PageFrame title={group.name} subtitle={group.description || 'A little circle with a lot of Christmas spirit.'}>
    <div className="group-status"><span className="status-dot" /> {group.status === 'open' ? 'Getting ready' : group.status === 'drawing' ? 'The draw is open' : group.status}
      <b>{members.length} / {group.max_members}</b></div>
    <div className="section-label"><h2>Your people</h2><span>{members.filter((m) => m.is_ready).length} ready</span></div>
    <div className="member-list">{members.map((member) => <div className="member-row" key={member.user_id}>
      <span className="member-avatar">{(member.profiles?.display_name || 'S')[0].toUpperCase()}</span>
      <span><b>{member.profiles?.display_name || 'Christmas friend'}{member.user_id === user?.id ? ' · you' : ''}</b>
        <small>{member.role === 'host' ? 'Group host' : member.is_ready ? 'Ready for the draw' : 'Getting ready'}</small></span>
      <span className={'readiness-pill ' + (member.is_ready ? 'ready' : '')}>{member.is_ready ? 'Ready' : 'Not yet'}</span>
      {host && group.status === 'open' && member.user_id !== user?.id && <button className="text-action member-remove" disabled={busy} onClick={() => removeMember(member.user_id)} aria-label={'Remove ' + (member.profiles?.display_name || 'member')}>Remove</button>}
    </div>)}</div>
    <div className="form-card"><h3>Invitation</h3><div className="invite-code"><span className="invite-code-text">{group.invite_code}</span><button aria-label="Copy invite link" onClick={copyInvite}><Copy size={16} /></button></div>
      <button className="btn btn-outline-green full" onClick={copyInvite}>Copy invitation link <Copy size={16} /></button>
    </div>
    {host && group.status === 'open' && <details className="form-card group-edit"><summary>Edit group details</summary><form onSubmit={saveGroup}>
      <Field name="name" label="Group name" defaultValue={group.name} required maxLength={100} />
      <label className="field"><span>Description</span><textarea name="description" defaultValue={group.description || ''} rows="3" maxLength={1000} /></label>
      <div className="form-row"><Field name="maxMembers" label="Maximum guests" type="number" min={members.length} max="40" defaultValue={group.max_members} required />
        <Field name="deadline" label="Exchange day" type="date" defaultValue={group.deadline?.slice(0, 10) || ''} /></div>
      <button className="btn btn-outline-green full" disabled={busy}>Save details <Check size={16} /></button>
    </form></details>}
    {host && members.length > 1 && <details className="form-card group-edit"><summary>Transfer group hosting</summary>
      <form onSubmit={transferHosting}>
        <p className="fine-print">Choose a current member to become host. You’ll remain in the group as a member.</p>
        <label className="field"><span>New group host</span><div className="input-wrap"><select name="newHostId" defaultValue="" required>
          <option value="" disabled>Choose a member</option>
          {members.filter((member) => member.user_id !== user?.id).map((member) =>
            <option key={member.user_id} value={member.user_id}>{member.profiles?.display_name || 'Christmas friend'} · member {members.indexOf(member) + 1}</option>)}
        </select></div></label>
        <button className="btn btn-outline-green full" disabled={busy}>Transfer hosting <ArrowRightLeft size={16} /></button>
      </form>
    </details>}
    {group.status === 'open' && <div className="form-card">
      <h3>Ready when you are</h3><p className="fine-print">Everyone, including the host, joins the exchange.</p>
      <button className="btn btn-green full" disabled={busy || members.find((m) => m.user_id === user?.id)?.is_ready} onClick={() => ready(true)}>
        {members.find((m) => m.user_id === user?.id)?.is_ready ? 'You’re ready!' : 'I’m ready'} <Check size={17} />
      </button>
      {members.find((m) => m.user_id === user?.id)?.is_ready && <button className="text-action" disabled={busy} onClick={() => ready(false)}>Change my status</button>}
      {host && !allReady && group.registration_open && <button className="text-action" disabled={busy} onClick={closeRegistration}>Close registration</button>}
      {host && allReady && <><Notice>Everyone is ready! Let the Secret Santa magic begin.</Notice>
        <button className="btn btn-green full" disabled={busy} onClick={beginDraw}>{busy ? 'Preparing the mailroom…' : 'Start the Secret Santa Draw'} <Gift size={17} /></button></>}
    </div>}
    {group.status === 'drawing' && <Link to={'/drawing/' + id} className="btn btn-green full">Enter Santa’s mailroom <ArrowRight size={17} /></Link>}
    {group.status === 'complete' && <Link to={'/drawing/' + id} className="btn btn-green full">View my assignment <ArrowRight size={17} /></Link>}
    {host && <section className="danger-zone"><div><h3>Delete this group</h3><p>Permanently remove this circle and its exchange records.</p></div>
      <button type="button" className="btn btn-danger full" onClick={() => { setError(''); setDeleteOpen(true) }} disabled={busy}>
        <Trash2 size={16} /> Delete Group
      </button>
    </section>}
    {deleteOpen && <div className="dialog-backdrop" role="presentation"><section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-group-title" aria-describedby="delete-group-description">
      <div className="dialog-icon danger-icon"><Trash2 size={21} /></div><h2 id="delete-group-title">Delete {group.name}?</h2>
      <p id="delete-group-description">This is permanent. The group, members’ participation in this circle, assignments, envelopes, letters and private message records will all be deleted. Members’ accounts, profiles, addresses and other groups will remain.</p>
      {error && <Notice error>{error}</Notice>}
      <div className="dialog-actions"><button type="button" className="btn btn-outline-green" onClick={() => setDeleteOpen(false)} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn-danger" onClick={deleteThisGroup} disabled={busy}>{busy ? 'Deleting…' : 'Confirm Delete'}</button></div>
    </section></div>}
    {notice && <Notice>{notice}</Notice>}{error && !deleteOpen && <Notice error>{error}</Notice>}
  </PageFrame>
}

function AssignmentTicket({ assignment, groupId }) {
  const [copied, setCopied] = useState(false)
  const address = [assignment.addressLine1, assignment.addressLine2, assignment.city, assignment.state, assignment.postalCode].filter(Boolean).join(', ')
  async function copy() {
    try { await navigator.clipboard.writeText(address + (assignment.deliveryInstructions ? '\n' + assignment.deliveryInstructions : '')); setCopied(true) }
    catch { setCopied(false) }
  }
  return <div className="ticket"><div className="ticket-top"><span>✧ A CHRISTMAS SURPRISE ✧</span><span className="stamp">🎄</span></div>
    <div className="ticket-seal">✦</div><p className="ticket-kicker">The name you drew</p><h2>{assignment.recipientName}</h2>
    <p className="ticket-secret-santa">You’re their Secret Santa.</p>
    <div className="ticket-address"><MapPin size={17} /><span>{address}{assignment.deliveryInstructions && <><br /><small>Delivery note: {assignment.deliveryInstructions}</small></>}</span></div>
    <p className="ticket-foot">{assignment.groupName}{assignment.deadline ? ' · ' + new Date(assignment.deadline).toLocaleDateString() : ''}</p>
    <button className="btn btn-green full" onClick={copy}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Address copied' : 'Copy address'}</button>
    <Link className="btn btn-outline-green full" to={'/write?group=' + groupId}>Write an anonymous letter <Mail size={16} /></Link>
  </div>
}
function Drawing() {
  const { id } = useParams()
  const { user } = useAuth()
  const [details, setDetails] = useState(null)
  const [assignment, setAssignment] = useState(null)
  const [error, setError] = useState('')
  const [busyPacket, setBusyPacket] = useState('')
  const refresh = useCallback(async () => {
    try {
      const data = await getGroupDetails(id)
      setDetails(data)
      if (data.group.status === 'drawing' || data.group.status === 'complete') {
        try { setAssignment(await getMyAssignment(id)) } catch { setAssignment(null) }
      }
    } catch (err) { setError(errorMessage(err, 'The mailroom could not be opened.')) }
  }, [id])
  useEffect(() => { refresh(); return subscribeToGroup(id, refresh) }, [id, refresh])
  async function reveal(packet) {
    if (busyPacket) return
    setBusyPacket(packet.id); setError('')
    try { setAssignment(await openEnvelope(id, packet.id)); await refresh() }
    catch (err) { setError(errorMessage(err, 'That envelope could not be opened. Please try again.')) }
    finally { setBusyPacket('') }
  }
  if (!details) return <Loading />
  const envelopeCount = details.packets.length
  return <div className="mailroom"><div className="lights">✧ ── ✦ ── ✧ ── ✦ ── ✧</div>
    <header className="inner-nav"><Link to={'/groups/' + id} className="back-link">←</Link><Brand />
      <Link to="/profile" className="avatar">{user?.user_metadata?.display_name?.[0]?.toUpperCase() || 'S'}</Link></header>
    <main className="mailroom-main"><div className="eyebrow gold-eyebrow"><Sparkles size={14} /> {details.group.name}</div>
      <h1>Santa’s Secret<br /><em>Mailroom</em></h1>
      <p className="mailroom-intro">Choose your envelope and discover a little Christmas surprise.</p>
      <div className="envelope-count">Choose one of {envelopeCount} Christmas surprise{envelopeCount === 1 ? '' : 's'}</div>
      {!assignment && <div className="envelope-grid">{details.packets.map((packet) => {
        return <button key={packet.id} className="envelope"
          aria-label={'Open Christmas envelope ' + packet.envelope_no}
          aria-busy={busyPacket === packet.id}
          onClick={() => reveal(packet)}>
          <span className="env-flap" /><span className="seal">✦</span>
          <span className="env-number">{String(packet.envelope_no).padStart(2, '0')}</span>
        </button>
      })}</div>}
      {busyPacket && <Loading>Opening your envelope…</Loading>}
      {error && <Notice error>{error}</Notice>}
      {assignment && <AssignmentTicket assignment={assignment} groupId={id} />}
      {!assignment && details.group.status === 'drawing' && <p className="privacy-note"><LockKeyhole size={13} /> Every envelope is identical; the assignment is revealed only to you.</p>}
    </main><Footer dark /></div>
}

function Mailbox() {
  const { user } = useAuth()
  const [letters, setLetters] = useState([])
  const [displayName, setDisplayName] = useState('')
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const refresh = useCallback(async (isActive = () => true) => {
    if (!user?.id) return
    setLoading(true)
    try {
      const received = await getLetters(user.id)
      if (!isActive()) return
      setLetters(received)
      setSelected((current) => current && received.some((letter) => letter.id === current.id) ? current : null)
      setError('')
    }
    catch (err) { if (isActive()) setError(errorMessage(err, 'Santa’s mailbox could not be opened.')) }
    finally { if (isActive()) setLoading(false) }
  }, [user?.id])
  useEffect(() => {
    if (!user?.id) { setLetters([]); setLoading(false); return undefined }
    let active = true
    const isActive = () => active
    const load = () => { if (active) void refresh(isActive) }
    load()
    getMyProfile(user.id).then((profile) => { if (active) setDisplayName(profile.display_name) }).catch(() => {})
    const unsubscribe = subscribeToMailbox(user.id, load)
    return () => { active = false; unsubscribe() }
  }, [refresh, user?.id])
  async function openLetter(letter) {
    setSelected(letter)
    if (!letter.is_read) {
      try { await markLetterRead(letter.id); setLetters((list) => list.map((item) => item.id === letter.id ? { ...item, is_read: true } : item)) }
      catch (err) { setError(errorMessage(err, 'The letter could not be marked as read.')) }
    }
  }
  return <PageFrame title="Santa’s mailbox" subtitle="A few anonymous letters from your Secret Santa.">
    <Link to="/write" className="btn btn-outline-green full mailbox-compose">Write to your recipient <Send size={16} /></Link>
    {loading ? <div className="mailbox-loading" role="status"><LoaderCircle className="spin" size={19} /><span>Checking Santa’s mailbox…</span></div>
      : error ? <div className="empty-card mailbox-error"><div className="large-icon"><Inbox /></div><h3>We couldn’t fetch your letters</h3>
        <p>{error}</p><button className="btn btn-green" onClick={() => refresh()}>Try again <RefreshCw size={15} /></button></div>
      : letters.length === 0 ? <div className="empty-card mail-empty-state">
        <div className="mail-empty-art" aria-hidden="true"><span className="mail-sparkle sparkle-one">✦</span>
          <div className="mail-empty-envelope"><Mail size={36} /><span>✧</span></div><span className="mail-sparkle sparkle-two">✧</span></div>
        <h3>No mail just yet!</h3>
        <p>Your Secret Santa hasn't written to you yet. Keep the Christmas magic alive!</p>
      </div>
      : <div className="letter-inbox">{letters.map((letter) => <button key={letter.id} className={'letter-envelope' + (letter.is_read ? ' read' : '')} onClick={() => openLetter(letter)}>
        <span className="envelope-stamp">✦</span><span><b>{letter.is_read ? 'A Christmas letter' : 'A new Christmas letter'}</b>
          <small>{new Date(letter.created_at).toLocaleString()}</small></span>{!letter.is_read && <i className="unread-dot" />}
      </button>)}</div>}
    {selected && <div className="letter-opened"><button className="text-action close-letter" onClick={() => setSelected(null)} aria-label="Close letter"><X size={18} /></button>
      <div className="letter-heading">A LITTLE NOTE FOR YOU <span>✦</span></div>
      <p className="letter-greeting">Dear {displayName || user?.user_metadata?.display_name || 'friend'},</p>
      <div className="received-letter">{selected.content}</div>
      <p className="letter-signoff">From your Secret Santa</p>
      <small>{new Date(selected.created_at).toLocaleString()}</small>
      <div className="fine-print">Sent with a little Christmas mystery.</div>
    </div>}
  </PageFrame>
}
function WriteLetter() {
  const { user } = useAuth()
  const [groups, setGroups] = useState([])
  const [groupId, setGroupId] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const [searchParams] = useSearchParams()
  const requestedGroup = searchParams.get('group')
  useEffect(() => { getMyGroups(user.id).then(async (list) => {
    const eligible = []
    for (const group of list.filter((item) => ['drawing', 'complete'].includes(item.status))) {
      try { eligible.push({ ...group, assignment: await getMyAssignment(group.id) }) } catch {}
    }
    setGroups(eligible)
    const selectedGroup = eligible.find((g) => g.id === requestedGroup) || eligible[0]
    if (selectedGroup) { setGroupId(selectedGroup.id); setRecipientName(selectedGroup.assignment.recipientName) }
  }).catch((err) => setError(errorMessage(err))) }, [user?.id])
  async function submit(event) {
    event.preventDefault(); setError(''); setSuccess('')
    if (!groupId || !message.trim()) return
    setBusy(true)
    try {
      const messageId = await sendLetter(groupId, message.trim())
      setSuccess('Your anonymous Christmas letter is on its way.')
      setMessage('')
      try { await notifyNewLetter(messageId) } catch { setSuccess('Your letter is sent. Browser push is not configured yet; the recipient will still see it in their mailbox.') }
    } catch (err) { setError(errorMessage(err, 'Unable to send your letter. Please retry.')) }
    finally { setBusy(false) }
  }
  return <PageFrame title="Write to your recipient" subtitle="Send an anonymous Christmas letter to the person whose name you drew.">
    {groups.length > 1 && <label className="field"><span>Write to</span><div className="input-wrap"><select value={groupId} onChange={(event) => { const nextId = event.target.value; setGroupId(nextId); setRecipientName(groups.find((g) => g.id === nextId)?.assignment.recipientName || '') }}>{groups.map((g) => <option value={g.id} key={g.id}>{g.name}</option>)}</select></div></label>}
    {!groups.length ? <div className="empty-card"><div className="large-icon"><Mail /></div><p>You can write after you have opened your envelope.</p></div>
      : <form className="letter" onSubmit={submit}><div className="letter-heading">A LITTLE NOTE FOR YOU <span>✦</span></div>
        <p className="letter-greeting">Dear {recipientName || 'your recipient'},</p><textarea maxLength={500} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Write something kind, merry, or wonderfully mysterious…" />
        <p className="letter-signoff">From your Secret Santa</p>
        <div className="letter-bottom"><span>{message.length}/500</span><button className="stamp-button" disabled={!message.trim() || busy}><Send size={16} /> {busy ? 'Sending…' : 'Send letter'}</button></div>
      </form>}
    {error && <Notice error>{error}</Notice>}{success && <Notice>{success}</Notice>}
  </PageFrame>
}
function PushButton() {
  const [state, setState] = useState('')
  const [busy, setBusy] = useState(false)
  const [subscription, setSubscription] = useState(null)
  const [checking, setChecking] = useState(true)
  const [pushState, setPushState] = useState('checking')
  const [checkAttempt, setCheckAttempt] = useState(0)
  useEffect(() => {
    let active = true
    async function check() {
      setChecking(true)
      setPushState('checking')
      setState('')
      try {
        if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
          if (active) setPushState(getPushUiState({ supported: false }))
          return
        }
        if (!import.meta.env.VITE_VAPID_PUBLIC_KEY) {
          if (active) setPushState(getPushUiState({ supported: true, permission: Notification.permission, publicKeyConfigured: false }))
          return
        }
        const registration = await getActiveAppServiceWorker()
        if (!active) return
        const current = await withTimeout(
          registration.pushManager.getSubscription(),
          5000,
          'The browser push subscription check timed out. Retry the notification check.',
        )
        if (!active) return
        const readiness = await withTimeout(
          getPushReadiness(current),
          9000,
          'The notification service did not respond in time. Check your connection and retry.',
        )
        if (!active) return
        const savedSubscription = readiness?.subscribed ? current : null
        setSubscription(savedSubscription)
        setPushState(getPushUiState({
          supported: true,
          permission: Notification.permission,
          publicKeyConfigured: true,
          serviceReady: readiness?.ready === true,
          hasSavedSubscription: Boolean(savedSubscription),
        }))
      } catch (error) {
        if (active) {
          setState(pushErrorMessage(error, 'Notification setup could not be checked. Please retry.'))
          setPushState('check-failed')
        }
      }
      finally { if (active) setChecking(false) }
    }
    check()
    return () => { active = false }
  }, [checkAttempt])
  async function enable() {
    if (pushState !== 'available') return
    setBusy(true); setState('')
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw new Error('Notifications are unsupported in this browser.')
      const vapid = import.meta.env.VITE_VAPID_PUBLIC_KEY
      if (!vapid) throw new Error('Browser push is not configured yet.')
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') { setPushState(permission === 'denied' ? 'blocked' : 'available'); return }
      const registration = await getActiveAppServiceWorker()
      const subscription = await registration.pushManager.getSubscription()
        || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ToBytes(vapid) })
      await updatePushSubscription(subscription, 'subscribe')
      setSubscription(subscription)
      setPushState('enabled')
      setState('You’ll receive a gentle notice when a new letter arrives.')
    } catch (err) { setState(pushErrorMessage(err, 'Could not enable notifications. Please retry.')); setPushState('available') }
    finally { setBusy(false) }
  }
  async function disable() {
    if (!subscription) return
    setBusy(true); setState('')
    try {
      await updatePushSubscription(subscription, 'unsubscribe')
      setSubscription(null); setPushState(Notification.permission === 'denied' ? 'blocked' : 'available')
      await subscription.unsubscribe()
      setState('Browser notifications are off.')
    }
    catch (err) { setState(pushErrorMessage(err, 'Could not turn browser notifications off.')) }
    finally { setBusy(false) }
  }
  if (checking || pushState === 'checking') return <small className="push-status">Checking browser notification setup…</small>
  if (pushState === 'unsupported') return <small className="push-status">Notifications unsupported on this browser.</small>
  if (pushState === 'blocked') return <>
    <small className="push-status">Notifications blocked. Allow notifications for this site in your browser settings to enable them.</small>
    {subscription && <button type="button" className="btn btn-outline-green full" onClick={disable} disabled={busy}>Disable notifications</button>}
    {state && <small className="push-status">{state}</small>}
  </>
  if (pushState === 'setup-incomplete') return <small className="push-status">Browser notifications need setup. Check VITE_VAPID_PUBLIC_KEY and the Supabase VAPID secrets.</small>
  if (pushState === 'check-failed') return <>
    <small className="push-status">{state || 'Could not verify notification setup.'}</small>
    <button type="button" className="btn btn-outline-green full" onClick={() => setCheckAttempt((attempt) => attempt + 1)}>Retry notification check</button>
  </>
  return <><button type="button" className="btn btn-outline-green full" onClick={pushState === 'enabled' ? disable : enable} disabled={busy}>
    <Bell size={16} />{busy ? 'Preparing…' : pushState === 'enabled' ? 'Disable notifications' : 'Enable notifications'}
  </button>{pushState === 'enabled' && <small className="push-status">Notifications enabled.</small>}{state && <small className="push-status">{state}</small>}</>
}
function base64ToBytes(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}
function pushErrorMessage(error, fallback) {
  const message = String(error?.message || '')
  if (error?.name === 'AbortError' || /timed? ?out|timeout/i.test(message)) {
    return 'The notification check timed out. Check your connection and retry.'
  }
  if (/failed to send a request to the edge function/i.test(message)) {
    return 'Could not reach the notification service. Check your connection and retry.'
  }
  return message && message.length < 180 ? message : fallback
}
function Profile() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [profile, setProfile] = useState(null)
  const [address, setAddress] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [deletePassword, setDeletePassword] = useState('')
  const [deleteConfirmation, setDeleteConfirmation] = useState('')
  const [deleteBlockedGroups, setDeleteBlockedGroups] = useState([])
  const [identityReverified, setIdentityReverified] = useState(false)
  const provider = user?.app_metadata?.provider || 'email'
  const passwordProvider = provider === 'email'
  useEffect(() => {
    if (searchParams.get('accountDeleteReauth') !== '1') return
    setIdentityReverified(true)
    setDeleteError('')
    setDeleteOpen(true)
    const next = new URLSearchParams(searchParams)
    next.delete('accountDeleteReauth')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])
  useEffect(() => {
    Promise.all([getMyProfile(user.id), getMyAddress(user.id)])
      .then(([p, a]) => { setProfile(p); setAddress(a || {}) })
      .catch((err) => setError(errorMessage(err, 'Your profile could not be loaded.')))
  }, [user?.id])
  async function submit(event) {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true)
    const data = new FormData(event.currentTarget)
    try {
      await updateProfile({
        displayName: data.get('displayName'), addressLine1: data.get('addressLine1'),
        addressLine2: data.get('addressLine2'), city: data.get('city'), state: data.get('state'),
        postalCode: data.get('postalCode'), deliveryInstructions: data.get('deliveryInstructions'),
      })
      setNotice('Your little corner is up to date.')
    } catch (err) { setError(errorMessage(err, 'Your profile could not be saved.')) }
    finally { setBusy(false) }
  }
  async function logout() {
    try { await signOut() } catch (err) { setError(errorMessage(err)) }
  }
  async function startProviderReverification() {
    setDeleteBusy(true); setDeleteError('')
    try { await beginAccountDeletionProviderReauth(provider) }
    catch (err) { setDeleteError(errorMessage(err, 'Fresh sign-in could not be started. Please retry.')); setDeleteBusy(false) }
  }
  async function confirmAccountDeletion(event) {
    event.preventDefault()
    if (deleteBusy) return
    if (deleteConfirmation !== 'DELETE') { setDeleteError('Type DELETE to confirm permanent account deletion.'); return }
    setDeleteBusy(true); setDeleteError('')
    try {
      if (passwordProvider && !identityReverified) await reauthenticateWithPassword(user.email, deletePassword)
      await deleteMyAccount({ password: deletePassword, confirmation: deleteConfirmation })
      try { await clearLocalSession() } catch {}
      navigate('/', { replace: true, state: { accountDeleted: true } })
    } catch (err) {
      setDeleteBlockedGroups(err?.blockedGroups || [])
      setDeleteError(errorMessage(err, 'Your account could not be deleted.'))
      setDeleteBusy(false)
    }
  }
  return <PageFrame title="Your little corner" subtitle="A few details to make the magic find its way.">
    {!profile || !address ? <Loading /> : <form className="form-card" onSubmit={submit}>
      <div className="profile-head"><div className="profile-avatar">{profile.display_name?.[0]?.toUpperCase() || 'S'}</div><span><b>{profile.display_name}</b><small>{user.email}</small></span></div>
      <Field name="displayName" label="Your name" defaultValue={profile.display_name} required maxLength={100} />
      <div className="form-divider"><span>Your private delivery address</span></div>
      <Field name="addressLine1" label="Address" defaultValue={address.address_line1 || ''} required maxLength={200} icon={MapPin} />
      <Field name="addressLine2" label="Address line 2 (optional)" defaultValue={address.address_line2 || ''} maxLength={200} />
      <div className="form-row three"><Field name="city" label="City" defaultValue={address.city || ''} required />
        <Field name="state" label="State" defaultValue={address.state || ''} required /><Field name="postalCode" label="Postal code" defaultValue={address.postal_code || ''} required /></div>
      <Field name="deliveryInstructions" label="Delivery notes (optional)" defaultValue={address.delivery_instructions || ''} maxLength={1000} />
      <Notice><LockKeyhole size={15} /> Your address is private. Only the friend who draws your name can see it.</Notice>
      {error && <Notice error>{error}</Notice>}{notice && <Notice>{notice}</Notice>}
      <button className="btn btn-green full" disabled={busy}>{busy ? 'Saving…' : 'Save my details'}</button>
      <PushButton />
      <button type="button" className="btn btn-outline-green full" onClick={logout}><LogOut size={16} /> Log out</button>
    </form>}
    <section className="danger-zone account-danger-zone"><div><h3>Account</h3><p>Deleting your account permanently removes your profile, address and notification settings.</p></div>
      <button type="button" className="btn btn-danger full" onClick={() => { setDeleteError(''); setDeleteBlockedGroups([]); setDeleteConfirmation(''); setDeletePassword(''); setIdentityReverified(false); setDeleteOpen(true) }} disabled={!profile || deleteBusy}>
        <Trash2 size={16} /> Delete My Account
      </button>
    </section>
    {deleteOpen && <div className="dialog-backdrop" role="presentation"><section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-account-title" aria-describedby="delete-account-description">
      <div className="dialog-icon danger-icon"><Trash2 size={21} /></div><h2 id="delete-account-title">Delete your account?</h2>
      <p id="delete-account-description">This is permanent and irreversible. Your sign-in, profile, private address, notification subscriptions and open-group memberships will be removed. Drawn exchanges must remain intact, so accounts participating in a drawn group cannot be deleted until its host removes that group.</p>
      {identityReverified && <Notice>Your identity was verified. Confirm below to continue.</Notice>}
      {deleteError && <Notice error>{deleteError}</Notice>}
      {deleteBlockedGroups.length > 0 && <div className="blocked-groups" aria-label="Groups to resolve before account deletion">
        {deleteBlockedGroups.map((group) => <Link key={group.id} to={'/groups/' + group.id}>{group.name || 'Open group'} <ArrowRight size={14} /></Link>)}
      </div>}
      {!identityReverified && !passwordProvider && <div className="notice"><ShieldCheck size={15} /> You’ll sign in again with {provider} before deletion can proceed.</div>}
      <form className="delete-confirm-form" onSubmit={confirmAccountDeletion}>
        {!identityReverified && passwordProvider && <Field label="Confirm your password" type="password" autoComplete="current-password" value={deletePassword} onChange={(event) => { setDeletePassword(event.target.value); setDeleteError('') }} required />}
        <Field label="Type DELETE to confirm" value={deleteConfirmation} onChange={(event) => { setDeleteConfirmation(event.target.value); setDeleteError('') }} autoComplete="off" required />
        <div className="dialog-actions">
          <button type="button" className="btn btn-outline-green" onClick={() => setDeleteOpen(false)} disabled={deleteBusy}>Cancel</button>
          {!identityReverified && !passwordProvider
            ? <button type="button" className="btn btn-danger" onClick={startProviderReverification} disabled={deleteBusy}>{deleteBusy ? 'Opening sign-in…' : 'Verify identity'}</button>
            : <button type="submit" className="btn btn-danger" disabled={deleteBusy || deleteConfirmation !== 'DELETE' || (passwordProvider && !identityReverified && !deletePassword)}>{deleteBusy ? 'Deleting…' : 'Confirm Delete'}</button>}
        </div>
      </form>
    </section></div>}
  </PageFrame>
}
function NotFound() {
  return <PageFrame title="You’ve wandered off the path" subtitle="Santa’s post office can’t find that page." back="/">
    <Link className="btn btn-green" to="/">Head home <ArrowRight /></Link>
  </PageFrame>
}
function App() {
  const secure = (element) => <Protected>{element}</Protected>
  return <AuthProvider><Routes>
    <Route path="/" element={<Landing />} />
    <Route path="/register" element={<AuthPage mode="register" />} />
    <Route path="/login" element={<AuthPage mode="login" />} />
    <Route path="/verify" element={<Verify />} />
    <Route path="/auth/callback" element={<AuthCallback />} />
    <Route path="/reset-password" element={<ResetPassword />} />
    <Route path="/dashboard" element={secure(<Dashboard />)} />
    <Route path="/groups/new" element={secure(<NewGroup />)} />
    <Route path="/join" element={secure(<JoinGroup />)} />
    <Route path="/groups/:id" element={secure(<Group />)} />
    <Route path="/drawing/:id" element={secure(<Drawing />)} />
    <Route path="/assignment/:id" element={secure(<Drawing />)} />
    <Route path="/mailbox" element={secure(<Mailbox />)} />
    <Route path="/write" element={secure(<WriteLetter />)} />
    <Route path="/profile" element={secure(<Profile />)} />
    <Route path="*" element={<NotFound />} />
  </Routes></AuthProvider>
}
createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><App /></BrowserRouter></React.StrictMode>)

