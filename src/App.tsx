import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import {
  CalendarHeart, Check, Copy, Heart, Link2, Lock, LogOut, MessageCircleHeart,
  Plane, Plus, RefreshCw, Sparkles, Trash2, Users,
} from 'lucide-react'
import {
  COUPLE_STORAGE_KEY, COUNTDOWN_TYPE_LABEL, coolingRemainingMs, countdownInfo, dailyQuestion,
  formatRemaining, parseCoupleState, sortedCountdowns, todayKey, wishProgress,
  type CoolingNote, type Countdown, type CountdownType, type DailyAnswer, type Wish,
} from './lib/couple'
import {
  countdownImportCandidates, coolingStorageKey, deriveDailyAnswer, formatPairingCode,
  friendlyCloudError, mapCountdownRow, mapWishRow, normalizePairingCode, wishImportCandidates,
  type CoupleMemberRow, type CountdownRow, type DailyAnswerRow, type ProfileRow, type WishRow,
} from './lib/cloud'
import { isSupabaseConfigured, supabase, supabaseInitError } from './lib/supabase'

type Tab = 'countdown' | 'daily' | 'wishes' | 'cooling'
type AuthMode = 'login' | 'signup'
type SyncStatus = 'loading' | 'online' | 'offline'

const uid = () => crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)
const TYPE_ICON: Record<CountdownType, string> = { meet: '💕', anniversary: '🎂', trip: '✈️' }

function parseCoolingNotes(raw: string | null): CoolingNote[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is CoolingNote =>
      typeof item === 'object' && item !== null
      && typeof (item as CoolingNote).id === 'string'
      && typeof (item as CoolingNote).text === 'string'
      && typeof (item as CoolingNote).createdAt === 'number')
  } catch {
    return []
  }
}

export default function App() {
  const today = todayKey()
  const [tab, setTab] = useState<Tab>('countdown')
  const [now, setNow] = useState(Date.now())
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured)
  const [coupleId, setCoupleId] = useState<string | null>(null)
  const [members, setMembers] = useState<CoupleMemberRow[]>([])
  const [profiles, setProfiles] = useState<ProfileRow[]>([])
  const [membershipLoading, setMembershipLoading] = useState(false)
  const [dataLoading, setDataLoading] = useState(false)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [countdowns, setCountdowns] = useState<Countdown[]>([])
  const [wishes, setWishes] = useState<Wish[]>([])
  const [answer, setAnswer] = useState<DailyAnswer>({ me: '', partner: '' })
  const [coolingNotes, setCoolingNotes] = useState<CoolingNote[]>([])
  const [authMode, setAuthMode] = useState<AuthMode>('login')
  const [passwordRecovery, setPasswordRecovery] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [inviteExpiresAt, setInviteExpiresAt] = useState('')
  const [profileNameDraft, setProfileNameDraft] = useState('')
  const [title, setTitle] = useState('')
  const [type, setType] = useState<CountdownType>('meet')
  const [date, setDate] = useState(today)
  const [wish, setWish] = useState('')
  const [note, setNote] = useState('')
  const [draftMe, setDraftMe] = useState('')

  const user: User | null = session?.user ?? null
  const userId = user?.id ?? null
  const partner = members.find(member => member.user_id !== userId)
  const myProfile = profiles.find(profile => profile.id === userId)
  const partnerProfile = profiles.find(profile => profile.id === partner?.user_id)
  const progress = wishProgress(wishes)
  const next = useMemo(
    () => sortedCountdowns(countdowns, today).find(item => countdownInfo(item, today).days >= 0),
    [countdowns, today],
  )
  const legacyState = useMemo(() => parseCoupleState(localStorage.getItem(COUPLE_STORAGE_KEY)), [])
  const importKey = coupleId && userId ? `couple-space:local-imported:${coupleId}:${userId}` : ''
  const [localImported, setLocalImported] = useState(false)
  const hasLegacySharedData = legacyState.countdowns.length > 0
    || legacyState.wishes.length > 0
    || Object.values(legacyState.answers).some(item => item.me.trim())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!supabase) { setAuthLoading(false); return }
    let mounted = true
    const timeout = window.setTimeout(() => {
      if (!mounted) return
      setAuthLoading(false)
      setError('確認登入狀態逾時，請重新整理；如果還是不行，檢查 Supabase 設定。')
    }, 10000)
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!mounted) return
      window.clearTimeout(timeout)
      if (sessionError) setError(friendlyCloudError(sessionError.message))
      setSession(data.session)
      setAuthLoading(false)
    }).catch(sessionError => {
      if (!mounted) return
      window.clearTimeout(timeout)
      setError(friendlyCloudError(sessionError instanceof Error ? sessionError.message : String(sessionError)))
      setAuthLoading(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      setSession(nextSession)
      setAuthLoading(false)
      if (!nextSession) {
        setCoupleId(null); setMembers([]); setProfiles([]); setCountdowns([]); setWishes([])
        setAnswer({ me: '', partner: '' }); setInviteCode(''); setPasswordRecovery(false)
      }
    })
    return () => { mounted = false; window.clearTimeout(timeout); listener.subscription.unsubscribe() }
  }, [])

  // 冷靜室只存這台裝置，並依登入帳號分開；舊原型資料第一次登入時搬到目前帳號。
  useEffect(() => {
    if (!userId) { setCoolingNotes([]); return }
    const key = coolingStorageKey(userId)
    if (localStorage.getItem(key) !== null) {
      setCoolingNotes(parseCoolingNotes(localStorage.getItem(key)))
      return
    }
    const legacy = parseCoupleState(localStorage.getItem(COUPLE_STORAGE_KEY))
    setCoolingNotes(legacy.coolingNotes)
    localStorage.setItem(key, JSON.stringify(legacy.coolingNotes))
    if (legacy.coolingNotes.length > 0) {
      localStorage.setItem(COUPLE_STORAGE_KEY, JSON.stringify({ ...legacy, coolingNotes: [] }))
    }
  }, [userId])

  useEffect(() => {
    if (userId) localStorage.setItem(coolingStorageKey(userId), JSON.stringify(coolingNotes))
  }, [coolingNotes, userId])

  useEffect(() => {
    setLocalImported(importKey ? localStorage.getItem(importKey) === '1' : false)
  }, [importKey])

  const ensureProfile = useCallback(async (currentUser: User) => {
    if (!supabase) return
    const metadataName = typeof currentUser.user_metadata?.display_name === 'string'
      ? currentUser.user_metadata.display_name.trim() : ''
    const fallbackName = metadataName || currentUser.email?.split('@')[0] || '我'
    const { data: existing, error: readError } = await supabase
      .from('profiles').select('*').eq('id', currentUser.id).maybeSingle()
    if (readError) throw readError
    if (!existing) {
      const { error: insertError } = await supabase
        .from('profiles').insert({ id: currentUser.id, display_name: fallbackName.slice(0, 40) })
      if (insertError) throw insertError
    }
  }, [])

  const loadMembership = useCallback(async (currentUser: User) => {
    if (!supabase) return null
    setMembershipLoading(true)
    try {
      await ensureProfile(currentUser)
      const { data: mine, error: mineError } = await supabase
        .from('couple_members').select('*').eq('user_id', currentUser.id).maybeSingle()
      if (mineError) throw mineError
      if (!mine) {
        setCoupleId(null); setMembers([])
        const { data: ownProfile, error: profileError } = await supabase
          .from('profiles').select('*').eq('id', currentUser.id)
        if (profileError) throw profileError
        setProfiles((ownProfile ?? []) as ProfileRow[])
        return null
      }
      const memberRow = mine as CoupleMemberRow
      const { data: allMembers, error: membersError } = await supabase
        .from('couple_members').select('*').eq('couple_id', memberRow.couple_id).order('joined_at')
      if (membersError) throw membersError
      const memberRows = (allMembers ?? []) as CoupleMemberRow[]
      const { data: profileRows, error: profilesError } = await supabase
        .from('profiles').select('*').in('id', memberRows.map(member => member.user_id))
      if (profilesError) throw profilesError
      setCoupleId(memberRow.couple_id)
      setMembers(memberRows)
      setProfiles((profileRows ?? []) as ProfileRow[])
      return memberRow.couple_id
    } finally {
      setMembershipLoading(false)
    }
  }, [ensureProfile])

  const loadCloudData = useCallback(async (targetCoupleId: string, currentUserId: string) => {
    if (!supabase) return
    setDataLoading(true)
    try {
      const [countdownResult, wishResult, answerResult] = await Promise.all([
        supabase.from('countdowns').select('*').eq('couple_id', targetCoupleId).order('created_at'),
        supabase.from('wishes').select('*').eq('couple_id', targetCoupleId).order('created_at'),
        supabase.from('daily_answers').select('*').eq('couple_id', targetCoupleId).eq('answer_date', today),
      ])
      if (countdownResult.error) throw countdownResult.error
      if (wishResult.error) throw wishResult.error
      if (answerResult.error) throw answerResult.error
      setCountdowns(((countdownResult.data ?? []) as CountdownRow[]).map(mapCountdownRow))
      setWishes(((wishResult.data ?? []) as WishRow[]).map(mapWishRow))
      setAnswer(deriveDailyAnswer((answerResult.data ?? []) as DailyAnswerRow[], currentUserId))
    } finally {
      setDataLoading(false)
    }
  }, [today])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    setError('')
    loadMembership(user)
      .then(async loadedCoupleId => {
        if (!cancelled && loadedCoupleId) await loadCloudData(loadedCoupleId, user.id)
      })
      .catch(loadError => {
        if (!cancelled) setError(friendlyCloudError(loadError instanceof Error ? loadError.message : String(loadError)))
      })
    return () => { cancelled = true }
  }, [loadCloudData, loadMembership, user])

  useEffect(() => { setProfileNameDraft(myProfile?.display_name ?? '') }, [myProfile?.display_name])

  useEffect(() => {
    if (!supabase || !coupleId || !user) return
    let reloadTimer: number | undefined
    const scheduleReload = () => {
      window.clearTimeout(reloadTimer)
      reloadTimer = window.setTimeout(() => {
        loadMembership(user)
          .then(loadedCoupleId => loadedCoupleId ? loadCloudData(loadedCoupleId, user.id) : undefined)
          .catch(reloadError => setError(friendlyCloudError(
            reloadError instanceof Error ? reloadError.message : String(reloadError),
          )))
      }, 250)
    }
    const channel = supabase.channel(`couple-space:${coupleId}`)
    for (const table of ['couple_members', 'countdowns', 'wishes', 'daily_answers'] as const) {
      channel.on('postgres_changes',
        { event: '*', schema: 'public', table, filter: `couple_id=eq.${coupleId}` }, scheduleReload)
    }
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, scheduleReload)
    channel.subscribe(status => {
      if (status === 'SUBSCRIBED') setSyncStatus('online')
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setSyncStatus('offline')
    })
    const handleOnline = () => { setSyncStatus('loading'); scheduleReload() }
    const handleOffline = () => setSyncStatus('offline')
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.clearTimeout(reloadTimer)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      void supabase?.removeChannel(channel)
    }
  }, [coupleId, loadCloudData, loadMembership, user])

  const run = async (action: () => Promise<void>, success = '') => {
    setBusy(true); setError(''); setNotice('')
    try {
      await action()
      if (success) setNotice(success)
    } catch (actionError) {
      setError(friendlyCloudError(actionError instanceof Error ? actionError.message : String(actionError)))
    } finally {
      setBusy(false)
    }
  }

  const refreshAll = async () => {
    if (!user) return
    const loadedCoupleId = await loadMembership(user)
    if (loadedCoupleId) await loadCloudData(loadedCoupleId, user.id)
  }

  const handleAuth = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!supabase) return
    await run(async () => {
      if (authMode === 'signup') {
        const { data, error: signUpError } = await supabase!.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { display_name: displayName.trim() || email.trim().split('@')[0] },
            emailRedirectTo: window.location.origin,
          },
        })
        if (signUpError) throw signUpError
        if (!data.session) {
          setNotice('註冊成功，請到信箱點驗證連結，再回來登入。')
          setAuthMode('login')
        }
      } else {
        const { error: signInError } = await supabase!.auth.signInWithPassword({ email: email.trim(), password })
        if (signInError) throw signInError
      }
      setPassword('')
    })
  }

  const handleResetPassword = async () => {
    if (!supabase || !email.trim()) { setError('先輸入信箱，再按忘記密碼。'); return }
    await run(async () => {
      const { error: resetError } = await supabase!.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin,
      })
      if (resetError) throw resetError
    }, '重設密碼信已寄出，請到信箱查看。')
  }

  const handleUpdatePassword = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!supabase) return
    await run(async () => {
      const { error: updateError } = await supabase!.auth.updateUser({ password: newPassword })
      if (updateError) throw updateError
      setNewPassword('')
      setPasswordRecovery(false)
    }, '密碼已更新。')
  }

  const createInvite = async () => {
    if (!supabase || !user) return
    await run(async () => {
      const { data, error: rpcError } = await supabase!.rpc('create_couple_invite')
      if (rpcError) throw rpcError
      const row = Array.isArray(data) ? data[0] : data
      if (!row) throw new Error('配對碼產生失敗，請再試一次。')
      setInviteCode(row.result_invite_code)
      setInviteExpiresAt(row.result_invite_expires_at)
      setCoupleId(row.result_couple_id)
      await refreshAll()
    }, '配對碼產生好了，傳給對方輸入。')
  }

  const joinCouple = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!supabase || normalizePairingCode(joinCode).length !== 10) {
      setError('配對碼是 10 個英數字，請確認有沒有打錯。')
      return
    }
    await run(async () => {
      const { error: rpcError } = await supabase!.rpc('join_couple', {
        raw_invite_code: normalizePairingCode(joinCode),
      })
      if (rpcError) throw rpcError
      setJoinCode('')
      await refreshAll()
    }, '配對完成，現在開始即時同步。')
  }

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(formatPairingCode(inviteCode))
      setNotice('配對碼已複製。')
    } catch {
      setError('複製失敗，請手動選取配對碼。')
    }
  }

  const saveProfileName = async () => {
    if (!supabase || !user || !profileNameDraft.trim()) return
    await run(async () => {
      const { error: updateError } = await supabase!
        .from('profiles').update({ display_name: profileNameDraft.trim().slice(0, 40) }).eq('id', user.id)
      if (updateError) throw updateError
      await refreshAll()
    }, '顯示名稱已更新。')
  }

  const leaveCouple = async () => {
    if (!supabase || !window.confirm('確定要離開這個情侶空間嗎？你的每日回答會刪除，共同倒數與願望會保留給對方。')) return
    await run(async () => {
      const { error: rpcError } = await supabase!.rpc('leave_couple')
      if (rpcError) throw rpcError
      setInviteCode(''); setCountdowns([]); setWishes([]); setAnswer({ me: '', partner: '' })
      await refreshAll()
    }, '已離開情侶空間。')
  }

  const importLegacyData = async () => {
    if (!supabase || !coupleId || !user) return
    await run(async () => {
      const countdownCandidates = countdownImportCandidates(legacyState.countdowns, countdowns)
      if (countdownCandidates.length > 0) {
        const { error: insertError } = await supabase!.from('countdowns').insert(
          countdownCandidates.map(item => ({
            couple_id: coupleId, title: item.title, type: item.type,
            event_date: item.date, created_by: user.id,
          })),
        )
        if (insertError) throw insertError
      }
      const wishCandidates = wishImportCandidates(legacyState.wishes, wishes)
      if (wishCandidates.length > 0) {
        const { error: insertError } = await supabase!.from('wishes').insert(
          wishCandidates.map(item => ({
            couple_id: coupleId, text: item.text, done: item.done, created_by: user.id,
            completed_by: item.done ? user.id : null,
            completed_at: item.done ? new Date().toISOString() : null,
          })),
        )
        if (insertError) throw insertError
      }
      const { data: ownAnswers, error: answersError } = await supabase!
        .from('daily_answers').select('answer_date').eq('couple_id', coupleId).eq('user_id', user.id)
      if (answersError) throw answersError
      const existingDates = new Set((ownAnswers ?? []).map(row => row.answer_date as string))
      const answerCandidates = Object.entries(legacyState.answers)
        .filter(([answerDate, item]) => item.me.trim() && !existingDates.has(answerDate))
        .map(([answerDate, item]) => ({
          couple_id: coupleId, user_id: user.id, answer_date: answerDate, answer: item.me.trim(),
        }))
      if (answerCandidates.length > 0) {
        const { error: insertError } = await supabase!.from('daily_answers').insert(answerCandidates)
        if (insertError) throw insertError
      }
      localStorage.setItem(importKey, '1')
      setLocalImported(true)
      await loadCloudData(coupleId, user.id)
    }, '這台裝置原有資料已匯入雲端。')
  }

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'countdown', label: '一起倒數', icon: <CalendarHeart size={18} /> },
    { id: 'daily', label: '每日一問', icon: <MessageCircleHeart size={18} /> },
    { id: 'wishes', label: '願望清單', icon: <Sparkles size={18} /> },
    { id: 'cooling', label: '冷靜室', icon: <Lock size={18} /> },
  ]

  const header = (
    <header className="hero">
      <div className="hero-icon"><Heart fill="currentColor" /></div>
      <p className="eyebrow">只屬於兩個人的小地方</p>
      <h1>情侶空間</h1>
      <p className="sub">{coupleId && next
        ? `下一個期待：${next.title} · ${countdownInfo(next, today).label}`
        : '把下一次見面，變成每天都看得到的期待。'}</p>
    </header>
  )

  const alerts = <>
    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
  </>

  if (!isSupabaseConfigured || !supabase) {
    return <div className="page">{header}
      <main className="card setup-card">
        <h2><Link2 size={20} /> 還差 Supabase 設定</h2>
        {supabaseInitError && <p className="alert error" role="alert">{supabaseInitError}</p>}
        <p>同步功能需要先建立 Supabase 專案、執行 migration，並設定兩個環境變數：</p>
        <pre>{'VITE_SUPABASE_URL=\nVITE_SUPABASE_ANON_KEY='}</pre>
        <p className="hint">完整步驟在 README 的「Supabase 同步設定」。設定完成後重新部署即可登入配對。</p>
      </main>
    </div>
  }

  if (authLoading) {
    return <div className="page">{header}<main className="card"><p className="empty">正在確認登入狀態…</p></main></div>
  }

  if (!user) {
    return <div className="page">{header}
      <main className="card auth-card">
        <h2><Users size={20} /> {authMode === 'login' ? '登入情侶空間' : '建立你的帳號'}</h2>
        <p className="hint">兩個人各註冊一個帳號，再用配對碼連到同一個空間。</p>
        {alerts}
        <form className="stack" onSubmit={handleAuth}>
          {authMode === 'signup' && <label>你的名字
            <input value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder="對方會看到這個名字" maxLength={40} />
          </label>}
          <label>信箱
            <input type="email" required value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" />
          </label>
          <label>密碼
            <input type="password" required minLength={6} value={password} onChange={event => setPassword(event.target.value)} autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'} />
          </label>
          <button className="primary wide" disabled={busy}>{busy ? '處理中…' : authMode === 'login' ? '登入' : '註冊'}</button>
        </form>
        <div className="auth-links">
          <button className="text-button" onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}>
            {authMode === 'login' ? '還沒有帳號？註冊' : '已經有帳號？登入'}
          </button>
          {authMode === 'login' && <button className="text-button" onClick={handleResetPassword} disabled={busy}>忘記密碼</button>}
        </div>
      </main>
      <footer><Plane size={14} /> 冷靜室只存在自己的裝置，不會上傳雲端。</footer>
    </div>
  }

  if (passwordRecovery) {
    return <div className="page">{header}
      <main className="card auth-card">
        <h2><Lock size={20} /> 設定新密碼</h2>
        {alerts}
        <form className="stack" onSubmit={handleUpdatePassword}>
          <label>新密碼
            <input type="password" required minLength={6} value={newPassword} onChange={event => setNewPassword(event.target.value)} autoComplete="new-password" />
          </label>
          <button className="primary wide" disabled={busy}>{busy ? '處理中…' : '更新密碼'}</button>
        </form>
      </main>
    </div>
  }

  if (membershipLoading && !coupleId) {
    return <div className="page">{header}<main className="card"><p className="empty">正在載入你們的空間…</p></main></div>
  }

  if (!coupleId) {
    return <div className="page">{header}
      <main className="card pairing-card">
        <div className="account-line">
          <span>{myProfile?.display_name ?? user.email}</span>
          <button className="ghost" onClick={() => supabase?.auth.signOut()}><LogOut size={16} /> 登出</button>
        </div>
        <h2><Link2 size={20} /> 連到同一個情侶空間</h2>
        {alerts}
        <section className="pair-option">
          <h3>我來建立</h3>
          <p className="hint">產生一組 7 天有效的配對碼，傳給對方。</p>
          {inviteCode ? <>
            <div className="invite-code">{formatPairingCode(inviteCode)}</div>
            <button className="primary" onClick={copyInvite}><Copy size={16} /> 複製配對碼</button>
          </> : <button className="primary" onClick={createInvite} disabled={busy}>建立空間並產生配對碼</button>}
        </section>
        <div className="divider"><span>或</span></div>
        <section className="pair-option">
          <h3>對方已經給我配對碼</h3>
          <form className="row wrap" onSubmit={joinCouple}>
            <input value={joinCode}
              onChange={event => setJoinCode(formatPairingCode(event.target.value).slice(0, 11))}
              placeholder="例如 AB3DE-FGHIJ" autoCapitalize="characters" autoComplete="off" />
            <button className="primary" disabled={busy || normalizePairingCode(joinCode).length !== 10}>加入空間</button>
          </form>
        </section>
      </main>
    </div>
  }

  return <div className="page">
    {header}
    <section className="sync-bar" aria-label="同步狀態">
      <div>
        <b>{partner ? `已和 ${partnerProfile?.display_name ?? '對方'} 配對` : '等待對方加入'}</b>
        <small>{syncStatus === 'online' ? '即時同步中' : syncStatus === 'offline' ? '連線中斷，恢復後會自動更新' : '正在連線…'}</small>
      </div>
      <button className="ghost" onClick={() => run(refreshAll)} disabled={busy} aria-label="重新整理"><RefreshCw size={16} /></button>
    </section>
    {alerts}

    {!partner && <section className="card compact-card">
      <h2><Link2 size={20} /> 把配對碼傳給對方</h2>
      {inviteCode ? <>
        <div className="invite-code">{formatPairingCode(inviteCode)}</div>
        <p className="hint">{inviteExpiresAt ? `有效到 ${new Date(inviteExpiresAt).toLocaleString('zh-TW')}。` : ''}對方註冊登入後輸入這組碼，就會連到這個空間。</p>
        <div className="row wrap">
          <button className="primary" onClick={copyInvite}><Copy size={16} /> 複製配對碼</button>
          <button className="secondary" onClick={createInvite} disabled={busy}>換一組新碼</button>
        </div>
      </> : <>
        <p className="hint">為了安全，配對碼只在產生當下顯示。還沒傳給對方的話，重新產生一組即可，舊碼會失效。</p>
        <button className="primary" onClick={createInvite} disabled={busy}>產生配對碼</button>
      </>}
    </section>}

    {hasLegacySharedData && !localImported && <section className="card compact-card">
      <h2><Sparkles size={20} /> 匯入這台裝置的舊資料</h2>
      <p className="hint">偵測到原型版留下的倒數、願望或每日回答。匯入時會略過雲端已有的相同項目；冷靜室不會匯入。</p>
      <button className="primary" onClick={importLegacyData} disabled={busy}>匯入雲端</button>
    </section>}

    <nav className="tabs" aria-label="功能">{tabs.map(item =>
      <button key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}>{item.icon}{item.label}</button>)}</nav>

    <main className="card">
      {dataLoading && tab !== 'cooling' && <p className="hint">正在同步最新資料…</p>}

      {tab === 'countdown' && <>
        <h2><Users size={20} /> 一起倒數</h2>
        <form className="row wrap" onSubmit={event => {
          event.preventDefault()
          if (!title.trim() || !date || !supabase) return
          void run(async () => {
            const { error: insertError } = await supabase!.from('countdowns').insert({
              couple_id: coupleId, title: title.trim(), type, event_date: date, created_by: user.id,
            })
            if (insertError) throw insertError
            setTitle('')
            await loadCloudData(coupleId, user.id)
          })
        }}>
          <input value={title} onChange={event => setTitle(event.target.value)} placeholder="例如：下次見面、日本之旅" maxLength={80} />
          <select value={type} onChange={event => setType(event.target.value as CountdownType)}>
            {(Object.keys(COUNTDOWN_TYPE_LABEL) as CountdownType[]).map(key =>
              <option key={key} value={key}>{TYPE_ICON[key]} {COUNTDOWN_TYPE_LABEL[key]}</option>)}
          </select>
          <input type="date" value={date} onChange={event => setDate(event.target.value)} />
          <button className="primary" disabled={busy}><Plus size={16} /> 新增</button>
        </form>
        {type === 'anniversary' && <p className="hint">紀念日請填在一起的日期，每年會自動推到下一次。</p>}
        <div className="list">{sortedCountdowns(countdowns, today).map(item => {
          const info = countdownInfo(item, today)
          return <div key={item.id} className={`item ${info.days < 0 ? 'past' : ''}`}>
            <span className="emoji">{TYPE_ICON[item.type]}</span>
            <div className="grow"><b>{item.title}</b><small>{item.date} · {COUNTDOWN_TYPE_LABEL[item.type]}</small></div>
            <strong className="days">{info.label}</strong>
            <button className="ghost" aria-label="刪除" disabled={busy} onClick={() => void run(async () => {
              const { error: deleteError } = await supabase!.from('countdowns').delete().eq('id', item.id)
              if (deleteError) throw deleteError
              await loadCloudData(coupleId, user.id)
            })}><Trash2 size={16} /></button>
          </div>
        })}
          {countdowns.length === 0 && !dataLoading && <p className="empty">還沒有倒數，先新增下一次見面吧。</p>}
        </div>
      </>}

      {tab === 'daily' && <>
        <h2><MessageCircleHeart size={20} /> 每日一問</h2>
        <p className="question">{dailyQuestion(today)}</p>
        {!answer.me ? <>
          <textarea value={draftMe} onChange={event => setDraftMe(event.target.value)} placeholder="先寫下你的回答，送出後才能看對方的" rows={4} maxLength={2000} />
          <button className="primary" disabled={busy || !draftMe.trim()} onClick={() => void run(async () => {
            const { error: insertError } = await supabase!.from('daily_answers').insert({
              couple_id: coupleId, user_id: user.id, answer_date: today, answer: draftMe.trim(),
            })
            if (insertError) throw insertError
            setDraftMe('')
            await loadCloudData(coupleId, user.id)
          })}>送出我的回答</button>
          <p className="hint">送出後不能修改；對方也回答了的話，送出後就會看到。</p>
        </> : <>
          <div className="answer"><small>{myProfile?.display_name ?? '我'}的回答</small><p>{answer.me}</p></div>
          {answer.partner
            ? <div className="answer partner"><small>{partnerProfile?.display_name ?? '對方'}的回答</small><p>{answer.partner}</p></div>
            : <p className="empty">{partner ? '對方還沒回答，回答後會即時出現在這裡。' : '對方加入空間後，回答會即時出現在這裡。'}</p>}
        </>}
      </>}

      {tab === 'wishes' && <>
        <h2><Sparkles size={20} /> 願望清單</h2>
        <div className="progress"><div style={{ width: progress.total ? `${progress.done / progress.total * 100}%` : '0%' }} /></div>
        <p className="hint">完成 {progress.done} / {progress.total}</p>
        <form className="row" onSubmit={event => {
          event.preventDefault()
          if (!wish.trim() || !supabase) return
          void run(async () => {
            const { error: insertError } = await supabase!.from('wishes').insert({
              couple_id: coupleId, text: wish.trim(), done: false, created_by: user.id,
            })
            if (insertError) throw insertError
            setWish('')
            await loadCloudData(coupleId, user.id)
          })
        }}>
          <input value={wish} onChange={event => setWish(event.target.value)} placeholder="想一起做的事、想吃的店" maxLength={160} />
          <button className="primary" disabled={busy}><Plus size={16} /> 新增</button>
        </form>
        <div className="list">{wishes.map(item => (
          <div key={item.id} className="item">
            <button className={`check ${item.done ? 'done' : ''}`} aria-label="完成" disabled={busy} onClick={() => void run(async () => {
              const nextDone = !item.done
              const { error: updateError } = await supabase!.from('wishes').update({
                done: nextDone,
                completed_by: nextDone ? user.id : null,
                completed_at: nextDone ? new Date().toISOString() : null,
              }).eq('id', item.id)
              if (updateError) throw updateError
              await loadCloudData(coupleId, user.id)
            })}>{item.done && <Check size={15} />}</button>
            <span className={`grow ${item.done ? 'strike' : ''}`}>{item.text}</span>
            <button className="ghost" aria-label="刪除" disabled={busy} onClick={() => void run(async () => {
              const { error: deleteError } = await supabase!.from('wishes').delete().eq('id', item.id)
              if (deleteError) throw deleteError
              await loadCloudData(coupleId, user.id)
            })}><Trash2 size={16} /></button>
          </div>))}
          {wishes.length === 0 && !dataLoading && <p className="empty">把想一起完成的事寫下來。</p>}
        </div>
      </>}

      {tab === 'cooling' && <>
        <h2><Lock size={20} /> 吵架冷靜室</h2>
        <p className="hint">生氣時先寫下來，鎖 24 小時。內容只存在這台裝置、依你的帳號分開，不會上傳雲端，也不會自動送出。</p>
        <textarea value={note} onChange={event => setNote(event.target.value)} placeholder="把現在想說的話寫在這裡…" rows={4} />
        <button className="primary" disabled={!note.trim()} onClick={() => {
          setCoolingNotes(notes => [{ id: uid(), text: note.trim(), createdAt: Date.now() }, ...notes])
          setNote('')
        }}>鎖起來 24 小時</button>
        <div className="list">{coolingNotes.map(item => {
          const remain = coolingRemainingMs(item, now)
          return <div key={item.id} className="item">
            <span className="emoji">{remain > 0 ? '🔒' : '🔓'}</span>
            <div className="grow">{remain > 0
              ? <><b>冷靜中</b><small>{formatRemaining(remain)}後解鎖</small></>
              : <p>{item.text}</p>}</div>
            <button className="ghost" onClick={() => setCoolingNotes(notes => notes.filter(existing => existing.id !== item.id))}>
              {remain > 0 ? <Trash2 size={16} /> : '已冷靜，刪除'}
            </button>
          </div>
        })}
          {coolingNotes.length === 0 && <p className="empty">目前沒有鎖著的話，希望一直用不到。</p>}
        </div>
      </>}
    </main>

    <section className="card compact-card account-card">
      <h2><Users size={20} /> 帳號</h2>
      <div className="row wrap">
        <input value={profileNameDraft} onChange={event => setProfileNameDraft(event.target.value)} maxLength={40} aria-label="顯示名稱" />
        <button className="secondary" onClick={saveProfileName} disabled={busy || !profileNameDraft.trim()}>更新名字</button>
        <button className="ghost" onClick={() => supabase?.auth.signOut()}><LogOut size={16} /> 登出</button>
      </div>
      <p className="hint">{user.email}</p>
      <button className="danger-link" onClick={leaveCouple} disabled={busy}>離開這個情侶空間</button>
    </section>

    <footer><Plane size={14} /> 倒數、每日一問、願望清單即時同步；冷靜室只留在自己的裝置。</footer>
  </div>
}
