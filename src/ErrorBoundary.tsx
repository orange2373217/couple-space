import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { error: Error | null }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('情侶空間載入錯誤', error, info)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="page">
        <header className="hero">
          <p className="eyebrow">只屬於兩個人的小地方</p>
          <h1>情侶空間</h1>
        </header>
        <main className="card">
          <h2>頁面載入出問題</h2>
          <p className="hint">不用擔心，資料沒有不見。先重新整理一次；如果還是一樣，檢查 Vercel 環境變數後重新部署。</p>
          <button className="primary" onClick={() => window.location.reload()}>重新整理</button>
        </main>
      </div>
    )
  }
}
