import { describe, expect, it } from 'vitest'
import {
  awardDailyQuestionFish, canClaimDailySnacks, claimDailySnacks, coupleCatLevel,
  defaultCoupleCatState, feedCoupleCat, feedFishTreat, hasDailyFishReward,
  parseCoupleCatState, petCoupleCat, reactToMissYou, refreshCoupleCat,
} from './coupleCat'

describe('couple cat', () => {
  it('claims daily snacks only once per day', () => {
    const start = defaultCoupleCatState('2026-12-18')
    const claimed = claimDailySnacks(start, '2026-12-18')
    expect(claimed.snacks).toBe(4)
    expect(canClaimDailySnacks(claimed, '2026-12-18')).toBe(false)
    expect(claimDailySnacks(claimed, '2026-12-18').snacks).toBe(4)
    expect(canClaimDailySnacks(claimed, '2026-12-19')).toBe(true)
  })

  it('feeds only when snacks are available', () => {
    const start = { ...defaultCoupleCatState('2026-12-18'), snacks: 1 }
    const fed = feedCoupleCat(start, '2026-12-18')
    expect(fed).toMatchObject({ snacks: 0, mood: 84, affection: 2, feedCount: 1 })
    expect(feedCoupleCat(fed, '2026-12-18')).toEqual(fed)
  })

  it('petting raises mood and affection', () => {
    const petted = petCoupleCat(defaultCoupleCatState('2026-12-18'), '2026-12-18')
    expect(petted).toMatchObject({ mood: 75, affection: 1, petCount: 1 })
  })

  it('mood gently falls after days away and levels by affection', () => {
    const start = { ...defaultCoupleCatState('2026-12-18'), affection: 39 }
    expect(refreshCoupleCat(start, '2026-12-21').mood).toBe(57)
    expect(coupleCatLevel(start)).toBe(2)
    expect(coupleCatLevel({ ...start, affection: 40 })).toBe(3)
  })

  it('reacts to miss-you with daily affection cap', () => {
    let cat = defaultCoupleCatState('2026-12-18')
    for (let i = 0; i < 5; i += 1) cat = reactToMissYou(cat, '2026-12-18')
    expect(cat).toMatchObject({
      mood: 82, affection: 3, missYouCount: 5,
      lastMissYouDate: '2026-12-18', missYouTodayCount: 5,
    })
    const nextDay = reactToMissYou(cat, '2026-12-19')
    expect(nextDay).toMatchObject({ affection: 4, missYouCount: 6, missYouTodayCount: 1 })
  })

  it('awards one fish treat per daily question day and feeds it', () => {
    const start = defaultCoupleCatState('2026-12-18')
    const awarded = awardDailyQuestionFish(start, '2026-12-18')
    expect(awarded).toMatchObject({ fishTreats: 1, mood: 77, affection: 2 })
    expect(hasDailyFishReward(awarded, '2026-12-18')).toBe(true)
    expect(awardDailyQuestionFish(awarded, '2026-12-18')).toEqual(awarded)
    expect(awardDailyQuestionFish(awarded, '2026-12-19').fishTreats).toBe(2)

    const fed = feedFishTreat(awarded, '2026-12-18')
    expect(fed).toMatchObject({ fishTreats: 0, mood: 92, affection: 5, feedCount: 1 })
    expect(feedFishTreat(fed, '2026-12-18')).toEqual(fed)
  })

  it('parses saved state and falls back on broken data', () => {
    const saved = JSON.stringify({ affection: 21, mood: 90, snacks: 2, lastSnackDate: '2026-12-18', lastSeenDate: '2026-12-18', feedCount: 3, petCount: 4 })
    expect(parseCoupleCatState(saved, '2026-12-18')).toMatchObject({
      affection: 21, mood: 90, snacks: 2, fishTreats: 0, missYouCount: 0,
    })
    expect(parseCoupleCatState('{broken', '2026-12-18')).toEqual(defaultCoupleCatState('2026-12-18'))
  })
})
