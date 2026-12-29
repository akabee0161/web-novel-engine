import { describe, expect, it, vi } from 'vitest'
import type { AudioPort } from '../../src/engine/core/audio.ts'
import { Runtime } from '../../src/engine/core/runtime.ts'
import type { CompiledScript, Step } from '../../src/engine/core/script.ts'

const text = (i: number, body: string): Step => ({ t: 'text', i, h: `h${body}`, speaker: null, body })
const LONG = 'あ'.repeat(200)

const scriptOf = (steps: Step[]): CompiledScript => ({
  title: 't', protagonist: null, assets: {}, scenes: [{ id: 'A', steps }],
})
const make = (steps: Step[], audio?: AudioPort) =>
  new Runtime({ script: scriptOf(steps), novelId: 'n', baseUrl: 'https://x.test/', audio })

const until = (r: Runtime, phase: string, timeout = 1000) =>
  vi.waitFor(() => expect(r.getState().view.phase).toBe(phase), { timeout })

describe('settle（途中でも操作ボタンを押せるようにする）', () => {
  it('文字送りの途中なら、全文を出してクリック待ちで止まる', async () => {
    const r = make([text(0, LONG), text(1, '二')])
    void r.start()
    await until(r, 'typing')
    await r.settle()
    expect(r.canOpenUi()).toBe(true)
    expect(r.getState().view.currentText?.body).toBe(LONG)
    expect(r.getState().view.visibleChars).toBe(LONG.length)
  })

  it('演出の途中なら、待ちを飛ばして次の本文で止まる', async () => {
    const r = make([{ t: 'wait', ms: 60000 }, { t: 'bg', name: 'x', fade: 60000 }, text(0, LONG), text(1, LONG)])
    void r.start()
    await until(r, 'performing')
    await r.settle()
    expect(r.getState().view.currentText?.body).toBe(LONG)
    // 急ぐのはここまで。次の本文はふつうに流れる
    r.advance()
    await until(r, 'typing')
  })

  it('クリック待ちなら何も動かさない', async () => {
    const r = make([text(0, '一'), text(1, '二')])
    void r.start()
    await until(r, 'waiting')
    await r.settle()
    expect(r.getState().view.currentText?.body).toBe('一')
  })
})

describe('スキップ', () => {
  it('入れているあいだ、待ちも文字送りも飛ばして進み、切るとその場で止まる', async () => {
    const steps: Step[] = [{ t: 'wait', ms: 60000 }]
    for (let i = 0; i < 100; i++) steps.push(text(i, `${i}:${LONG}`))
    const r = make(steps)
    void r.start()
    await until(r, 'performing')
    r.setSkipping(true)
    expect(r.getState().view.skipping).toBe(true)
    await vi.waitFor(() => expect(r.getState().progress.index).toBeGreaterThan(3), { timeout: 3000 })

    r.setSkipping(false)
    await until(r, 'waiting')
    const at = r.getState().progress.index
    await new Promise((done) => setTimeout(done, 200))
    expect(r.getState().progress.index).toBe(at)
  })

  it('SE は鳴らさず、章題は出さずに今いる章だけを進める', async () => {
    const playSe = vi.fn()
    const audio: AudioPort = { unlock() {}, syncBgm() {}, playSe, setVolumes() {}, resumeIfSuspended() {} }
    const r = make([
      text(0, '一'), { t: 'se', name: 'door' }, { t: 'chapter', title: '第一章　棚の奥' }, text(1, '二'),
      ...Array.from({ length: 50 }, (_, k) => text(k + 2, '続')),
    ], audio)
    const cards: boolean[] = []
    r.subscribe(() => cards.push(r.getState().view.chapterCard))
    void r.start()
    await until(r, 'waiting')
    r.setSkipping(true)
    await vi.waitFor(() => expect(r.getState().progress.index).toBeGreaterThan(1), { timeout: 3000 })
    r.setSkipping(false)
    expect(playSe).not.toHaveBeenCalled()
    expect(cards).not.toContain(true)
    expect(r.getState().snapshot.chapter).toBe('第一章　棚の奥')
  })
})

describe('終わり', () => {
  it('最後の本文の次に終わりの画面を出し、スキップもそこで切れる', async () => {
    const r = make([text(0, '一')])
    void r.start()
    await until(r, 'waiting')
    r.setSkipping(true)
    await vi.waitFor(() => expect(r.getState().view.endCard).toBe(true), { timeout: 1000 })
    expect(r.getState().view.skipping).toBe(false)
    expect(r.getState().view.phase).toBe('performing')
    r.advance()
    await until(r, 'ended')
  })

  it('タイトルに戻ると BGM が止まり、もう一度はじめから読める', async () => {
    const syncBgm = vi.fn()
    const audio: AudioPort = { unlock() {}, syncBgm, playSe() {}, setVolumes() {}, resumeIfSuspended() {} }
    const r = make([{ t: 'bg', name: 'x', fade: 0 }, { t: 'bgm', name: 'daily' }, text(0, '一')], audio)
    void r.start()
    await until(r, 'waiting')
    r.advance()
    await vi.waitFor(() => expect(r.getState().view.endCard).toBe(true))
    r.advance()
    await until(r, 'ended')

    r.returnToTitle()
    expect(syncBgm.mock.lastCall?.[0]).toBeNull()
    expect(r.getState().view.endCard).toBe(false)
    expect(r.getState().snapshot.bg).toBeNull()
    expect(r.getState().view.backlog).toEqual([])

    void r.start()
    await until(r, 'waiting')
    expect(r.getState().view.backlog).toHaveLength(1)
  })
})

describe('長い本文の続き', () => {
  it('次のページは、流れる時間だけ待ってから文字送りを始める', async () => {
    const r = make([text(0, 'あいうえお')])
    r.enablePagination()
    void r.start()
    await vi.waitFor(() => expect(r.isWaitingForPageBreaks()).toBe(true))
    r.setPageBreaks([0, 3])
    await until(r, 'waiting')
    r.advance()
    await until(r, 'performing')
    expect(r.getState().view.page.current).toBe(1)
    expect(r.getState().view.scrollMs).toBeGreaterThan(0)
    expect(r.getState().view.visibleChars).toBe(3)
    await until(r, 'typing')
  })
})
