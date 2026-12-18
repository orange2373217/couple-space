import { useEffect, useRef, useState } from 'react'
import { Cat, Fish, Gift, HandHeart, Heart, Utensils } from 'lucide-react'
import {
  awardDailyQuestionFish, canClaimDailySnacks, claimDailySnacks, coupleCatLevel,
  coupleCatMoodLabel, feedCoupleCat, feedFishTreat, hasDailyFishReward,
  parseCoupleCatState, petCoupleCat, reactToMissYou, type CoupleCatState,
} from './lib/coupleCat'
import { todayKey } from './lib/couple'

const FEED_MESSAGES = [
  '喵嗚，點心好香，謝謝你們。',
  '吃飽了，今天也要黏在一起。',
  '這一口是幸福的味道。',
]
const PET_MESSAGES = [
  '呼嚕呼嚕，再摸一下。',
  '喵～有你們陪就很安心。',
  '尾巴翹起來了，我很開心。',
]
const MISS_YOU_MESSAGES = [
  '喵！我聽到了，馬上跑去蹭蹭。',
  '想念收到，我幫你把愛心送過去。',
  '尾巴翹高高，你們真的很想對方呢。',
  '蹭蹭蹭，想你也要黏在一起。',
]
const FISH_MESSAGES = [
  '小魚乾！這是每日一問的獎勵嗎，謝謝你們。',
  '喵嗚，好香的小魚乾，今天答得很好喔。',
  '吃掉小魚乾，明天也要一起回答。',
]

interface CoupleCatProps {
  storageScope: string
  /** 每成功送出一次「想你」就加一，貓會興奮反應。 */
  missYouSignal?: number
  /** 今天的每日一問是否已回答，答完獎勵一條小魚乾。 */
  dailyAnswered?: boolean
}

export default function CoupleCat({ storageScope, missYouSignal = 0, dailyAnswered = false }: CoupleCatProps) {
  const storageKey = `couple-cat:${storageScope}`
  const [cat, setCat] = useState<CoupleCatState>(() => {
    try {
      return parseCoupleCatState(window.localStorage.getItem(storageKey), todayKey())
    } catch {
      return parseCoupleCatState(null, todayKey())
    }
  })
  const [message, setMessage] = useState('我在這裡陪你們，今天也要好好相處。')
  const [burst, setBurst] = useState(0)
  const [burstIcon, setBurstIcon] = useState('♥')
  const [excited, setExcited] = useState(false)
  // 按「想你」時貓跳出畫面蹭蹭的覆蓋層；id 用來讓連按也能重播動畫。
  const [cuddle, setCuddle] = useState<{ id: number; text: string } | null>(null)
  const today = todayKey()
  const canClaim = canClaimDailySnacks(cat, today)
  const fishRewarded = hasDailyFishReward(cat, today)
  // 記住掛載當下的訊號，切頁回來不要重播舊的想你反應。
  const seenMissYouSignal = useRef(missYouSignal)
  const awardedForDate = useRef<string | null>(null)

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(cat))
    } catch {
      // localStorage 不可用時仍可互動，只是不保存。
    }
  }, [cat, storageKey])

  useEffect(() => {
    if (!excited) return
    const timer = window.setTimeout(() => setExcited(false), 1400)
    return () => window.clearTimeout(timer)
  }, [excited, burst])

  // 按「想你」成功後，貓跳出畫面蹭蹭（想你按鈕在貓卡上方，
  // 只在卡片裡反應容易錯過，所以用全畫面覆蓋層）。
  useEffect(() => {
    if (missYouSignal <= seenMissYouSignal.current) return
    seenMissYouSignal.current = missYouSignal
    const text = MISS_YOU_MESSAGES[(missYouSignal - 1) % MISS_YOU_MESSAGES.length]
    setCat(current => reactToMissYou(current, todayKey()))
    setMessage(text)
    setBurstIcon('♥')
    setBurst(value => value + 1)
    setExcited(true)
    setCuddle({ id: missYouSignal, text })
  }, [missYouSignal])

  // 覆蓋層動畫播完就移除；連按時計時重新起算。
  useEffect(() => {
    if (!cuddle) return
    const timer = window.setTimeout(() => setCuddle(null), 2600)
    return () => window.clearTimeout(timer)
  }, [cuddle])

  // 每日一問答完得小魚乾，同一天只發一次（回到首頁或下次打開時入帳）。
  useEffect(() => {
    if (!dailyAnswered || fishRewarded || awardedForDate.current === today) return
    awardedForDate.current = today
    setCat(current => awardDailyQuestionFish(current, today))
    setMessage('每日一問答完了，得到一條小魚乾，餵我吧！')
    setBurstIcon('🐟')
    setBurst(value => value + 1)
    setExcited(true)
  }, [dailyAnswered, fishRewarded, today])

  const interact = (next: CoupleCatState, messages: string[], count: number, icon = '♥') => {
    setCat(next)
    setMessage(messages[count % messages.length])
    setBurstIcon(icon)
    setBurst(value => value + 1)
  }

  return <>
    {cuddle && <div key={cuddle.id} className="couple-cat-cuddle-overlay" aria-hidden="true">
      <div className="couple-cat-cuddle">
        <p className="couple-cat-cuddle-bubble">{cuddle.text}</p>
        <span className="couple-cat-cuddle-cat">🐈</span>
        <span className="couple-cat-cuddle-heart h1">♥</span>
        <span className="couple-cat-cuddle-heart h2">♥</span>
        <span className="couple-cat-cuddle-heart h3">♥</span>
        <span className="couple-cat-cuddle-heart h4">♥</span>
        <span className="couple-cat-cuddle-heart h5">♥</span>
      </div>
    </div>}
    <section className="couple-cat-panel" aria-label="情侶貓">
    <div className={`couple-cat-visual${excited ? ' excited' : ''}`} aria-hidden="true">
      <span className="couple-cat-face">🐈</span>
      <span className="couple-cat-heart small">♥</span>
      <span className="couple-cat-heart large">♥</span>
      {burst > 0 && <span key={burst} className="couple-cat-burst">{burstIcon}</span>}
    </div>
    <div className="couple-cat-copy">
      <div className="couple-cat-heading">
        <div>
          <p className="dashboard-label"><Cat size={15} /> OUR LITTLE CAT</p>
          <h3>情侶貓</h3>
        </div>
        <span className="couple-cat-level">Lv.{coupleCatLevel(cat)}</span>
      </div>
      <p className="couple-cat-message" aria-live="polite">{message}</p>
      <div className="couple-cat-meter" aria-label={`心情 ${cat.mood}`}>
        <span style={{ width: `${cat.mood}%` }} />
      </div>
      <div className="couple-cat-stats">
        <span><Heart size={15} fill="currentColor" /> {coupleCatMoodLabel(cat)} · {cat.mood}</span>
        <span>親密度 {cat.affection}</span>
        <span>點心 {cat.snacks}</span>
        <span><Fish size={15} /> 小魚乾 {cat.fishTreats}</span>
      </div>
      <div className="couple-cat-actions">
        <button className="primary" type="button" disabled={cat.snacks <= 0}
          onClick={() => interact(feedCoupleCat(cat, today), FEED_MESSAGES, cat.feedCount)}>
          <Utensils size={17} /> 餵食
        </button>
        <button className="secondary" type="button" disabled={cat.fishTreats <= 0}
          onClick={() => interact(feedFishTreat(cat, today), FISH_MESSAGES, cat.feedCount, '🐟')}>
          <Fish size={17} /> 餵小魚乾
        </button>
        <button className="secondary" type="button"
          onClick={() => interact(petCoupleCat(cat, today), PET_MESSAGES, cat.petCount)}>
          <HandHeart size={17} /> 摸摸
        </button>
        <button className="secondary" type="button" disabled={!canClaim}
          onClick={() => {
            setCat(claimDailySnacks(cat, today))
            setMessage('領到今天的點心了，等等餵我吧。')
            setBurstIcon('♥')
            setBurst(value => value + 1)
          }}>
          <Gift size={17} /> {canClaim ? '領今日點心' : '今日點心已領'}
        </button>
      </div>
      <small>
        按「想你」我會跳出來蹭蹭；每日一問答完得小魚乾
        {fishRewarded ? '（今天已領）' : ''}。
        已餵食 {cat.feedCount} 次 · 已摸摸 {cat.petCount} 次 · 想念反應 {cat.missYouCount} 次
      </small>
    </div>
    </section>
  </>
}
