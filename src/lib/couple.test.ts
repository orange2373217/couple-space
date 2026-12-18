import { describe, expect, it } from 'vitest'
import {
  COOLING_MS,
  countdownInfo,
  coolingRemainingMs,
  dailyQuestion,
  daysUntil,
  formatDateLabel,
  formatDateTimeLabel,
  formatMonthLabel,
  formatRemaining,
  groupMemoriesByMonth,
  moodMeta,
  nextAnniversary,
  parseCoupleState,
  relativeTimeLabel,
  sortedCountdowns,
  wishCategoryProgress,
  wishProgress,
  type Countdown,
} from './couple'

describe('couple countdown', () => {
  it('counts days until a future date', () => {
    expect(daysUntil('2027-04-03', '2026-12-18')).toBe(106)
    expect(daysUntil('2026-12-18', '2026-12-18')).toBe(0)
    expect(daysUntil('2026-12-17', '2026-12-18')).toBe(-1)
  })

  it('rolls anniversary to next year with year count', () => {
    expect(nextAnniversary('2024-05-20', '2026-12-18')).toEqual({ date: '2027-05-20', years: 3 })
    expect(nextAnniversary('2024-12-25', '2026-12-18')).toEqual({ date: '2026-12-25', years: 2 })
    expect(nextAnniversary('2026-12-18', '2026-12-18')).toEqual({ date: '2026-12-18', years: 0 })
  })

  it('labels countdowns', () => {
    const trip: Countdown = { id: '1', title: '日本之旅', type: 'trip', date: '2027-04-03' }
    expect(countdownInfo(trip, '2026-12-18').label).toBe('還有 106 天')
    expect(countdownInfo({ ...trip, date: '2026-12-18' }, '2026-12-18').label).toBe('就是今天')
    expect(countdownInfo({ ...trip, date: '2026-12-10' }, '2026-12-18').label).toBe('已過 8 天')
    const anniversary: Countdown = { id: '2', title: '在一起', type: 'anniversary', date: '2024-05-20' }
    expect(countdownInfo(anniversary, '2026-12-18').label).toContain('第 3 年')
  })

  it('sorts upcoming first and past last', () => {
    const items: Countdown[] = [
      { id: 'past', title: '上次見面', type: 'meet', date: '2026-12-01' },
      { id: 'far', title: '日本之旅', type: 'trip', date: '2027-04-03' },
      { id: 'near', title: '下次見面', type: 'meet', date: '2026-12-25' },
    ]
    expect(sortedCountdowns(items, '2026-12-18').map(item => item.id)).toEqual(['near', 'far', 'past'])
  })
})

describe('couple daily question', () => {
  it('is stable for the same date and rotates by day', () => {
    expect(dailyQuestion('2026-12-18')).toBe(dailyQuestion('2026-12-18'))
    expect(dailyQuestion('2026-12-19')).not.toBe(dailyQuestion('2026-12-18'))
  })
})

describe('couple cooling room', () => {
  it('locks for 24 hours', () => {
    const note = { id: '1', text: '生氣', createdAt: 1_000_000 }
    expect(coolingRemainingMs(note, 1_000_000)).toBe(COOLING_MS)
    expect(coolingRemainingMs(note, 1_000_000 + COOLING_MS)).toBe(0)
    expect(coolingRemainingMs(note, 1_000_000 + COOLING_MS + 5000)).toBe(0)
  })

  it('formats remaining time', () => {
    expect(formatRemaining(0)).toBe('已解鎖')
    expect(formatRemaining(30 * 60000)).toBe('還剩 30 分鐘')
    expect(formatRemaining(90 * 60000)).toBe('還剩 1 小時 30 分鐘')
    expect(formatRemaining(120 * 60000)).toBe('還剩 2 小時')
  })
})

describe('couple state parsing', () => {
  it('falls back to empty state on bad data', () => {
    expect(parseCoupleState(null).countdowns).toEqual([])
    expect(parseCoupleState('not json').wishes).toEqual([])
    expect(parseCoupleState('{"countdowns":[{"id":1}]}').countdowns).toEqual([])
  })

  it('keeps valid entries and drops invalid ones', () => {
    const raw = JSON.stringify({
      countdowns: [
        { id: 'a', title: '日本之旅', type: 'trip', date: '2027-04-03' },
        { id: 'b', title: '壞資料', type: 'nope', date: '2027-04-03' },
      ],
      answers: { '2026-12-18': { me: '想你', partner: '' } },
      wishes: [{ id: 'w', text: '一起去台南', done: false }],
      coolingNotes: [{ id: 'c', text: '冷靜', createdAt: 123 }],
    })
    const state = parseCoupleState(raw)
    expect(state.countdowns).toHaveLength(1)
    expect(state.answers['2026-12-18'].me).toBe('想你')
    expect(state.wishes).toHaveLength(1)
    expect(state.coolingNotes).toHaveLength(1)
  })

  it('counts wish progress', () => {
    expect(wishProgress([{ id: '1', text: 'a', done: true }, { id: '2', text: 'b', done: false }]))
      .toEqual({ done: 1, total: 2 })
  })
})


describe('couple optimized features', () => {
  it('resolves mood metadata and relative time', () => {
    expect(moodMeta('miss')?.label).toBe('想你')
    expect(moodMeta('unknown')).toBeNull()
    const now = new Date('2026-12-18T12:00:00+08:00').getTime()
    expect(relativeTimeLabel('2026-12-18T11:30:00+08:00', now)).toBe('30 分鐘前')
    expect(relativeTimeLabel(null, now)).toBe('尚未更新')
  })

  it('groups memories by month newest first', () => {
    const groups = groupMemoriesByMonth([
      { id: 'old', title: '舊', note: '', memoryDate: '2026-11-02', storagePath: 'a', createdBy: null, createdAt: '' },
      { id: 'new', title: '新', note: '', memoryDate: '2026-12-18', storagePath: 'b', createdBy: null, createdAt: '' },
      { id: 'same', title: '同月', note: '', memoryDate: '2026-12-01', storagePath: 'c', createdBy: null, createdAt: '' },
    ])
    expect(groups.map(group => group.month)).toEqual(['2026-12', '2026-11'])
    expect(groups[0].items.map(item => item.id)).toEqual(['new', 'same'])
    expect(formatMonthLabel('2026-12')).toBe('2026 年 12 月')
    expect(formatDateLabel('2026-12-18')).toBe('2026/12/18（週五）')
    expect(formatDateTimeLabel('2026-12-18T15:30:00')).toBe('2026/12/18（週五） 15:30')
  })

  it('counts together-list progress by category', () => {
    expect(wishCategoryProgress([
      { id: '1', text: '看海', done: true, category: 'date' },
      { id: '2', text: '夜市', done: false, category: 'food' },
      { id: '3', text: '散步', done: false },
    ])).toEqual([
      { category: 'date', done: 1, total: 1 },
      { category: 'food', done: 0, total: 1 },
      { category: 'daily', done: 0, total: 1 },
    ])
  })
})
