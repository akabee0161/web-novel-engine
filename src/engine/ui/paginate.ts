/**
 * 枠に収まる位置でテキストを区切り、各ページの先頭文字位置を返す。
 * 戻り値の先頭は常に 0。1ページで収まるなら `[0]`。
 *
 * host は測定用の要素で、本番の本文と同じ幅・フォント・行間を持つこと。
 * 続きは直前の1行を残して上へ流すので、2ページ目からは1行少なく入る（`linesPerScroll`）。
 *
 * ページごとに二分探索するので、測定回数は O(ページ数 × log 文字数) に収まる。
 */
export function computePageBreaks(host: HTMLElement, text: string, maxHeight: number): number[] {
  host.textContent = text
  const node = host.firstChild
  if (!(node instanceof Text) || text.length === 0) return [0]

  // Range の矩形はグリフの範囲であって行送りを含まないため、
  // 高さ同士で比べると、最終行の行送りぶん（line-height − 文字の高さ）だけ判定が甘くなり、
  // 枠から溢れる。行数で比べれば両辺が同じ尺度になる
  let maxLines = visibleLines(host, maxHeight)

  const range = document.createRange()
  const fits = (from: number, to: number): boolean => {
    range.setStart(node, from)
    range.setEnd(node, to)
    // プレーンなテキストノードでは1行につき1矩形。これが行数になる
    return range.getClientRects().length <= maxLines
  }

  const breaks = [0]
  let start = 0
  while (start < text.length) {
    if (fits(start, text.length)) break

    let lo = start + 1
    let hi = text.length
    let fit = start + 1        // 最低1文字は進める（無限ループ防止）
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (fits(start, mid)) { fit = mid; lo = mid + 1 } else { hi = mid - 1 }
    }
    if (fit >= text.length) break
    breaks.push(fit)
    start = fit
    if (breaks.length === 2) maxLines = linesPerScroll(maxLines)
  }
  return breaks
}

/** 枠に収まる行数 */
export function visibleLines(el: HTMLElement, height: number): number {
  const lineHeight = parseFloat(getComputedStyle(el).lineHeight)
  return Number.isFinite(lineHeight) && lineHeight > 0 ? Math.max(1, Math.floor(height / lineHeight)) : 1
}

/** 続きを出すときに流す行数。読んでいた場所を見失わないよう、最後の1行を残す */
export function linesPerScroll(visible: number): number {
  return Math.max(1, visible - 1)
}
