import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Runtime } from '../core/runtime.ts'
import type { EngineState } from '../core/state.ts'
import { computePageBreaks, linesPerScroll, visibleLines } from './paginate.ts'
import { displayName } from './speaker.ts'

type Props = {
  runtime: Runtime
  state: EngineState
  /** 枠の縁に載せるもの（操作ボタン） */
  children?: ReactNode
}

export function MessageBox({ runtime, state, children }: Props) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const rollRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  /** 今のページ割りを測ったときに枠へ入った行数 */
  const linesRef = useRef(1)
  const text = state.view.currentText

  /**
   * コアは本文を出したあと測定待ちで止まる。描画直後に測って境界を返す。
   *
   * 依存配列を置かず、毎レンダで「待っているか」を見る。本文をキーにすると、
   * 同じ本文が2回続いたときや、同じブロックへロードし直したときに
   * 効果が再実行されず、コアが測定待ちのまま止まる。
   *
   * 測るのは measureFrom 以降だけ。回転しても読み終えたページは測り直さない
   * （返す位置も measureFrom からの相対値。絶対位置に直すのはコアの責務）。
   */
  useLayoutEffect(() => {
    if (!runtime.isWaitingForPageBreaks()) return
    const host = measureRef.current
    const box = bodyRef.current
    if (!host || !box || !text) return
    linesRef.current = visibleLines(box, box.clientHeight)
    const rest = text.body.slice(state.view.measureFrom)
    runtime.setPageBreaks(computePageBreaks(host, rest, box.clientHeight))
  })

  const { measureFrom, pageBreaks, page, scrollMs, visibleChars } = state.view
  /** 測り直した位置から数えて何回流したか。測り直しの起点は枠の一番上に来る */
  const scrolled = page.current - Math.max(0, pageBreaks.indexOf(measureFrom))

  // 流す量は、ページを割ったときの行数で決める。今の枠の高さから数え直すと、
  // URL バーの伸縮などで高さだけ変わったとき、割り直されないページ割りと食い違う。
  // 時間はコアが scrollMs で渡し、流れ終わるまで文字送りを始めない
  useLayoutEffect(() => {
    const roll = rollRef.current
    if (!roll) return
    const lines = scrolled * linesPerScroll(linesRef.current)
    roll.style.transition = scrollMs > 0 ? `transform ${scrollMs}ms ease-out` : 'none'
    roll.style.transform = lines > 0 ? `translateY(calc(${-lines} * 1lh))` : 'none'
  })

  if (!text) return null

  const name = displayName(text, runtime.script.protagonist)
  const from = pageBreaks[page.current] ?? 0

  return (
    <div className="wn-messagebox">
      {name && <div className="wn-speaker">{name}</div>}
      {children}
      <div className="wn-body" ref={bodyRef}>
        <div className="wn-roll" ref={rollRef}>
          {text.body.slice(measureFrom, from)}
          <span className="wn-page-text">{text.body.slice(from, visibleChars)}</span>
        </div>
      </div>
      {/* 測定専用。本文と同じ幅・フォント・行間を持ち、画面には出ない */}
      <div className="wn-measure" ref={measureRef} aria-hidden />
      {page.total > 1 && <div className="wn-page">{page.current + 1} / {page.total}</div>}
    </div>
  )
}
