import { splitChapter } from '../core/chapter.ts'
import type { EngineState } from '../core/state.ts'

/**
 * 章の表示。始まりに出す章題と、読んでいるあいだ左上に出しておく現在の章。
 * 章題は下ろすときも 600ms かけて消えるので、要素は残したままクラスで切り替える。
 */
export function Chapter({ state }: { state: EngineState }) {
  const title = state.snapshot.chapter
  if (!title) return null
  const { label, name } = splitChapter(title)
  const on = state.view.chapterCard

  return (
    <>
      {!on && <div className="wn-chapter-now">{title}</div>}
      <div className={`wn-chapter-card${on ? ' is-on' : ''}`} aria-hidden={!on}>
        {label && <div className="wn-chapter-label">{label}</div>}
        <div className="wn-chapter-name">{name}</div>
      </div>
    </>
  )
}
