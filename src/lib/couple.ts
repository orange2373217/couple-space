// 情侶空間共用型別與純邏輯：倒數、每日一問、願望清單、冷靜室。
// 共同資料由 Supabase 同步；冷靜室仍只存 localStorage。

export type CountdownType = 'meet' | 'anniversary' | 'trip'

export type Countdown = {
  id: string
  title: string
  type: CountdownType
  /** YYYY-MM-DD；anniversary 為在一起的日期，每年自動推到下一次。 */
  date: string
}

export type DailyAnswer = { me: string; partner: string }

export type WishCategory = 'date' | 'food' | 'trip' | 'daily' | 'dream'

export const WISH_CATEGORY_LABEL: Record<WishCategory, string> = {
  date: '約會',
  food: '美食',
  trip: '旅行',
  daily: '日常',
  dream: '夢想',
}

export type Wish = {
  id: string
  text: string
  done: boolean
  category?: WishCategory
  targetDate?: string | null
  completedAt?: string | null
  createdBy?: string | null
}

export type MoodKey = 'sunny' | 'happy' | 'calm' | 'miss' | 'tired' | 'sad' | 'angry' | 'busy'

export const MOODS: { key: MoodKey; emoji: string; label: string; hint: string }[] = [
  { key: 'sunny', emoji: '☀️', label: '晴朗', hint: '今天狀態很好' },
  { key: 'happy', emoji: '😊', label: '開心', hint: '想分享好心情' },
  { key: 'calm', emoji: '🌿', label: '平靜', hint: '慢慢過今天' },
  { key: 'miss', emoji: '🥺', label: '想你', hint: '需要一點陪伴' },
  { key: 'tired', emoji: '😴', label: '累了', hint: '想被照顧一下' },
  { key: 'sad', emoji: '🌧️', label: '低落', hint: '先輕輕陪我就好' },
  { key: 'angry', emoji: '😤', label: '有點氣', hint: '先不要惹我' },
  { key: 'busy', emoji: '💼', label: '忙碌中', hint: '晚點再好好聊' },
]

export function moodMeta(key: string | null | undefined) {
  return MOODS.find(mood => mood.key === key) ?? null
}

export type MemoryItem = {
  id: string
  title: string
  note: string
  memoryDate: string
  storagePath: string
  createdBy: string | null
  createdAt: string
  imageUrl?: string
}

export type CoolingNote = {
  id: string
  text: string
  /** epoch ms，寫下的時間；24 小時後才解鎖。 */
  createdAt: number
}

export type CoupleState = {
  countdowns: Countdown[]
  answers: Record<string, DailyAnswer>
  wishes: Wish[]
  coolingNotes: CoolingNote[]
}

export const COUPLE_STORAGE_KEY = 'couple-space:v1'
export const COOLING_MS = 24 * 60 * 60 * 1000

export const COUNTDOWN_TYPE_LABEL: Record<CountdownType, string> = {
  meet: '見面',
  anniversary: '紀念日',
  trip: '旅行',
}

export const DEFAULT_COUPLE_STATE: CoupleState = {
  countdowns: [],
  answers: {},
  wishes: [],
  coolingNotes: [],
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function parseCoupleState(raw: string | null): CoupleState {
  if (!raw) return structuredClone(DEFAULT_COUPLE_STATE)
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!isRecord(parsed)) return structuredClone(DEFAULT_COUPLE_STATE)
    const countdowns = Array.isArray(parsed.countdowns)
      ? parsed.countdowns.filter((item): item is Countdown =>
          isRecord(item)
          && typeof item.id === 'string'
          && typeof item.title === 'string'
          && (item.type === 'meet' || item.type === 'anniversary' || item.type === 'trip')
          && typeof item.date === 'string'
          && /^\d{4}-\d{2}-\d{2}$/.test(item.date))
      : []
    const answers: Record<string, DailyAnswer> = {}
    if (isRecord(parsed.answers)) {
      for (const [date, value] of Object.entries(parsed.answers)) {
        if (isRecord(value)) {
          answers[date] = {
            me: typeof value.me === 'string' ? value.me : '',
            partner: typeof value.partner === 'string' ? value.partner : '',
          }
        }
      }
    }
    const wishes = Array.isArray(parsed.wishes)
      ? parsed.wishes.filter((item): item is Wish =>
          isRecord(item) && typeof item.id === 'string' && typeof item.text === 'string' && typeof item.done === 'boolean')
      : []
    const coolingNotes = Array.isArray(parsed.coolingNotes)
      ? parsed.coolingNotes.filter((item): item is CoolingNote =>
          isRecord(item) && typeof item.id === 'string' && typeof item.text === 'string' && typeof item.createdAt === 'number')
      : []
    return { countdowns, answers, wishes, coolingNotes }
  } catch {
    return structuredClone(DEFAULT_COUPLE_STATE)
  }
}

const DAY_MS = 86400000

function dateOnlyMs(date: string): number {
  const [year, month, day] = date.split('-').map(Number)
  return Date.UTC(year, month - 1, day)
}

export function todayKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** 距離目標日還有幾天；今天是 0，已過是負數。 */
export function daysUntil(date: string, today: string): number {
  return Math.round((dateOnlyMs(date) - dateOnlyMs(today)) / DAY_MS)
}

/** 紀念日下一次到來的日期與第幾年（週年）。 */
export function nextAnniversary(date: string, today: string): { date: string; years: number } {
  const [, month, day] = date.split('-')
  const startYear = Number(date.split('-')[0])
  const todayYear = Number(today.split('-')[0])
  let year = Math.max(todayYear, startYear)
  let candidate = `${year}-${month}-${day}`
  if (daysUntil(candidate, today) < 0) {
    year += 1
    candidate = `${year}-${month}-${day}`
  }
  return { date: candidate, years: year - startYear }
}

/** 倒數顯示資訊：天數與標籤（例如「還有 12 天」「就是今天」「第 3 年 · 還有 40 天」）。 */
export function countdownInfo(countdown: Countdown, today: string): { days: number; label: string } {
  if (countdown.type === 'anniversary') {
    const next = nextAnniversary(countdown.date, today)
    const days = daysUntil(next.date, today)
    const yearLabel = next.years > 0 ? `第 ${next.years} 年` : '紀念日'
    return { days, label: days === 0 ? `${yearLabel} · 就是今天` : `${yearLabel} · 還有 ${days} 天` }
  }
  const days = daysUntil(countdown.date, today)
  if (days === 0) return { days, label: '就是今天' }
  if (days > 0) return { days, label: `還有 ${days} 天` }
  return { days, label: `已過 ${-days} 天` }
}

/** 依天數排序：即將到來的在前，已過的排最後。 */
export function sortedCountdowns(countdowns: Countdown[], today: string): Countdown[] {
  return [...countdowns].sort((a, b) => {
    const da = countdownInfo(a, today).days
    const db = countdownInfo(b, today).days
    if (da < 0 && db >= 0) return 1
    if (db < 0 && da >= 0) return -1
    return da - db
  })
}

export const DAILY_QUESTIONS = [
  '今天有什麼小事讓你想到我？',
  '最近一次覺得被我理解是什麼時候？',
  '如果明天突然放假，你想跟我去哪？',
  '你覺得我們最合拍的一件事是什麼？',
  '有什麼話你一直想跟我說但還沒說？',
  '我做的哪件小事最讓你心動？',
  '你希望我多做一點什麼？少做一點什麼？',
  '下次見面，你最想一起吃什麼？',
  '你最近的煩惱是什麼？說給我聽聽。',
  '如果可以回到第一次見面，你會想改變什麼？',
  '你覺得我最可愛的瞬間是什麼時候？',
  '我們一起去過的地方，你最喜歡哪裡？',
  '你最近有什麼想學的新東西？',
  '今天的心情用一種天氣形容是？',
  '你希望一年後的我們是什麼樣子？',
  '有什麼歌會讓你想到我們？',
  '你最感謝我的哪一件事？',
  '如果我們養一隻寵物，你想養什麼？叫什麼名字？',
  '你覺得遠距離最難的是什麼？我們怎麼一起撐過去？',
  '最近有沒有哪個瞬間，你很想我在旁邊？',
  '你小時候的夢想是什麼？現在還想嗎？',
  '我們吵架的時候，你最希望我怎麼做？',
  '你想跟我一起完成的第一件大事是什麼？',
  '今天有沒有什麼值得慶祝的小事？',
  '你覺得我哪裡變了？是好的改變嗎？',
  '如果中了樂透，你第一件事想做什麼？',
  '你最喜歡我叫你什麼？',
  '有什麼秘密基地或口袋名單想帶我去？',
  '你希望我記住關於你的哪件小事？',
  '用一句話形容現在的我們。',
]

/** 依日期決定今日問題，兩人同一天看到同一題。 */
export function dailyQuestion(date: string): string {
  const days = Math.floor(dateOnlyMs(date) / DAY_MS)
  const index = ((days % DAILY_QUESTIONS.length) + DAILY_QUESTIONS.length) % DAILY_QUESTIONS.length
  return DAILY_QUESTIONS[index]
}

/** 冷靜室：還剩多久解鎖（ms），0 表示已解鎖。 */
export function coolingRemainingMs(note: CoolingNote, now: number): number {
  return Math.max(0, note.createdAt + COOLING_MS - now)
}

export function formatRemaining(ms: number): string {
  if (ms <= 0) return '已解鎖'
  const totalMinutes = Math.ceil(ms / 60000)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours <= 0) return `還剩 ${minutes} 分鐘`
  return minutes > 0 ? `還剩 ${hours} 小時 ${minutes} 分鐘` : `還剩 ${hours} 小時`
}

export function wishProgress(wishes: Wish[]): { done: number; total: number } {
  return { done: wishes.filter(wish => wish.done).length, total: wishes.length }
}

export function wishCategoryProgress(wishes: Wish[]) {
  return (Object.keys(WISH_CATEGORY_LABEL) as WishCategory[]).map(category => {
    const items = wishes.filter(wish => (wish.category ?? 'daily') === category)
    return { category, ...wishProgress(items) }
  }).filter(item => item.total > 0)
}

export function groupMemoriesByMonth(memories: MemoryItem[]) {
  const groups = new Map<string, MemoryItem[]>()
  for (const memory of [...memories].sort((a, b) => b.memoryDate.localeCompare(a.memoryDate))) {
    const month = memory.memoryDate.slice(0, 7)
    groups.set(month, [...(groups.get(month) ?? []), memory])
  }
  return [...groups.entries()].map(([month, items]) => ({ month, items }))
}

const WEEKDAY_LABEL = ['週日', '週一', '週二', '週三', '週四', '週五', '週六']

/** 全站統一日期格式：2026/12/18（週五）；可傳 YYYY-MM-DD 或 ISO 時間。 */
export function formatDateLabel(value: string | null | undefined): string {
  if (!value) return ''
  const datePart = value.slice(0, 10)
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart)
  if (!match) return value
  const [, year, month, day] = match
  const weekday = WEEKDAY_LABEL[new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDay()]
  return `${year}/${month}/${day}（${weekday}）`
}

/** 全站統一日期時間格式：2026/12/18（週五）15:30。 */
export function formatDateTimeLabel(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return formatDateLabel(value)
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  return `${formatDateLabel(todayKey(date))} ${time}`
}

export function formatMonthLabel(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number)
  return `${year} 年 ${monthNumber} 月`
}

export function relativeTimeLabel(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '尚未更新'
  const diff = Math.max(0, now - new Date(iso).getTime())
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return '剛剛'
  if (minutes < 60) return `${minutes} 分鐘前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小時前`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} 天前`
  return formatDateLabel(todayKey(new Date(iso)))
}
