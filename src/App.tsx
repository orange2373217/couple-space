import { useEffect, useMemo, useState } from 'react'
import { CalendarHeart, Check, Heart, Lock, MessageCircleHeart, Plane, Plus, Sparkles, Trash2, Users } from 'lucide-react'
import {
  COUPLE_STORAGE_KEY, COUNTDOWN_TYPE_LABEL, coolingRemainingMs, countdownInfo, dailyQuestion,
  formatRemaining, parseCoupleState, sortedCountdowns, todayKey, wishProgress,
  type CoupleState, type CountdownType,
} from './lib/couple'

type Tab = 'countdown' | 'daily' | 'wishes' | 'cooling'
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36)
const TYPE_ICON: Record<CountdownType, string> = { meet: '💕', anniversary: '🎂', trip: '✈️' }

export default function App() {
  const [state, setState] = useState<CoupleState>(() => parseCoupleState(localStorage.getItem(COUPLE_STORAGE_KEY)))
  const [tab, setTab] = useState<Tab>('countdown')
  const [now, setNow] = useState(Date.now())
  const today = todayKey()
  useEffect(() => { localStorage.setItem(COUPLE_STORAGE_KEY, JSON.stringify(state)) }, [state])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t) }, [])

  const [title, setTitle] = useState(''); const [type, setType] = useState<CountdownType>('meet'); const [date, setDate] = useState(today)
  const [wish, setWish] = useState(''); const [note, setNote] = useState('')
  const answer = state.answers[today] ?? { me: '', partner: '' }
  const [draftMe, setDraftMe] = useState(''); const [draftPartner, setDraftPartner] = useState('')
  const progress = wishProgress(state.wishes)
  const next = useMemo(() => sortedCountdowns(state.countdowns, today).find(c => countdownInfo(c, today).days >= 0), [state.countdowns, today])

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'countdown', label: '一起倒數', icon: <CalendarHeart size={18} /> },
    { id: 'daily', label: '每日一問', icon: <MessageCircleHeart size={18} /> },
    { id: 'wishes', label: '願望清單', icon: <Sparkles size={18} /> },
    { id: 'cooling', label: '冷靜室', icon: <Lock size={18} /> },
  ]

  return <div className="page">
    <header className="hero">
      <div className="hero-icon"><Heart fill="currentColor" /></div>
      <p className="eyebrow">只屬於兩個人的小地方</p>
      <h1>情侶空間</h1>
      <p className="sub">{next ? `下一個期待：${next.title} · ${countdownInfo(next, today).label}` : '把下一次見面，變成每天都看得到的期待。'}</p>
    </header>

    <nav className="tabs" aria-label="功能">{tabs.map(t =>
      <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>{t.icon}{t.label}</button>)}</nav>

    <main className="card">
      {tab === 'countdown' && <>
        <h2><Users size={20} /> 一起倒數</h2>
        <form className="row wrap" onSubmit={e => { e.preventDefault(); if (!title.trim() || !date) return
          setState(s => ({ ...s, countdowns: [...s.countdowns, { id: uid(), title: title.trim(), type, date }] })); setTitle('') }}>
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="例如：下次見面、日本之旅" />
          <select value={type} onChange={e => setType(e.target.value as CountdownType)}>
            {(Object.keys(COUNTDOWN_TYPE_LABEL) as CountdownType[]).map(k => <option key={k} value={k}>{TYPE_ICON[k]} {COUNTDOWN_TYPE_LABEL[k]}</option>)}
          </select>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} />
          <button className="primary"><Plus size={16} /> 新增</button>
        </form>
        {type === 'anniversary' && <p className="hint">紀念日請填在一起的日期，每年會自動推到下一次。</p>}
        <div className="list">{sortedCountdowns(state.countdowns, today).map(c => { const info = countdownInfo(c, today); return (
          <div key={c.id} className={`item ${info.days < 0 ? 'past' : ''}`}>
            <span className="emoji">{TYPE_ICON[c.type]}</span>
            <div className="grow"><b>{c.title}</b><small>{c.date} · {COUNTDOWN_TYPE_LABEL[c.type]}</small></div>
            <strong className="days">{info.label}</strong>
            <button className="ghost" aria-label="刪除" onClick={() => setState(s => ({ ...s, countdowns: s.countdowns.filter(x => x.id !== c.id) }))}><Trash2 size={16} /></button>
          </div>) })}
          {state.countdowns.length === 0 && <p className="empty">還沒有倒數，先新增下一次見面吧。</p>}
        </div>
      </>}

      {tab === 'daily' && <>
        <h2><MessageCircleHeart size={20} /> 每日一問</h2>
        <p className="question">{dailyQuestion(today)}</p>
        {!answer.me ? <>
          <textarea value={draftMe} onChange={e => setDraftMe(e.target.value)} placeholder="先寫下你的回答，送出後才能看對方的" rows={4} />
          <button className="primary" disabled={!draftMe.trim()} onClick={() =>
            setState(s => ({ ...s, answers: { ...s.answers, [today]: { me: draftMe.trim(), partner: answer.partner } } }))}>送出我的回答</button>
        </> : <>
          <div className="answer"><small>我的回答</small><p>{answer.me}</p></div>
          {answer.partner ? <div className="answer partner"><small>對方的回答</small><p>{answer.partner}</p></div> : <>
            <textarea value={draftPartner} onChange={e => setDraftPartner(e.target.value)} placeholder="對方的回答（原型：同一台裝置輸入，之後接同步）" rows={4} />
            <button className="primary" disabled={!draftPartner.trim()} onClick={() =>
              setState(s => ({ ...s, answers: { ...s.answers, [today]: { me: answer.me, partner: draftPartner.trim() } } }))}>儲存對方回答</button>
          </>}
        </>}
      </>}

      {tab === 'wishes' && <>
        <h2><Sparkles size={20} /> 願望清單</h2>
        <div className="progress"><div style={{ width: progress.total ? `${progress.done / progress.total * 100}%` : '0%' }} /></div>
        <p className="hint">完成 {progress.done} / {progress.total}</p>
        <form className="row" onSubmit={e => { e.preventDefault(); if (!wish.trim()) return
          setState(s => ({ ...s, wishes: [...s.wishes, { id: uid(), text: wish.trim(), done: false }] })); setWish('') }}>
          <input value={wish} onChange={e => setWish(e.target.value)} placeholder="想一起做的事、想吃的店" />
          <button className="primary"><Plus size={16} /> 新增</button>
        </form>
        <div className="list">{state.wishes.map(w => (
          <div key={w.id} className="item">
            <button className={`check ${w.done ? 'done' : ''}`} aria-label="完成" onClick={() =>
              setState(s => ({ ...s, wishes: s.wishes.map(x => x.id === w.id ? { ...x, done: !x.done } : x) }))}>{w.done && <Check size={15} />}</button>
            <span className={`grow ${w.done ? 'strike' : ''}`}>{w.text}</span>
            <button className="ghost" aria-label="刪除" onClick={() => setState(s => ({ ...s, wishes: s.wishes.filter(x => x.id !== w.id) }))}><Trash2 size={16} /></button>
          </div>))}
          {state.wishes.length === 0 && <p className="empty">把想一起完成的事寫下來。</p>}
        </div>
      </>}

      {tab === 'cooling' && <>
        <h2><Lock size={20} /> 吵架冷靜室</h2>
        <p className="hint">生氣時先寫下來，鎖 24 小時。時間到再看，決定要不要說出口。內容不會自動送出。</p>
        <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="把現在想說的話寫在這裡…" rows={4} />
        <button className="primary" disabled={!note.trim()} onClick={() => {
          setState(s => ({ ...s, coolingNotes: [{ id: uid(), text: note.trim(), createdAt: Date.now() }, ...s.coolingNotes] })); setNote('') }}>鎖起來 24 小時</button>
        <div className="list">{state.coolingNotes.map(n => { const remain = coolingRemainingMs(n, now); return (
          <div key={n.id} className="item">
            <span className="emoji">{remain > 0 ? '🔒' : '🔓'}</span>
            <div className="grow">{remain > 0 ? <><b>冷靜中</b><small>{formatRemaining(remain)}後解鎖</small></> : <p>{n.text}</p>}</div>
            <button className="ghost" onClick={() => setState(s => ({ ...s, coolingNotes: s.coolingNotes.filter(x => x.id !== n.id) }))}>
              {remain > 0 ? <Trash2 size={16} /> : '已冷靜，刪除'}</button>
          </div>) })}
          {state.coolingNotes.length === 0 && <p className="empty">目前沒有鎖著的話，希望一直用不到。</p>}
        </div>
      </>}
    </main>
    <footer><Plane size={14} /> 原型資料存在這台裝置的瀏覽器，之後可接 Supabase 兩人同步。</footer>
  </div>
}
