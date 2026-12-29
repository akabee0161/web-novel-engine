import { describe, expect, it, vi } from 'vitest'
import { chapterAt, splitChapter } from '../../src/engine/core/chapter.ts'
import { Runtime } from '../../src/engine/core/runtime.ts'
import type { CompiledScript, Step } from '../../src/engine/core/script.ts'
import { DEFAULT_SETTINGS } from '../../src/engine/core/settings.ts'
import type { Snapshot } from '../../src/engine/core/state.ts'
import { memoryStorage } from '../../src/engine/core/storage.ts'

const text = (i: number, body: string): Step => ({ t: 'text', i, h: `h${body}`, speaker: null, body })

/** 序（章なし）→ 第一章（2シーン）→ シーンの途中から第二章 */
const script: CompiledScript = {
  title: 't', protagonist: null, assets: {},
  scenes: [
    { id: '序', steps: [text(0, '零')] },
    { id: 'A', steps: [{ t: 'chapter', title: '第一章　棚の奥' }, { t: 'bg', name: 'room', fade: 5000 }, text(0, '一'), text(1, '二')] },
    { id: 'B', steps: [text(0, '三'), { t: 'chapter', title: '第二章　名前' }, text(1, '四')] },
  ],
}

function make(storage = memoryStorage()) {
  const r = new Runtime({ script, novelId: 'n', baseUrl: 'https://x.test/', storage })
  r.setSettings({ ...DEFAULT_SETTINGS, textMode: 'instant' })
  return r
}

const waitBody = (r: Runtime, body: string) =>
  vi.waitFor(() => {
    expect(r.getState().view.phase).toBe('waiting')
    expect(r.getState().view.currentText?.body).toBe(body)
  }, { timeout: 1000 })

const waitCard = (r: Runtime) =>
  vi.waitFor(() => expect(r.getState().view.chapterCard).toBe(true), { timeout: 1000 })

describe('splitChapter', () => {
  it('最初の空白で、番号と題に分ける', () => {
    expect(splitChapter('第一章　棚の奥')).toEqual({ label: '第一章', name: '棚の奥' })
    expect(splitChapter('第二章 雨の 夜')).toEqual({ label: '第二章', name: '雨の 夜' })
  })

  it('空白が無ければ題だけになる', () => {
    expect(splitChapter('終章')).toEqual({ label: null, name: '終章' })
  })
})

describe('chapterAt', () => {
  it('その本文ブロックが属する章を返す', () => {
    expect(chapterAt(script, 0, 0)).toBeNull()
    expect(chapterAt(script, 1, 0)).toBe('第一章　棚の奥')
    // シーンをまたいで持ち越される
    expect(chapterAt(script, 2, 0)).toBe('第一章　棚の奥')
    // シーンの途中で変わる
    expect(chapterAt(script, 2, 1)).toBe('第二章　名前')
  })
})

describe('@chapter の再生', () => {
  it('前の本文を消して章題を出し、クリックで次の本文へ進む', async () => {
    const r = make()
    void r.start()
    await waitBody(r, '零')
    r.advance()
    await waitCard(r)
    expect(r.getState().snapshot.chapter).toBe('第一章　棚の奥')
    expect(r.getState().view.currentText).toBeNull()
    expect(r.getState().view.phase).toBe('performing')
    expect(r.canSave()).toBe(false)

    // 続く @bg は章題の裏なので、fade:5000 を待たずに切り替わる
    r.advance()
    await waitBody(r, '一')
    expect(r.getState().snapshot.bg).toBe('room')
    expect(r.getState().view.bgFadeMs).toBe(0)
    expect(r.getState().view.chapterCard).toBe(false)
  })

  it('途中からのロードでは章題の演出を出さず、章だけ復元する', async () => {
    const r = make()
    const cards: boolean[] = []
    r.subscribe(() => cards.push(r.getState().view.chapterCard))
    void r.load({ scene: 'A', index: 1, snapshot: r.getState().snapshot })
    await waitBody(r, '二')
    expect(r.getState().snapshot.chapter).toBe('第一章　棚の奥')
    expect(cards).not.toContain(true)
  })

  it('章を持たない古いセーブでも、台本から章を補う', async () => {
    const r = make()
    const old: Partial<Snapshot> = structuredClone(r.getState().snapshot)
    delete old.chapter
    void r.load({ scene: 'B', index: 0, snapshot: old as Snapshot })
    await waitBody(r, '三')
    expect(r.getState().snapshot.chapter).toBe('第一章　棚の奥')
  })

  it('セーブ一覧には、セーブした本文の章が出る', async () => {
    const r = make()
    void r.load({ scene: 'B', index: 1, snapshot: r.getState().snapshot })
    await waitBody(r, '四')
    r.saveTo('1')
    // シーン B の入口は第一章だが、保存した本文は第二章に入った後
    expect(r.listSaves()[0]).toMatchObject({ scene: 'B', chapter: '第二章　名前' })
  })

  it('セーブ後に台本が短くなっていたら、ロードで開く本文の章が一覧に出る', async () => {
    const body = (i: number): Step => ({ t: 'text', i, h: `s${i}`, speaker: null, body: `文${i}` })
    const storage = memoryStorage()
    const open = (steps: Step[]) => new Runtime({
      script: { title: 't', protagonist: null, assets: {}, scenes: [{ id: 'A', steps }] },
      novelId: 'n', baseUrl: 'https://x.test/', storage,
    })
    const head: Step[] = [{ t: 'chapter', title: '一章' }, body(0), { t: 'chapter', title: '二章' }]
    const long = open([...head, body(1)])
    void long.load({ scene: 'A', index: 1, snapshot: long.getState().snapshot })
    await waitBody(long, '文1')
    long.saveTo('1')

    const short = open(head)
    expect(short.listSaves()[0].chapter).toBe('一章')
    void short.loadFrom('1')
    await waitBody(short, '文0')
    expect(short.getState().snapshot.chapter).toBe('一章')
  })
})
