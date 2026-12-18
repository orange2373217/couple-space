import type {
  Countdown, CountdownType, DailyAnswer, MemoryItem, MoodKey, Wish, WishCategory,
} from './couple'

export type CountdownRow = {
  id: string
  couple_id: string
  title: string
  type: CountdownType
  event_date: string
  created_by: string | null
  created_at: string
  updated_at: string
}

export type WishRow = {
  id: string
  couple_id: string
  text: string
  done: boolean
  category?: WishCategory | null
  target_date?: string | null
  created_by: string | null
  completed_by: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

export type MoodStatusRow = {
  couple_id: string
  user_id: string
  mood: MoodKey
  note: string
  updated_at: string
}

export type MissYouRow = {
  id: string
  couple_id: string
  sender_id: string
  created_at: string
}

export type MemoryRow = {
  id: string
  couple_id: string
  title: string
  note: string
  memory_date: string
  storage_path: string
  created_by: string | null
  created_at: string
  updated_at: string
}

export type DailyAnswerRow = {
  id: string
  couple_id: string
  user_id: string
  answer_date: string
  answer: string
  created_at: string
}

export type ProfileRow = {
  id: string
  display_name: string
  created_at: string
  updated_at: string
}

export type CoupleMemberRow = {
  couple_id: string
  user_id: string
  joined_at: string
}

export function normalizePairingCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function formatPairingCode(value: string): string {
  const normalized = normalizePairingCode(value)
  return normalized.length > 5 ? `${normalized.slice(0, 5)}-${normalized.slice(5)}` : normalized
}

export function mapCountdownRow(row: CountdownRow): Countdown {
  return { id: row.id, title: row.title, type: row.type, date: row.event_date }
}

export function mapWishRow(row: WishRow): Wish {
  return {
    id: row.id,
    text: row.text,
    done: row.done,
    category: row.category ?? 'daily',
    targetDate: row.target_date ?? null,
    completedAt: row.completed_at,
    createdBy: row.created_by,
  }
}

export function mapMemoryRow(row: MemoryRow, imageUrl = ''): MemoryItem {
  return {
    id: row.id,
    title: row.title,
    note: row.note,
    memoryDate: row.memory_date,
    storagePath: row.storage_path,
    createdBy: row.created_by,
    createdAt: row.created_at,
    imageUrl,
  }
}

export function missYouStats(rows: MissYouRow[], currentUserId: string, today: string) {
  const localDate = (iso: string) => {
    const date = new Date(iso)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  }
  const mine = rows.filter(row => row.sender_id === currentUserId)
  const partner = rows.filter(row => row.sender_id !== currentUserId)
  return {
    total: rows.length,
    mineToday: mine.filter(row => localDate(row.created_at) === today).length,
    partnerToday: partner.filter(row => localDate(row.created_at) === today).length,
    latestPartnerAt: partner[0]?.created_at ?? null,
    latestMineAt: mine[0]?.created_at ?? null,
  }
}

export function isMissingFeatureError(message: string): boolean {
  return /mood_statuses|miss_you_events|memories|category|target_date|schema cache|does not exist|Could not find the table/i.test(message)
}

/**
 * RLS 會在自己尚未回答時擋下對方那一列；這裡只負責把可見列
 * 轉成畫面既有的 me / partner 形狀。
 */
export function deriveDailyAnswer(rows: DailyAnswerRow[], currentUserId: string): DailyAnswer {
  return {
    me: rows.find(row => row.user_id === currentUserId)?.answer ?? '',
    partner: rows.find(row => row.user_id !== currentUserId)?.answer ?? '',
  }
}

export function countdownImportCandidates(local: Countdown[], cloud: Countdown[]): Countdown[] {
  const existing = new Set(cloud.map(item => `${item.type}|${item.date}|${item.title.trim().toLocaleLowerCase()}`))
  return local.filter(item => !existing.has(`${item.type}|${item.date}|${item.title.trim().toLocaleLowerCase()}`))
}

export function wishImportCandidates(local: Wish[], cloud: Wish[]): Wish[] {
  const existing = new Set(cloud.map(item => item.text.trim().toLocaleLowerCase()))
  const seen = new Set<string>()
  return local.filter(item => {
    const key = item.text.trim().toLocaleLowerCase()
    if (!key || existing.has(key) || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function coolingStorageKey(userId: string): string {
  return `couple-space:cooling:v1:${userId}`
}

export function friendlyCloudError(message: string): string {
  if (message.includes('invalid_or_expired_code')) return '配對碼不正確或已過期，請對方重新產生一組。'
  if (message.includes('couple_full')) return '這個情侶空間已經有兩個人了。'
  if (message.includes('already_member')) return '你已經在一個情侶空間裡了。'
  if (message.includes('already_paired')) return '你們已經完成配對，不需要新的配對碼。'
  if (message.includes('not_authenticated')) return '登入狀態已失效，請重新登入。'
  if (message.includes('Invalid login credentials')) return '信箱或密碼不正確。'
  if (message.includes('User already registered')) return '這個信箱已經註冊過，請直接登入。'
  if (message.includes('Password should be at least')) return '密碼至少需要 6 個字元。'
  if (message.includes('Email not confirmed')) return '信箱尚未驗證，請先點註冊信裡的連結。'
  if (isMissingFeatureError(message)) return '新功能尚未啟用，請先在 Supabase 執行 20261218160000_couple_features.sql。'
  if (/Bucket not found/i.test(message)) return '照片空間尚未建立，請先執行最新 migration。'
  if (/Payload too large|file size/i.test(message)) return '照片太大了，請選 8MB 以下的圖片。'
  if (/mime type|invalid.*type/i.test(message)) return '只支援 JPG、PNG、WebP 或 HEIC 圖片。'
  return message
}
