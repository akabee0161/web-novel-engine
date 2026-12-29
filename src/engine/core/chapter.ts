import type { CompiledScript } from './script.ts'

/**
 * 章題を「第一章」と「棚の奥」に分ける。区切りは最初の空白（全角・半角）。
 * 空白が無ければ（「終章」など）題だけになる。
 */
export function splitChapter(title: string): { label: string | null; name: string } {
  const m = /^(\S+)\s+(.+)$/.exec(title)
  return m ? { label: m[1], name: m[2] } : { label: null, name: title }
}

/**
 * シーン内の index 番の本文ブロックが、どの章に属するかを台本から求める。
 * セーブが持つのはシーン入口のスナップショットなので、シーンの途中で章が変わると
 * スナップショットの章はセーブした本文の章と食い違う。
 *
 * 台本が一本道であることを前提に、手前へ遡って最初に見つかった @chapter を返す。
 */
export function chapterAt(script: CompiledScript, sceneIdx: number, index: number): string | null {
  for (let s = sceneIdx; s >= 0; s--) {
    let title: string | null = null
    for (const step of script.scenes[s].steps) {
      if (s === sceneIdx && step.t === 'text' && step.i === index) break
      if (step.t === 'chapter') title = step.title
    }
    if (title !== null) return title
  }
  return null
}
