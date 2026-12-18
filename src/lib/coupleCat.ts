export interface CoupleCatState {
  affection: number
  mood: number
  snacks: number
  lastSnackDate: string | null
  lastSeenDate: string
  feedCount: number
  petCount: number
  /** 每日一問獎勵的小魚乾庫存。 */
  fishTreats: number
  /** 最近一次領到每日一問小魚乾的日期，避免同一天重複發。 */
  lastDailyFishDate: string | null
  /** 累計因「想你」興奮反應的次數。 */
  missYouCount: number
  lastMissYouDate: string | null
  /** 今天已反應次數，用來限制親密度刷分。 */
  missYouTodayCount: number
}

export const COUPLE_CAT_DAILY_SNACKS = 3
/** 每天前幾次「想你」會增加親密度，之後只剩反應與心情。 */
export const COUPLE_CAT_MISS_YOU_AFFECTION_LIMIT = 3

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value)))

const finiteOr = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

function dayNumber(dateKey: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
  if (!match) return null
  const [, year, month, day] = match
  const time = Date.UTC(Number(year), Number(month) - 1, Number(day))
  return Number.isFinite(time) ? time / 86_400_000 : null
}

export function defaultCoupleCatState(today: string): CoupleCatState {
  return {
    affection: 0,
    mood: 72,
    snacks: 1,
    lastSnackDate: null,
    lastSeenDate: today,
    feedCount: 0,
    petCount: 0,
    fishTreats: 0,
    lastDailyFishDate: null,
    missYouCount: 0,
    lastMissYouDate: null,
    missYouTodayCount: 0,
  }
}

export function parseCoupleCatState(raw: string | null, today: string): CoupleCatState {
  const fallback = defaultCoupleCatState(today)
  if (!raw) return fallback
  try {
    const parsed = JSON.parse(raw) as Partial<CoupleCatState>
    if (!parsed || typeof parsed !== 'object') return fallback
    return refreshCoupleCat({
      affection: clamp(finiteOr(parsed.affection, fallback.affection), 0, 9999),
      mood: clamp(finiteOr(parsed.mood, fallback.mood), 20, 100),
      snacks: clamp(finiteOr(parsed.snacks, fallback.snacks), 0, 99),
      lastSnackDate: typeof parsed.lastSnackDate === 'string' ? parsed.lastSnackDate : null,
      lastSeenDate: typeof parsed.lastSeenDate === 'string' ? parsed.lastSeenDate : today,
      feedCount: clamp(finiteOr(parsed.feedCount, 0), 0, 999999),
      petCount: clamp(finiteOr(parsed.petCount, 0), 0, 999999),
      fishTreats: clamp(finiteOr(parsed.fishTreats, 0), 0, 99),
      lastDailyFishDate: typeof parsed.lastDailyFishDate === 'string' ? parsed.lastDailyFishDate : null,
      missYouCount: clamp(finiteOr(parsed.missYouCount, 0), 0, 999999),
      lastMissYouDate: typeof parsed.lastMissYouDate === 'string' ? parsed.lastMissYouDate : null,
      missYouTodayCount: clamp(finiteOr(parsed.missYouTodayCount, 0), 0, 999999),
    }, today)
  } catch {
    return fallback
  }
}

export function refreshCoupleCat(state: CoupleCatState, today: string): CoupleCatState {
  const last = dayNumber(state.lastSeenDate)
  const current = dayNumber(today)
  if (last === null || current === null || current <= last) {
    return { ...state, lastSeenDate: today }
  }
  const daysAway = current - last
  return {
    ...state,
    mood: clamp(state.mood - daysAway * 5, 20, 100),
    lastSeenDate: today,
  }
}

export function canClaimDailySnacks(state: CoupleCatState, today: string): boolean {
  return state.lastSnackDate !== today
}

export function claimDailySnacks(state: CoupleCatState, today: string): CoupleCatState {
  const refreshed = refreshCoupleCat(state, today)
  if (!canClaimDailySnacks(refreshed, today)) return refreshed
  return {
    ...refreshed,
    snacks: clamp(refreshed.snacks + COUPLE_CAT_DAILY_SNACKS, 0, 99),
    lastSnackDate: today,
  }
}

export function feedCoupleCat(state: CoupleCatState, today: string): CoupleCatState {
  const refreshed = refreshCoupleCat(state, today)
  if (refreshed.snacks <= 0) return refreshed
  return {
    ...refreshed,
    snacks: refreshed.snacks - 1,
    mood: clamp(refreshed.mood + 12, 20, 100),
    affection: refreshed.affection + 2,
    feedCount: refreshed.feedCount + 1,
  }
}

export function petCoupleCat(state: CoupleCatState, today: string): CoupleCatState {
  const refreshed = refreshCoupleCat(state, today)
  return {
    ...refreshed,
    mood: clamp(refreshed.mood + 3, 20, 100),
    affection: refreshed.affection + 1,
    petCount: refreshed.petCount + 1,
  }
}

/** 按下「想你」時貓跑來蹭蹭：心情上升，親密度每天最多加三次。 */
export function reactToMissYou(state: CoupleCatState, today: string): CoupleCatState {
  const refreshed = refreshCoupleCat(state, today)
  const todayCount = refreshed.lastMissYouDate === today ? refreshed.missYouTodayCount : 0
  return {
    ...refreshed,
    mood: clamp(refreshed.mood + 2, 20, 100),
    affection: refreshed.affection + (todayCount < COUPLE_CAT_MISS_YOU_AFFECTION_LIMIT ? 1 : 0),
    missYouCount: refreshed.missYouCount + 1,
    lastMissYouDate: today,
    missYouTodayCount: todayCount + 1,
  }
}

export function hasDailyFishReward(state: CoupleCatState, today: string): boolean {
  return state.lastDailyFishDate === today
}

/** 每日一問答完獎勵一條小魚乾，同一天只發一次。 */
export function awardDailyQuestionFish(state: CoupleCatState, today: string): CoupleCatState {
  const refreshed = refreshCoupleCat(state, today)
  if (hasDailyFishReward(refreshed, today)) return refreshed
  return {
    ...refreshed,
    fishTreats: clamp(refreshed.fishTreats + 1, 0, 99),
    mood: clamp(refreshed.mood + 5, 20, 100),
    affection: refreshed.affection + 2,
    lastDailyFishDate: today,
  }
}

/** 餵小魚乾比一般點心更開心。 */
export function feedFishTreat(state: CoupleCatState, today: string): CoupleCatState {
  const refreshed = refreshCoupleCat(state, today)
  if (refreshed.fishTreats <= 0) return refreshed
  return {
    ...refreshed,
    fishTreats: refreshed.fishTreats - 1,
    mood: clamp(refreshed.mood + 15, 20, 100),
    affection: refreshed.affection + 3,
    feedCount: refreshed.feedCount + 1,
  }
}

export function coupleCatLevel(state: CoupleCatState): number {
  return Math.floor(state.affection / 20) + 1
}

export function coupleCatMoodLabel(state: CoupleCatState): string {
  if (state.mood >= 85) return '超開心'
  if (state.mood >= 65) return '心情很好'
  if (state.mood >= 45) return '想陪你們'
  return '有點想你們'
}
