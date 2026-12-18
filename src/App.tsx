import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import {
  CalendarHeart, Check, Copy, Download, Heart, Home, ImagePlus, Images, Link2,
  ListChecks, Lock, LogOut, MessageCircleHeart, Plane, Plus, RefreshCw, Send,
  Sparkles, Trash2, Users,
} from 'lucide-react'
import {
  COUPLE_STORAGE_KEY, COUNTDOWN_TYPE_LABEL, MOODS, WISH_CATEGORY_LABEL,
  coolingRemainingMs, countdownInfo, dailyQuestion, formatDateLabel, formatDateTimeLabel, formatMonthLabel, formatRemaining,
  groupMemoriesByMonth, moodMeta, parseCoupleState, relativeTimeLabel, sortedCountdowns,
  todayKey, wishCategoryProgress, wishProgress,
  type CoolingNote, type Countdown, type CountdownType, type DailyAnswer, type MemoryItem,
  type MoodKey, type Wish, type WishCategory,
} from './lib/couple'
import {
  countdownImportCandidates, coolingStorageKey, deriveDailyAnswer, formatPairingCode,
  friendlyCloudError, isMissingFeatureError, mapCountdownRow, mapMemoryRow, mapWishRow,
  missYouStats, normalizePairingCode, wishImportCandidates,
  type CoupleMemberRow, type CountdownRow, type DailyAnswerRow, type MemoryRow,
  type MissYouRow, type MoodStatusRow, type ProfileRow, type WishRow,
} from './lib/cloud'
import { isSupabaseConfigured, supabase, supabaseInitError } from './lib/supabase'

type Tab = 'home' | 'countdown' | 'daily' | 'wishes' | 'memories' | 'cooling'
type AuthMode = 'login' | 'signup'
type SyncStatus = 'loading' | 'online' | 'offline'

const uid = () => crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)

// 同步查詢加上逾時，避免網路卡住時「同步中」永遠不消失。
function withTimeout<T>(promise: PromiseLike<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    Promise.resolve(promise),
    new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error(message)), ms)),
  ])
}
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
  const [tab, setTab] = useState<Tab>('home')
  const [menuOpen, setMenuOpen] = useState(false)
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
  const [moods, setMoods] = useState<MoodStatusRow[]>([])
  const [missEvents, setMissEvents] = useState<MissYouRow[]>([])
  const [missTotal, setMissTotal] = useState(0)
  const [memories, setMemories] = useState<MemoryItem[]>([])
  const [featuresReady, setFeaturesReady] = useState<boolean | null>(null)
  const [heartBurst, setHeartBurst] = useState(0)
  const [installPrompt, setInstallPrompt] = useState<Event | null>(null)
  const [isStandalone, setIsStandalone] = useState(false)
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
  const [wishCategory, setWishCategory] = useState<WishCategory>('date')
  const [wishTargetDate, setWishTargetDate] = useState('')
  const [wishFilter, setWishFilter] = useState<'all' | 'open' | 'done' | WishCategory>('all')
  const [moodNote, setMoodNote] = useState('')
  const [memoryTitle, setMemoryTitle] = useState('')
  const [memoryNote, setMemoryNote] = useState('')
  const [memoryDate, setMemoryDate] = useState(today)
  const [memoryFile, setMemoryFile] = useState<File | null>(null)
  const [memoryPreview, setMemoryPreview] = useState('')
  const [note, setNote] = useState('')
  const [draftMe, setDraftMe] = useState('')

  const user: User | null = session?.user ?? null
  const userId = user?.id ?? null
  const partner = members.find(member => member.user_id !== userId)
  const myProfile = profiles.find(profile => profile.id === userId)
  const partnerProfile = profiles.find(profile => profile.id === partner?.user_id)
  const progress = wishProgress(wishes)
  const progressPercent = progress.total ? Math.round(progress.done / progress.total * 100) : 0
  const categoryProgress = wishCategoryProgress(wishes)
  const filteredWishes = wishes.filter(item => {
    if (wishFilter === 'all') return true
    if (wishFilter === 'open') return !item.done
    if (wishFilter === 'done') return item.done
    return (item.category ?? 'daily') === wishFilter
  })
  const myMood = moods.find(item => item.user_id === userId)
  const partnerMood = moods.find(item => item.user_id === partner?.user_id)
  const missStats = userId
    ? missYouStats(missEvents, userId, today)
    : { total: 0, mineToday: 0, partnerToday: 0, latestPartnerAt: null, latestMineAt: null }
  const latestMemory = memories[0]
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

  const selectTab = (nextTab: Tab) => {
    setTab(nextTab)
    setMenuOpen(false)
    // 等新頁面內容完成排版後直接回到頂部，避免 smooth scroll 被內容高度變化打斷。
    window.requestAnimationFrame(() => window.scrollTo({ top: 0, left: 0, behavior: 'auto' }))
  }

  useEffect(() => {
    window.requestAnimationFrame(() => window.scrollTo({ top: 0, left: 0, behavior: 'auto' }))
  }, [tab])

  // 成功橫幅自動消失，不要一直佔著畫面；需要照著做的信件提示保留。
  useEffect(() => {
    if (!notice || notice.includes('驗證連結') || notice.includes('重設密碼信')) return
    const timer = window.setTimeout(() => setNotice(''), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    setIsStandalone(standalone)
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    return () => window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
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
        setMoods([]); setMissEvents([]); setMissTotal(0); setMemories([]); setFeaturesReady(null)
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
      const [countdownResult, wishResult, answerResult, moodResult, missResult, missCountResult, memoryResult] = await withTimeout(Promise.all([
        supabase.from('countdowns').select('*').eq('couple_id', targetCoupleId).order('created_at'),
        supabase.from('wishes').select('*').eq('couple_id', targetCoupleId).order('created_at'),
        supabase.from('daily_answers').select('*').eq('couple_id', targetCoupleId).eq('answer_date', today),
        supabase.from('mood_statuses').select('*').eq('couple_id', targetCoupleId),
        supabase.from('miss_you_events').select('*').eq('couple_id', targetCoupleId)
          .order('created_at', { ascending: false }).limit(500),
        supabase.from('miss_you_events').select('id', { count: 'exact', head: true }).eq('couple_id', targetCoupleId),
        supabase.from('memories').select('*').eq('couple_id', targetCoupleId)
          .order('memory_date', { ascending: false }).order('created_at', { ascending: false }),
      ]), 15000, '同步逾時，請檢查網路後重新整理。')
      if (countdownResult.error) throw countdownResult.error
      if (wishResult.error) throw wishResult.error
      if (answerResult.error) throw answerResult.error
      setCountdowns(((countdownResult.data ?? []) as CountdownRow[]).map(mapCountdownRow))
      setWishes(((wishResult.data ?? []) as WishRow[]).map(mapWishRow))
      setAnswer(deriveDailyAnswer((answerResult.data ?? []) as DailyAnswerRow[], currentUserId))

      const optionalResults = [moodResult, missResult, missCountResult, memoryResult]
      const missingFeature = optionalResults.some(result =>
        result.error && isMissingFeatureError(result.error.message))
      if (missingFeature) {
        // migration 尚未執行時保留原本功能，不讓整個網站載入失敗。
        setFeaturesReady(false)
        setMoods([]); setMissEvents([]); setMissTotal(0); setMemories([])
        setSyncStatus('online')
        return
      }
      for (const result of optionalResults) if (result.error) throw result.error
      setFeaturesReady(true)
      setMoods((moodResult.data ?? []) as MoodStatusRow[])
      setMissEvents((missResult.data ?? []) as MissYouRow[])
      setMissTotal(missCountResult.count ?? (missResult.data ?? []).length)

      const memoryRows = (memoryResult.data ?? []) as MemoryRow[]
      let signedUrls = new Map<string, string>()
      if (memoryRows.length > 0) {
        const { data: signedData } = await withTimeout(supabase.storage
          .from('couple-memories')
          .createSignedUrls(memoryRows.map(row => row.storage_path), 24 * 60 * 60),
        15000, '同步逾時，請檢查網路後重新整理。')
        signedUrls = new Map((signedData ?? [])
          .filter(item => item.path && item.signedUrl)
          .map(item => [item.path as string, item.signedUrl as string]))
      }
      setMemories(memoryRows.map(row => mapMemoryRow(row, signedUrls.get(row.storage_path) ?? '')))
      // 資料成功載入就代表已連線，不只依賴 Realtime 訂閱回呼，避免狀態卡在「連線中」。
      setSyncStatus('online')
    } catch (loadError) {
      if (!navigator.onLine) setSyncStatus('offline')
      throw loadError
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
  useEffect(() => { setMoodNote(myMood?.note ?? '') }, [myMood?.note])
  useEffect(() => () => { if (memoryPreview) URL.revokeObjectURL(memoryPreview) }, [memoryPreview])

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
    // 訂閱回呼若遲遲沒來，主動重載一次確認連線，避免狀態一直卡在「連線中」。
    const subscribeTimer = window.setTimeout(scheduleReload, 8000)
    channel.subscribe(status => {
      if (status === 'SUBSCRIBED') { window.clearTimeout(subscribeTimer); setSyncStatus('online') }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setSyncStatus('offline')
    })
    const handleOnline = () => { setSyncStatus('loading'); scheduleReload() }
    const handleOffline = () => setSyncStatus('offline')
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.clearTimeout(reloadTimer)
      window.clearTimeout(subscribeTimer)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      void supabase?.removeChannel(channel)
    }
  }, [coupleId, loadCloudData, loadMembership, user])

  useEffect(() => {
    if (!supabase || !coupleId || !user || featuresReady !== true) return
    let reloadTimer: number | undefined
    const scheduleReload = () => {
      window.clearTimeout(reloadTimer)
      reloadTimer = window.setTimeout(() => {
        loadCloudData(coupleId, user.id).catch(reloadError => setError(friendlyCloudError(
          reloadError instanceof Error ? reloadError.message : String(reloadError),
        )))
      }, 250)
    }
    const channel = supabase.channel(`couple-space-features:${coupleId}`)
    for (const table of ['mood_statuses', 'miss_you_events', 'memories'] as const) {
      channel.on('postgres_changes',
        { event: '*', schema: 'public', table, filter: `couple_id=eq.${coupleId}` }, scheduleReload)
    }
    channel.subscribe()
    return () => {
      window.clearTimeout(reloadTimer)
      void supabase?.removeChannel(channel)
    }
  }, [coupleId, featuresReady, loadCloudData, user])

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
      setInviteCode(''); setCountdowns([]); setWishes([]); setMoods([]); setMissEvents([]); setMissTotal(0); setMemories([]); setAnswer({ me: '', partner: '' })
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

  const saveMood = async (mood: MoodKey) => {
    if (!supabase || !coupleId || !user) return
    await run(async () => {
      const { error: upsertError } = await supabase!.from('mood_statuses').upsert({
        couple_id: coupleId,
        user_id: user.id,
        mood,
        note: moodNote.trim().slice(0, 80),
      }, { onConflict: 'couple_id,user_id' })
      if (upsertError) throw upsertError
      await loadCloudData(coupleId, user.id)
    }, '心情已更新，對方打開就能看到。')
  }

  const sendMissYou = async () => {
    if (!supabase || !coupleId || !user) return
    setHeartBurst(value => value + 1)
    await run(async () => {
      const { error: insertError } = await supabase!.from('miss_you_events').insert({
        couple_id: coupleId,
        sender_id: user.id,
      })
      if (insertError) throw insertError
      await loadCloudData(coupleId, user.id)
    }, partner ? `已經把想念送給 ${partnerProfile?.display_name ?? '對方'} 了。` : '想念先存好了，對方加入後看得到。')
  }

  const chooseMemoryFile = (file: File | null) => {
    setError('')
    if (!file) {
      setMemoryFile(null); setMemoryPreview(''); return
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(file.type)) {
      setError('只支援 JPG、PNG、WebP 或 HEIC 圖片。'); return
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('照片太大了，請選 8MB 以下的圖片。'); return
    }
    setMemoryFile(file)
    setMemoryPreview(URL.createObjectURL(file))
    if (!memoryTitle.trim()) setMemoryTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 80))
  }

  const uploadMemory = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!supabase || !coupleId || !user || !memoryFile || !memoryTitle.trim() || !memoryDate) return
    await run(async () => {
      const extension = memoryFile.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
      const storagePath = `${coupleId}/${user.id}/${uid()}.${extension}`
      const { error: uploadError } = await supabase!.storage
        .from('couple-memories')
        .upload(storagePath, memoryFile, { contentType: memoryFile.type, upsert: false })
      if (uploadError) throw uploadError
      const { error: insertError } = await supabase!.from('memories').insert({
        couple_id: coupleId,
        title: memoryTitle.trim(),
        note: memoryNote.trim(),
        memory_date: memoryDate,
        storage_path: storagePath,
        created_by: user.id,
      })
      if (insertError) {
        await supabase!.storage.from('couple-memories').remove([storagePath])
        throw insertError
      }
      setMemoryTitle(''); setMemoryNote(''); setMemoryFile(null); setMemoryPreview('')
      await loadCloudData(coupleId, user.id)
    }, '回憶已放進你們的照片牆。')
  }

  const deleteMemory = async (memory: MemoryItem) => {
    if (!supabase || !coupleId || !user || !window.confirm(`確定刪除「${memory.title}」這張回憶照片嗎？`)) return
    await run(async () => {
      const { error: deleteError } = await supabase!.from('memories').delete().eq('id', memory.id)
      if (deleteError) throw deleteError
      await supabase!.storage.from('couple-memories').remove([memory.storagePath])
      await loadCloudData(coupleId, user.id)
    }, '回憶照片已刪除。')
  }

  const installApp = async () => {
    const prompt = installPrompt as (Event & {
      prompt?: () => Promise<void>
      userChoice?: Promise<{ outcome: string }>
    }) | null
    if (!prompt?.prompt) return
    await prompt.prompt()
    await prompt.userChoice
    setInstallPrompt(null)
  }

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: '首頁', icon: <Home size={19} /> },
    { id: 'countdown', label: '倒數', icon: <CalendarHeart size={19} /> },
    { id: 'daily', label: '每日一問', icon: <MessageCircleHeart size={19} /> },
    { id: 'wishes', label: '一起清單', icon: <ListChecks size={19} /> },
    { id: 'memories', label: '回憶', icon: <Images size={19} /> },
    { id: 'cooling', label: '冷靜室', icon: <Lock size={19} /> },
  ]

  const installCard = installPrompt && !isStandalone ? <section className="card compact-card install-card">
    <div>
      <h2><Download size={20} /> 加到主畫面</h2>
      <p className="hint">像 App 一樣從手機桌面打開情侶空間。</p>
    </div>
    <button className="primary" onClick={installApp}>安裝</button>
  </section> : null


  const avatarMenu = user ? <div className="avatar-menu">
    <button className="avatar-button" onClick={() => setMenuOpen(open => !open)}
      aria-haspopup="menu" aria-expanded={menuOpen} aria-label="帳號選單">
      {(myProfile?.display_name ?? user.email ?? '?').trim().charAt(0).toUpperCase()}
    </button>
    {menuOpen && <>
      <button className="avatar-backdrop" aria-label="關閉選單" onClick={() => setMenuOpen(false)} />
      <div className="avatar-dropdown" role="menu">
        <b>{myProfile?.display_name ?? '我'}</b>
        <small>{user.email}</small>
        <p className="avatar-status">{partner
          ? `已和 ${partnerProfile?.display_name ?? '對方'} 配對 · ${dataLoading ? '同步中…' : syncStatus === 'online' ? '已同步' : syncStatus === 'offline' ? '連線中斷' : '正在連線…'}`
          : coupleId ? '等待對方加入' : '尚未配對'}</p>
        <label className="avatar-name">顯示名稱
          <span className="row">
            <input value={profileNameDraft} onChange={event => setProfileNameDraft(event.target.value)} maxLength={40} aria-label="顯示名稱" />
            <button className="secondary" onClick={saveProfileName} disabled={busy || !profileNameDraft.trim()}>更新</button>
          </span>
        </label>
        {coupleId && <button className="avatar-item" onClick={() => { setMenuOpen(false); void run(refreshAll) }} disabled={busy}><RefreshCw size={15} /> 重新整理</button>}
        {coupleId && <button className="avatar-item danger" onClick={() => { setMenuOpen(false); leaveCouple() }} disabled={busy}>離開這個情侶空間</button>}
        <button className="avatar-item" onClick={() => supabase?.auth.signOut()}><LogOut size={15} /> 登出</button>
      </div>
    </>}
  </div> : null

  const header = (
    <header className="hero">{avatarMenu}
      <div className="hero-brand">
        <div className="hero-icon"><Heart fill="currentColor" /></div>
        <h1>情侶空間</h1>
      </div>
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
    return <div className="auth-page">
      <main className="auth-shell">
        <section className="auth-visual" aria-label="情侶空間">
          <div className="auth-brand"><Heart fill="currentColor" /></div>
          <p className="eyebrow">只屬於兩個人的小地方</p>
          <h1>情侶空間</h1>
          <p className="auth-tagline">把下一次見面，變成每天都看得到的期待。</p>
          <div className="auth-hearts" aria-hidden="true"><span>♥</span><span>♥</span><span>♥</span></div>
        </section>
        <section className="auth-panel">
          <h2>{authMode === 'login' ? '歡迎回來' : '建立你的帳號'}</h2>
          <p className="auth-hint">兩個人各註冊一個帳號，再用配對碼連到同一個空間。</p>
          {alerts}
          {installCard}
          <form className="stack auth-form" onSubmit={handleAuth}>
            {authMode === 'signup' && <label>你的名字
              <input value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder="對方會看到這個名字" maxLength={40} />
            </label>}
            <label>信箱
              <input type="email" required value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" />
            </label>
            <label>密碼
              <input type="password" required minLength={6} value={password} onChange={event => setPassword(event.target.value)} autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'} placeholder="至少 6 個字元" />
            </label>
            <button className="primary wide auth-submit" disabled={busy}>{busy ? '處理中…' : authMode === 'login' ? '登入' : '註冊'}</button>
          </form>
          <div className="auth-links">
            <button className="text-button" onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}>
              {authMode === 'login' ? '還沒有帳號？註冊' : '已經有帳號？登入'}
            </button>
            {authMode === 'login' && <button className="text-button" onClick={handleResetPassword} disabled={busy}>忘記密碼</button>}
          </div>
        </section>
      </main>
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
        <h2><Link2 size={20} /> 連到同一個情侶空間</h2>
        {alerts}
        {installCard}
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
          <form className="row wrap join-form" onSubmit={joinCouple}>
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
    {(!partner || syncStatus !== 'online') && <p className="sync-note" role="status">
      {!partner ? '等待對方加入' : syncStatus === 'offline' ? '連線中斷，恢復後會自動更新' : '正在連線…'}
      <button className="sync-note-refresh" onClick={() => run(refreshAll)} disabled={busy} aria-label="重新整理"><RefreshCw size={13} /></button>
    </p>}
    {alerts}

    {featuresReady === false && <section className="card compact-card feature-notice">
      <h2><Sparkles size={20} /> 新功能還差一步</h2>
      <p className="hint">心情狀態、想你按鈕與照片牆需要先在 Supabase SQL Editor 執行
        <code>20261218160000_couple_features.sql</code>。執行前，倒數、每日一問與一起清單仍可正常使用。</p>
    </section>}

    {installCard}

    {!partner && <section className="card compact-card">
      <h2><Link2 size={20} /> 把配對碼傳給對方</h2>
      {inviteCode ? <>
        <div className="invite-code">{formatPairingCode(inviteCode)}</div>
        <p className="hint">{inviteExpiresAt ? `有效到 ${formatDateTimeLabel(inviteExpiresAt)}。` : ''}對方註冊登入後輸入這組碼，就會連到這個空間。</p>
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
      <button key={item.id} className={tab === item.id ? 'active' : ''} aria-current={tab === item.id ? 'page' : undefined}
        onClick={() => selectTab(item.id)}>{item.icon}<span>{item.label}</span></button>)}</nav>

    <main className="card">
      {dataLoading && tab !== 'cooling' && <p className="hint">正在同步最新資料…</p>}

      {tab === 'home' && <>
        <div className="home-heading">
          <div>
            <p className="eyebrow left">TODAY WITH YOU</p>
            <h2><Heart size={20} fill="currentColor" /> 今天的我們</h2>
          </div>
          <span className="sync-pill">{dataLoading ? '● 同步中…' : syncStatus === 'online' ? '● 已同步' : syncStatus === 'offline' ? '○ 已離線' : '○ 連線中…'}</span>
        </div>

        <section className="mood-panel" aria-label="心情狀態">
          <div className="mood-people">
            {[
              { name: myProfile?.display_name ?? '我', mood: myMood, mine: true },
              { name: partnerProfile?.display_name ?? '對方', mood: partnerMood, mine: false },
            ].map(person => {
              const meta = moodMeta(person.mood?.mood)
              return <article key={person.mine ? 'me' : 'partner'} className="mood-person">
                <div className="avatar" aria-hidden="true">{meta?.emoji ?? '💭'}</div>
                <div>
                  <b>{person.name}</b>
                  <span>{meta ? `${meta.label} · ${person.mood?.note || meta.hint}` : '還沒更新心情'}</span>
                  <small>{person.mood ? relativeTimeLabel(person.mood.updated_at, now) : '等一個小訊號'}</small>
                </div>
              </article>
            })}
          </div>
          <div className="mood-picker" aria-label="選擇我的心情">
            {MOODS.map(mood => <button key={mood.key} type="button"
              className={myMood?.mood === mood.key ? 'selected' : ''}
              disabled={busy || featuresReady !== true}
              onClick={() => void saveMood(mood.key)}>
              <span aria-hidden="true">{mood.emoji}</span>{mood.label}
            </button>)}
          </div>
          <div className="row wrap mood-note-row">
            <input value={moodNote} onChange={event => setMoodNote(event.target.value)}
              placeholder="加一句給對方看，例如：今天想早點聽到你的聲音" maxLength={80} />
            <button className="secondary" disabled={busy || featuresReady !== true || !myMood}
              onClick={() => myMood && void saveMood(myMood.mood)}>更新一句話</button>
          </div>
        </section>

        <section className="miss-panel">
          <div>
            <h3>想你按鈕</h3>
            <p>{missStats.latestPartnerAt
              ? `${partnerProfile?.display_name ?? '對方'}${relativeTimeLabel(missStats.latestPartnerAt, now)}想你了`
              : '不用等有事才聯絡，按一下就是訊號。'}</p>
            <small>今天你按了 {missStats.mineToday} 次 · 對方按了 {missStats.partnerToday} 次 · 累計 {missTotal} 次</small>
          </div>
          <button className="miss-button" disabled={busy || featuresReady !== true} onClick={() => void sendMissYou()}>
            <Heart fill="currentColor" /> 想你
            {heartBurst > 0 && <span key={heartBurst} className="heart-burst" aria-hidden="true">♥</span>}
          </button>
        </section>

        <div className="dashboard-grid">
          <button className="dashboard-card" onClick={() => selectTab('countdown')}>
            <span className="dashboard-label">下一個期待</span>
            <strong>{next ? next.title : '還沒有倒數'}</strong>
            <small>{next ? countdownInfo(next, today).label : '新增下一次見面吧'}</small>
          </button>
          <button className="dashboard-card" onClick={() => selectTab('daily')}>
            <span className="dashboard-label">每日一問</span>
            <strong>{answer.me && answer.partner ? '兩人都回答了' : answer.me ? '等對方回答' : '等你回答'}</strong>
            <small>{dailyQuestion(today)}</small>
          </button>
          <button className="dashboard-card" onClick={() => selectTab('wishes')}>
            <span className="dashboard-label">一起清單</span>
            <strong>{progressPercent}% 完成</strong>
            <small>{progress.done} / {progress.total} 件 · 還剩 {Math.max(0, progress.total - progress.done)} 件</small>
            <span className="mini-progress"><i style={{ width: `${progressPercent}%` }} /></span>
          </button>
          <button className="dashboard-card memory-preview" onClick={() => selectTab('memories')}>
            {latestMemory?.imageUrl && <img src={latestMemory.imageUrl} alt="" />}
            <span className="dashboard-label">最新回憶</span>
            <strong>{latestMemory?.title ?? '放第一張照片'}</strong>
            <small>{latestMemory ? `${formatDateLabel(latestMemory.memoryDate)} · 共 ${memories.length} 張` : '建立屬於你們的照片牆'}</small>
          </button>
        </div>
      </>}

      {tab === 'countdown' && <>
        <h2><Users size={20} /> 一起倒數</h2>
        <form className="row wrap countdown-form" onSubmit={event => {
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
            <div className="grow"><b>{item.title}</b><small>{formatDateLabel(item.date)} · {COUNTDOWN_TYPE_LABEL[item.type]}</small></div>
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
        <div className="section-heading">
          <h2><ListChecks size={20} /> 一起清單</h2>
          <strong>{progressPercent}%</strong>
        </div>
        <div className="progress" aria-label={`完成 ${progressPercent}%`}>
          <div style={{ width: `${progressPercent}%` }} />
        </div>
        <p className="hint">完成 {progress.done} / {progress.total} 件，還剩 {Math.max(0, progress.total - progress.done)} 件一起完成。</p>
        {categoryProgress.length > 0 && <div className="category-progress">
          {categoryProgress.map(item => <button key={item.category} type="button"
            className={wishFilter === item.category ? 'selected' : ''}
            onClick={() => setWishFilter(wishFilter === item.category ? 'all' : item.category)}>
            <span>{WISH_CATEGORY_LABEL[item.category]}</span>
            <b>{item.done}/{item.total}</b>
            <i><em style={{ width: item.total ? `${item.done / item.total * 100}%` : '0%' }} /></i>
          </button>)}
        </div>}
        <form className="wish-form" onSubmit={event => {
          event.preventDefault()
          if (!wish.trim() || !supabase) return
          void run(async () => {
            const payload = {
              couple_id: coupleId, text: wish.trim(), done: false, created_by: user.id,
              category: wishCategory, target_date: wishTargetDate || null,
            }
            let { error: insertError } = await supabase!.from('wishes').insert(payload)
            if (insertError && isMissingFeatureError(insertError.message)) {
              const fallback = await supabase!.from('wishes').insert({
                couple_id: coupleId, text: wish.trim(), done: false, created_by: user.id,
              })
              insertError = fallback.error
            }
            if (insertError) throw insertError
            setWish(''); setWishTargetDate('')
            await loadCloudData(coupleId, user.id)
          })
        }}>
          <input value={wish} onChange={event => setWish(event.target.value)} placeholder="想一起做的事、想吃的店" maxLength={160} />
          <select value={wishCategory} onChange={event => setWishCategory(event.target.value as WishCategory)} aria-label="分類">
            {(Object.keys(WISH_CATEGORY_LABEL) as WishCategory[]).map(key =>
              <option key={key} value={key}>{WISH_CATEGORY_LABEL[key]}</option>)}
          </select>
          <input type="date" value={wishTargetDate} onChange={event => setWishTargetDate(event.target.value)} aria-label="目標日期" />
          <button className="primary" disabled={busy}><Plus size={16} /> 新增</button>
        </form>
        <div className="filter-row" aria-label="清單篩選">
          {([
            ['all', '全部'], ['open', '還沒完成'], ['done', '已完成'],
          ] as const).map(([value, label]) => <button key={value} type="button"
            className={wishFilter === value ? 'selected' : ''} onClick={() => setWishFilter(value)}>{label}</button>)}
        </div>
        <div className="list">{filteredWishes.map(item => (
          <div key={item.id} className="item wish-item">
            <button className={`check ${item.done ? 'done' : ''}`} aria-label={item.done ? '取消完成' : '標記完成'} disabled={busy} onClick={() => void run(async () => {
              const nextDone = !item.done
              const { error: updateError } = await supabase!.from('wishes').update({
                done: nextDone,
                completed_by: nextDone ? user.id : null,
                completed_at: nextDone ? new Date().toISOString() : null,
              }).eq('id', item.id)
              if (updateError) throw updateError
              await loadCloudData(coupleId, user.id)
            })}>{item.done && <Check size={18} />}</button>
            <div className="grow">
              <span className={item.done ? 'strike' : ''}>{item.text}</span>
              <small>
                {WISH_CATEGORY_LABEL[item.category ?? 'daily']}
                {item.targetDate ? ` · 目標 ${formatDateLabel(item.targetDate)}` : ''}
                {item.done && item.completedAt ? ` · ${formatDateLabel(item.completedAt)} 完成` : ''}
              </small>
            </div>
            <button className="ghost icon-button" aria-label="刪除" disabled={busy} onClick={() => void run(async () => {
              const { error: deleteError } = await supabase!.from('wishes').delete().eq('id', item.id)
              if (deleteError) throw deleteError
              await loadCloudData(coupleId, user.id)
            })}><Trash2 size={17} /></button>
          </div>))}
          {filteredWishes.length === 0 && !dataLoading && <p className="empty">
            {wishes.length === 0 ? '把想一起完成的事寫下來。' : '這個分類目前沒有項目。'}
          </p>}
        </div>
      </>}

      {tab === 'memories' && <>
        <div className="section-heading">
          <h2><Images size={20} /> 照片牆 · 回憶時間軸</h2>
          <strong>{memories.length} 張</strong>
        </div>
        <p className="hint">這些照片只有你們兩個看得到。</p>
        <form className="memory-form" onSubmit={uploadMemory}>
          <label className="upload-box">
            {memoryPreview
              ? <img src={memoryPreview} alt="待上傳照片預覽" />
              : <><ImagePlus size={30} /><span>選擇一張照片</span><small>JPG、PNG、WebP、HEIC，8MB 以下</small></>}
            <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              onChange={event => chooseMemoryFile(event.target.files?.[0] ?? null)} />
          </label>
          <div className="stack">
            <label>標題
              <input value={memoryTitle} onChange={event => setMemoryTitle(event.target.value)}
                placeholder="例如：台中夜市、第一次一起看海" maxLength={80} required />
            </label>
            <label>日期
              <input type="date" value={memoryDate} onChange={event => setMemoryDate(event.target.value)} required />
            </label>
            <label>一句話回憶
              <textarea value={memoryNote} onChange={event => setMemoryNote(event.target.value)}
                placeholder="那天最想記住的是什麼？" rows={3} maxLength={500} />
            </label>
            <button className="primary wide" disabled={busy || featuresReady !== true || !memoryFile || !memoryTitle.trim()}>
              <Send size={16} /> {busy ? '上傳中…' : '放進照片牆'}
            </button>
          </div>
        </form>

        {groupMemoriesByMonth(memories).map(group => <section key={group.month} className="memory-month">
          <h3>{formatMonthLabel(group.month)}</h3>
          <div className="memory-grid">{group.items.map(memory => <article key={memory.id} className="memory-card">
            {memory.imageUrl
              ? <img src={memory.imageUrl} alt={memory.title} loading="lazy" />
              : <div className="memory-placeholder"><Images size={28} /><span>照片載入中</span></div>}
            <div className="memory-copy">
              <div>
                <b>{memory.title}</b>
                <small>{formatDateLabel(memory.memoryDate)} · {memory.createdBy === user.id
                  ? myProfile?.display_name ?? '我'
                  : partnerProfile?.display_name ?? '對方'}上傳</small>
                {memory.note && <p>{memory.note}</p>}
              </div>
              {memory.createdBy === user.id && <button className="ghost icon-button" aria-label="刪除照片"
                disabled={busy} onClick={() => void deleteMemory(memory)}><Trash2 size={17} /></button>}
            </div>
          </article>)}</div>
        </section>)}
        {memories.length === 0 && !dataLoading && <p className="empty">還沒有回憶照片，先放一張你們最喜歡的吧。</p>}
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


    <footer><Plane size={14} aria-hidden="true" /><span>心情、想你、倒數、每日一問、清單與回憶即時同步；冷靜室只留在自己的裝置。</span></footer>
  </div>
}
