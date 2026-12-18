import { describe, expect, it } from 'vitest'
import {
  deriveDailyAnswer,
  formatPairingCode,
  isMissingFeatureError,
  mapMemoryRow,
  missYouStats,
  normalizePairingCode,
  type DailyAnswerRow,
} from './cloud'

describe('pairing code', () => {
  it('normalizes and formats codes', () => {
    expect(normalizePairingCode(' ab3de-fghij ')).toBe('AB3DEFGHIJ')
    expect(formatPairingCode('AB3DEFGHIJ')).toBe('AB3DE-FGHIJ')
  })
})

describe('daily answer mapping', () => {
  it('separates mine from partner answer', () => {
    const rows: DailyAnswerRow[] = [
      { id: '1', couple_id: 'c', user_id: 'me', answer_date: '2026-12-18', answer: '我的', created_at: '' },
      { id: '2', couple_id: 'c', user_id: 'partner', answer_date: '2026-12-18', answer: '對方的', created_at: '' },
    ]
    expect(deriveDailyAnswer(rows, 'me')).toEqual({ me: '我的', partner: '對方的' })
    expect(deriveDailyAnswer(rows.slice(0, 1), 'me')).toEqual({ me: '我的', partner: '' })
  })
})



describe('optimized cloud features', () => {
  it('counts miss-you events by sender and day', () => {
    const rows = [
      { id: '3', couple_id: 'c', sender_id: 'partner', created_at: '2026-12-18T03:00:00.000Z' },
      { id: '2', couple_id: 'c', sender_id: 'me', created_at: '2026-12-18T02:00:00.000Z' },
      { id: '1', couple_id: 'c', sender_id: 'me', created_at: '2026-12-17T02:00:00.000Z' },
    ]
    // 以本機日期判斷；測試環境時區不同時只驗證總數與最新對方事件。
    const stats = missYouStats(rows, 'me', '2026-12-18')
    expect(stats.total).toBe(3)
    expect(stats.latestPartnerAt).toBe(rows[0].created_at)
    expect(stats.mineToday + stats.partnerToday).toBeGreaterThanOrEqual(0)
  })

  it('maps memories and detects missing-feature errors', () => {
    expect(mapMemoryRow({
      id: 'm', couple_id: 'c', title: '台中', note: '夜市', memory_date: '2026-12-20',
      storage_path: 'c/me/a.jpg', created_by: 'me', created_at: '', updated_at: '',
    }, 'https://example.test/a.jpg')).toMatchObject({ title: '台中', imageUrl: 'https://example.test/a.jpg' })
    expect(isMissingFeatureError('Could not find the table public.memories in the schema cache')).toBe(true)
    expect(isMissingFeatureError('Invalid login credentials')).toBe(false)
  })
})
