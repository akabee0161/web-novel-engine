export type Pages = {
  /** 各ページの先頭文字位置。先頭は常に 0。1ページで収まるなら `[0]` */
  breaks: number[]
  /** 各ページを出すときに、本文の先頭から何行ぶん上へ流しておくか。先頭は常に 0 */
  scrolls: number[]
}

/**
 * 枠に収まる範囲の、文の切れ目でテキストを区切る。
 *
 * host は測定用の要素で、本番の本文と同じ幅・フォント・行間を持つこと。
 * 続きは、読み終えた最後の行を枠の一番上に残して上へ流す。文の切れ目は行の途中に来るので、
 * 流す量はページごとに違う。測るここで一緒に決めて、流す側（MessageBox）に渡す。
 *
 * ページごとに二分探索するので、測定回数は O(ページ数 × log 文字数) に収まる。
 */
export function computePages(host: HTMLElement, text: string, maxHeight: number): Pages {
  const breaks = [0]
  const scrolls = [0]
  host.textContent = text
  const node = host.firstChild
  if (!(node instanceof Text) || text.length === 0) return { breaks, scrolls }

  // Range の矩形はグリフの範囲であって行送りを含まないため、
  // 高さ同士で比べると、最終行の行送りぶん（line-height − 文字の高さ）だけ判定が甘くなり、
  // 枠から溢れる。行数で比べれば両辺が同じ尺度になる
  const maxLines = visibleLines(host, maxHeight)

  const range = document.createRange()
  /** 先頭から to までの行数。プレーンなテキストノードでは1行につき1矩形 */
  const linesUntil = (to: number): number => {
    range.setStart(node, 0)
    range.setEnd(node, to)
    return range.getClientRects().length
  }

  let start = 0
  let scroll = 0
  while (linesUntil(text.length) - scroll > maxLines) {
    let lo = start + 1
    let hi = text.length
    let fit = start + 1        // 最低1文字は進める（無限ループ防止）
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (linesUntil(mid) - scroll <= maxLines) { fit = mid; lo = mid + 1 } else { hi = mid - 1 }
    }
    if (fit >= text.length) break
    start = cutAt(text, start, fit)
    // 読み終えた最後の行を残す。1行しか入らない枠では残せないので、続きの行を一番上にする
    scroll = (maxLines > 1 ? linesUntil(start) : linesUntil(start + 1)) - 1
    breaks.push(start)
    scrolls.push(scroll)
  }
  return { breaks, scrolls }
}

/** 文の終わりと、それに続く閉じ括弧 */
const SENTENCE_END = /[。！？!?]+[」』】）)〉》〕\]”]*/g
const COMMA = /、/g

/**
 * start から始まるページをどこで切るか。枠には fit まで入る。
 *
 * 枠いっぱいで切ると、次のページに「た。」だけが残ることがある。文の終わり、無ければ読点まで戻す。
 * 戻しすぎると数文字だけのページができるので、入る量の3分の1より手前の切れ目は使わない
 */
export function cutAt(text: string, start: number, fit: number): number {
  const min = start + (fit - start) / 3
  for (const pattern of [SENTENCE_END, COMMA]) {
    let cut = 0
    for (const match of text.matchAll(pattern)) {
      const end = match.index + match[0].length
      if (end > fit) break
      cut = end
    }
    if (cut >= min) return cut
  }
  return fit
}

/** 枠に収まる行数 */
function visibleLines(el: HTMLElement, height: number): number {
  const lineHeight = parseFloat(getComputedStyle(el).lineHeight)
  return Number.isFinite(lineHeight) && lineHeight > 0 ? Math.max(1, Math.floor(height / lineHeight)) : 1
}
