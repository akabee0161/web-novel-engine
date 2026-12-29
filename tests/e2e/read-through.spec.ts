import { expect, test, type Locator, type Page } from '@playwright/test'

declare global {
  interface Window {
    /** 音声の解禁を数えるための計測用。addInitScript が仕込む */
    __audioContexts?: number
    /** 実際にデコードした音声素材の数。0 なら検証が空振りしている */
    __decodedAudio?: number
    /** data-phase の変化を記録したもの。addInitScript が仕込む */
    __phases?: string[]
  }
}

const FIRST_BODY = '放課後の部室は、いつも通り紙の匂いがした。'
const LAST_BODY = '「読んでくれた?」'
/** drafts/sample-short.wn の本文ブロック数 */
const TOTAL_BLOCKS = 63

const stage = (page: Page) => page.locator('.wn-stage')
/** 表示中の本文。測定用の .wn-measure を掴まないよう、クラスで直接指す */
const body = (page: Page) => page.locator('.wn-body')
/** 今のページで新しく出た分だけ。続きを流したあとは、読み終えた行が .wn-body に残る */
const pageText = (page: Page) => page.locator('.wn-page-text')
const speaker = (page: Page) => page.locator('.wn-speaker')
/** 手前に出ている背景レイヤ。data-bg に @bg の引数が入る */
const bgLayer = (page: Page) => page.locator('.wn-bg-in')

/** 出ている立ち絵を `id:表情:位置` の並びで取る */
const readSprites = (page: Page) =>
  page.locator('.wn-sprite').evaluateAll((els) =>
    els.map((el) => {
      const pos = /wn-sprite-(\w+)/.exec(el.className)?.[1] ?? '?'
      return `${el.getAttribute('data-sprite')}:${el.getAttribute('data-expr')}:${pos}`
    }),
  )

const phase = (page: Page) => stage(page).getAttribute('data-phase')

/** ステージのどこでもよいが、メッセージ枠を避けて上部を押す。
    縦持ちでも枠の外に当たるよう、絶対座標ではなくステージ幅に対する比で指す */
const tap = async (page: Page) => {
  const box = (await stage(page).boundingBox())!
  await stage(page).click({ position: { x: box.width * 0.5, y: box.height * 0.15 } })
}

async function startReading(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-messagebox')
}

/** 文字送り中なら打ち切り、クリック待ちか終端になるまで待つ */
async function settle(page: Page) {
  // 見てから押すまでに文字送りが終わると、そのクリックで次の本文へ進んでしまう。
  // 判定とクリックをページの中で同時に行う
  await stage(page).evaluate((el: HTMLElement) => {
    if (el.dataset.phase === 'typing') el.click()
  })
  await expect(stage(page)).toHaveAttribute('data-phase', /waiting|ended/)
}

/**
 * クリック待ちから次へ進め、クリックが効いて次に移ったことを確かめる。
 * 数文字の本文は見に行く前に出きって再び waiting になるので、本文が替わったことでも認める
 */
async function tapNext(page: Page) {
  const before = await body(page).textContent()
  await tap(page)
  await expect(async () => {
    const moved = (await phase(page)) !== 'waiting' || (await body(page).textContent()) !== before
    expect(moved).toBe(true)
  }).toPass({ timeout: 5000 })
}

/** 回想の画面効果がかかっているか */
const flashbackOn = (page: Page) =>
  page.locator('.wn-scene').evaluate((el) => el.classList.contains('wn-flashback'))

type Block = {
  body: string
  speaker: string | null
  bg: string | null
  sprites: string[]
  flashback: boolean
}

/** 台本を終端まで読み進め、通過した本文ブロックを記録する */
async function readAll(page: Page): Promise<Block[]> {
  // 台本の @wait と @bg の尺だけで10秒を超える。遅いマシンでは既定の30秒に収まらない
  test.setTimeout(60_000)
  const blocks: Block[] = []
  while (blocks.length < TOTAL_BLOCKS + 5) {
    await settle(page)
    if ((await phase(page)) === 'ended') break
    blocks.push({
      body: (await body(page).textContent()) ?? '',
      speaker: (await speaker(page).count()) ? await speaker(page).textContent() : null,
      bg: (await bgLayer(page).count()) ? await bgLayer(page).getAttribute('data-bg') : null,
      sprites: await readSprites(page),
      flashback: await flashbackOn(page),
    })
    await tapNext(page)
  }
  return blocks
}

test('タイトル画面に @title の文字列が出る', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.wn-title h1')).toHaveText('消えた一篇')
})

test('台本が最後まで通しで読める', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await startReading(page)
  const blocks = await readAll(page)

  expect(blocks[0].body).toBe(FIRST_BODY)
  expect(blocks.at(-1)?.body).toBe(LAST_BODY)
  expect(blocks).toHaveLength(TOTAL_BLOCKS)
  expect(errors).toEqual([])
})

test('ネームプレートは話者と主人公で出し分けられる', async ({ page }) => {
  await startReading(page)
  const blocks = await readAll(page)

  // `>ミカ` の行は話者名が出る
  expect(blocks.some((b) => b.speaker === 'ミカ')).toBe(true)
  // 話者なしの「…」は @protagonist の名前が出る
  expect(blocks.some((b) => b.speaker === 'ハル' && b.body.startsWith('「'))).toBe(true)
  // 地の文はネームプレートを出さない
  expect(blocks.some((b) => b.speaker === null && !b.body.startsWith('「'))).toBe(true)
})

test('文字送りは1文字ずつ進み、クリックで全文表示になって止まる', async ({ page }) => {
  await startReading(page)

  // 1文字 40ms なので FIRST_BODY は約 840ms で打ち終わる。
  // 計測に使う時間はその予算を大きく下回らせる（超えると tap が「打ち切り」ではなく
  // 「次のブロックへ送る」クリックになり、掴む本文がずれる）
  const samples: string[] = []
  for (let i = 0; i < 3; i++) {
    samples.push((await body(page).textContent()) ?? '')
    await page.waitForTimeout(60)
  }
  expect(samples.at(-1)!.length).toBeGreaterThan(samples[0].length)
  expect(samples.at(-1)!.length).toBeLessThan(FIRST_BODY.length)

  // クリックすると全文が出て、そこで止まる（次に進まない）
  // ここが typing でなければ以降の前提が崩れるので、先に明示して落とす
  expect(await phase(page)).toBe('typing')
  await tap(page)
  await expect(stage(page)).toHaveAttribute('data-phase', 'waiting')
  await expect(body(page)).toHaveText(FIRST_BODY)
  await page.waitForTimeout(200)
  await expect(body(page)).toHaveText(FIRST_BODY)

  // もう一度クリックすると次へ
  await tap(page)
  await expect(body(page)).not.toHaveText(FIRST_BODY)
})

test('背景は台本の @bg どおりに切り替わる', async ({ page }) => {
  await startReading(page)
  const blocks = await readAll(page)

  // 同じ背景が続く区間を畳んで、切り替わった順に並べる
  const order = blocks.map((b) => b.bg).filter((bg, i, all) => bg !== all[i - 1])
  expect(order).toEqual([
    'clubroom_day',      // 部室・放課後（部室・違和感 は @bg を持たないので持ち越し）
    'corridor_evening',  // 廊下
    'clubroom_day',      // 回想・昨日の部室
    'rooftop_door',      // 屋上前
    'black',             // 引き
  ])
})

test('立ち絵は @show / @hide どおりに出入りする', async ({ page }) => {
  const warnings: string[] = []
  page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()))

  await startReading(page)
  const blocks = await readAll(page)

  // 同じ並びが続く区間を畳んで、変わった順に並べる
  const order = blocks
    .map((b) => b.sprites.join(' + '))
    .filter((s, i, all) => s !== all[i - 1])

  expect(order[0]).toBe('')                                  // 冒頭はまだ誰も出ていない
  expect(order[1]).toBe('mika:normal:center')                // @show mika normal pos:center
  expect(order).toContain('mika:smile:center')               // @show mika smile は位置を維持
  // トオルの登場と同時にミカが左へ寄る
  expect(order).toContain('mika:smile:left + tooru:normal:right')
  expect(order.at(-1)).toBe('')                              // 「引き」の @hide *
  // @hide * で空に戻ったあと、回想で再び出る
  expect(order.filter((s) => s === '').length).toBeGreaterThan(1)
  expect(order.filter((s) => s === 'mika:normal:center').length).toBeGreaterThan(1)

  // 素材の欠落は console.warn になる。ダミー素材が揃っている限り出ない
  expect(warnings).toEqual([])
})

test('@flashback on / off の区間だけ回想の画面効果がかかる', async ({ page }) => {
  await startReading(page)
  const blocks = await readAll(page)

  const on = blocks.flatMap((b, i) => (b.flashback ? [i] : []))
  expect(on.length).toBeGreaterThan(0)
  // 効果がかかる区間は1つながり（@flashback on … off が1組だけ）
  expect(on.at(-1)! - on[0]).toBe(on.length - 1)
  // 台本の「回想・昨日の部室」だけが対象。前後のブロックは素のまま
  expect(blocks[on[0] - 1].flashback).toBe(false)
  expect(blocks[on.at(-1)! + 1].flashback).toBe(false)
  // 回想は背景を持ち越した clubroom_day で起きる
  expect(blocks[on[0]].bg).toBe('clubroom_day')
})

test('音声はタイトル画面のクリックで解禁され、台本の素材が読み込める', async ({ page }) => {
  const warnings: string[] = []
  page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()))

  await page.addInitScript(() => {
    window.__audioContexts = 0
    window.__decodedAudio = 0
    const Original = window.AudioContext
    window.AudioContext = class extends Original {
      constructor(options?: AudioContextOptions) {
        super(options)
        window.__audioContexts = (window.__audioContexts ?? 0) + 1
      }
    }
    const decode = Original.prototype.decodeAudioData
    Original.prototype.decodeAudioData = function (this: BaseAudioContext, data: ArrayBuffer) {
      window.__decodedAudio = (window.__decodedAudio ?? 0) + 1
      return decode.call(this, data)
    }
  })

  await page.goto('/')
  // タイトル画面を出しただけでは AudioContext を作らない
  expect(await page.evaluate(() => window.__audioContexts)).toBe(0)

  await page.getByRole('button', { name: 'はじめから' }).click()
  expect(await page.evaluate(() => window.__audioContexts)).toBe(1)

  // 通しで読んでも、BGM / SE の読み込みが1つも失敗しない
  // （失敗すると audio.ts が console.warn する）
  const blocks = await readAll(page)
  expect(blocks).toHaveLength(TOTAL_BLOCKS)
  expect(warnings).toEqual([])
  // 台本には BGM 3種と SE 4種が出てくる。バッファは名前ごとに1回だけデコードされる
  expect(await page.evaluate(() => window.__decodedAudio)).toBe(7)
})

test('演出中のクリックは待ちを打ち切るだけで、本文は飛ばさない', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'はじめから' }).click()

  // 冒頭の @bg clubroom_day fade:600 の最中。まだ本文は出ていない
  await expect(stage(page)).toHaveAttribute('data-phase', 'performing')
  await expect(bgLayer(page)).toHaveAttribute('data-bg', 'clubroom_day')
  await expect(bgLayer(page)).toHaveCSS('animation-duration', '0.6s')
  await expect(page.locator('.wn-messagebox')).toHaveCount(0)

  // 打ち切られても飛ばされないので、出てくるのは1つ目の本文。
  // 「打ち切る」こと自体の時間的な検証は core のテストが持っている
  // （tests/core/steps.test.ts の「演出中のクリック」）
  await tap(page)
  await settle(page)
  await expect(body(page)).toHaveText(FIRST_BODY)
})

/** localStorage のシステムデータ。まだ書き出されていなければ null */
const systemData = (page: Page) =>
  page.evaluate(() => {
    const raw = localStorage.getItem('wn:kieta-ippen:system')
    return raw ? (JSON.parse(raw) as { read: string[] }) : null
  })

/** 本文を n ブロック表示する。最後のブロックはクリックせずクリック待ちのまま残す */
async function readBlocks(page: Page, n: number) {
  for (let i = 0; i < n; i++) {
    await settle(page)
    if (i === n - 1) break
    await tapNext(page)
  }
}

test('既読はセーブ操作なしに記録され、リロードしても残る', async ({ page }) => {
  await startReading(page)
  await readBlocks(page, 3)

  // セーブ操作は一度もしていない。それでも離脱時に書き出される
  await page.reload()
  const first = await systemData(page)
  expect(first?.read).toHaveLength(3)

  // 続きを読むと、前回の分を保ったまま伸びる
  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-messagebox')
  await readBlocks(page, 5)
  await page.reload()

  const second = await systemData(page)
  expect(second?.read).toHaveLength(5)
  expect(second!.read.slice(0, 3)).toEqual(first!.read)
})

/** drafts/sample-short.wn の第1シーンの本文ブロック数 */
const SCENE1_BLOCKS = 16

test('バックログは演出の途中でも開け、シーンをまたいで遡れる', async ({ page }) => {
  const history = page.getByRole('button', { name: '履歴' })

  await page.goto('/')
  await page.getByRole('button', { name: 'はじめから' }).click()

  // 冒頭の @bg のフェード中でもボタンは出ている。押すと最初の本文を出し切ってから開く
  await expect(stage(page)).toHaveAttribute('data-phase', 'performing')
  await expect(history).toBeVisible()
  await history.click()
  await expect(page.locator('.wn-backlog-item')).toHaveText([FIRST_BODY])
  await page.getByRole('button', { name: '閉じる' }).click()

  // シーン境界をまたぐところまで読む
  const seen: string[] = []
  for (let i = 0; i < SCENE1_BLOCKS + 1; i++) {
    await settle(page)
    seen.push((await body(page).textContent()) ?? '')
    if (i === SCENE1_BLOCKS) break
    await tapNext(page)
  }
  const current = seen.at(-1)!

  await expect(history).toBeVisible()
  await history.click()

  // 表示済みの本文が、シーンをまたいで並ぶ
  const items = page.locator('.wn-backlog-item')
  await expect(items).toHaveCount(seen.length)
  // 各行はネームプレートの名前を先頭に持つので、本文を含むことだけを見る
  const texts = await items.allTextContents()
  for (const [n, expected] of seen.entries()) expect(texts[n]).toContain(expected)
  expect(texts[0]).toContain(FIRST_BODY)
  expect(texts.at(-1)).toContain(current)
  // 読み返したいのは直前の文なので、開いた時点で一番下（最新）が見えている
  await expect(items.last()).toBeInViewport()
  await expect(items.first()).not.toBeInViewport()

  // 閉じると元の位置のまま。読み返しは進行位置を動かさない
  await page.getByRole('button', { name: '閉じる' }).click()
  await expect(page.locator('.wn-overlay')).toHaveCount(0)
  await expect(body(page)).toHaveText(current)
  await tap(page)
  await settle(page)
  await expect(body(page)).not.toHaveText(current)
})

/** セーブ/ロードのスロット。並びは runtime.saveSlots（auto, 1, 2, 3） */
const slot = (page: Page, n: number) => page.locator('.wn-slot').nth(n)

test('セーブした画面が、リロードをまたいで「つづきから」で再現される', async ({ page }) => {
  await startReading(page)

  // シーン境界をまたぐところまで読む。背景と立ち絵の持ち越しごと復元されることを見る
  for (let i = 0; i < SCENE1_BLOCKS; i++) {
    await settle(page)
    await tapNext(page)
  }
  await settle(page)

  const saved = {
    body: await body(page).textContent(),
    bg: await bgLayer(page).getAttribute('data-bg'),
    sprites: await readSprites(page),
  }
  expect(saved.sprites.length).toBeGreaterThan(0)

  await page.getByRole('button', { name: 'セーブ' }).click()
  await slot(page, 1).click()
  await expect(page.locator('.wn-overlay')).toHaveCount(0)

  await page.reload()
  await page.getByRole('button', { name: 'つづきから' }).click()
  await slot(page, 1).click()
  await settle(page)

  expect(await body(page).textContent()).toBe(saved.body)
  expect(await bgLayer(page).getAttribute('data-bg')).toBe(saved.bg)
  expect(await readSprites(page)).toEqual(saved.sprites)

  // リプレイは現在シーンの入口から走る。セーブ位置はそのシーンの先頭ブロックなので、
  // バックログはそこまでの1件だけになる（前のシーンの分は遡れない）
  await page.getByRole('button', { name: '履歴' }).click()
  await expect(page.locator('.wn-backlog-item')).toHaveCount(1)
})

test('オートセーブはクリック待ちに到達するたびに打たれる', async ({ page }) => {
  await startReading(page)
  await settle(page)

  const auto = await page.evaluate(() => localStorage.getItem('wn:kieta-ippen:save:auto'))
  expect(auto).not.toBeNull()
  expect(JSON.parse(auto!)).toMatchObject({ scene: '部室・放課後', index: 0 })
})

test('台本に存在しないシーンのセーブは、黙って飛ばずに失敗として出る', async ({ page }) => {
  const dialogs: string[] = []
  page.on('dialog', (d) => { dialogs.push(d.message()); void d.dismiss() })

  await page.goto('/')
  await page.evaluate(() => {
    localStorage.setItem('wn:kieta-ippen:save:2', JSON.stringify({
      scene: '消えたシーン',
      index: 0,
      snapshot: { bg: null, bgm: null, sprites: [], speed: 'normal', flashback: false, vars: {} },
      savedAt: Date.now(),
      preview: '…',
    }))
  })
  await page.reload()

  await page.getByRole('button', { name: 'つづきから' }).click()
  await slot(page, 2).click()

  await expect(async () => expect(dialogs).toHaveLength(1)).toPass({ timeout: 5000 })
  expect(dialogs[0]).toContain('消えたシーン')
  // タイトル画面に戻る。別の位置から始まったりしない
  await expect(page.locator('.wn-title')).toBeVisible()
})

/** 台本の最初の `@speed slow` が効く本文までのブロック数（シーン2の3つ目） */
const BLOCKS_TO_SPEED_SLOW = SCENE1_BLOCKS + 3

test('一括表示にすると @speed の区間でも文字が流れず、設定はリロードをまたぐ', async ({ page }) => {
  // data-phase の変化を残す。typing が1度も出ないことで「流れていない」を示す
  await page.addInitScript(() => {
    window.__phases = []
    const attach = () => {
      const el = document.querySelector('.wn-stage')
      if (!el) { requestAnimationFrame(attach); return }
      const record = () => {
        const p = el.getAttribute('data-phase')
        if (p) window.__phases!.push(p)
      }
      record()
      new MutationObserver(record).observe(el, { attributes: true, attributeFilter: ['data-phase'] })
    }
    requestAnimationFrame(attach)
  })

  await page.goto('/')
  await page.getByRole('button', { name: '設定' }).click()
  await page.getByRole('button', { name: '一括表示' }).click()

  // 一括表示のあいだは @speed ごと無視されるので、速さの選択肢を出す意味がない
  await expect(page.getByRole('button', { name: '普通', exact: true })).toBeDisabled()

  await page.getByRole('button', { name: '閉じる' }).click()
  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-messagebox')

  // 一括表示では data-phase が waiting のまま変わらない（文字送りの区間が無い）ので、
  // 進んだことは本文の変化で待ち合わせる
  for (let i = 0; i < BLOCKS_TO_SPEED_SLOW; i++) {
    const before = (await body(page).textContent()) ?? ''
    await tap(page)
    await expect(body(page)).not.toHaveText(before)
  }

  const phases = await page.evaluate(() => window.__phases ?? [])
  expect(phases).toContain('waiting')
  expect(phases).not.toContain('typing')

  // リロードしても残る（設定は変更のたびに書き出される）
  await page.reload()
  await page.getByRole('button', { name: '設定' }).click()
  await expect(page.getByRole('button', { name: '一括表示' })).toHaveClass(/is-on/)
})

test('枠に収まらない本文はページに分かれ、文字を落とさずに送られる', async ({ page }) => {
  await page.goto('/')
  // 台本を書き換えずにページ送りを踏むため、文字を大きくして枠に収まらなくする。
  // .wn-body と .wn-measure の両方が .wn-messagebox の font-size を継承する
  await page.addStyleTag({ content: '.wn-messagebox { font-size: 5cqw !important; }' })
  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-messagebox')

  const indicator = page.locator('.wn-page')
  const pages: string[] = []
  for (;;) {
    await settle(page)
    pages.push((await pageText(page).textContent()) ?? '')
    const [current, total] = (await indicator.textContent())!.split('/').map((s) => Number(s))
    if (current === total) break
    await tap(page)
    await expect(indicator).toHaveText(`${current + 1} / ${total}`)
  }

  expect(pages.length).toBeGreaterThan(1)
  // 続きは流して出すので、読み終えた行も枠に残っている
  expect(await body(page).textContent()).toBe(FIRST_BODY)
  // ページの継ぎ目で文字が落ちても重複してもいけない
  expect(pages.join('')).toBe(FIRST_BODY)

  // 最終ページのクリックで次の本文に進む
  await tap(page)
  await settle(page)
  expect(await pageText(page).textContent()).not.toBe(pages.at(-1))
})

test('開発用の ?scene=&index= で途中から始められる', async ({ page }) => {
  await page.goto('/?scene=' + encodeURIComponent('屋上前') + '&index=2')
  await page.getByRole('button', { name: 'はじめから' }).click()
  await settle(page)

  expect(await body(page).textContent()).toBe('「じゃあ確認すれば──」')
  // セーブの復元と同じ経路を通るので、シーン入口からのリプレイで演出が効いている
  await expect(bgLayer(page)).toHaveAttribute('data-bg', 'rooftop_door')
  expect(await readSprites(page)).not.toEqual([])
})

test('fade を省いた @bg は、後続の @flashback の尺でフェードし直さない', async ({ page }) => {
  // 廊下の最終ブロックから、通常再生で「@bg clubroom_day」（fade なし）→「@flashback on」へ進む。
  // リプレイで背景を切り替えると再現しないので、切り替えはクリックで通常再生させる
  await page.goto('/?scene=' + encodeURIComponent('廊下') + '&index=9')
  await page.getByRole('button', { name: 'はじめから' }).click()
  await settle(page)
  expect(await body(page).textContent()).toBe('なのに、内容が一行も出てこない。')

  await tap(page)
  await settle(page)
  expect(await body(page).textContent()).toBe('──昨日。')
  await expect(bgLayer(page)).toHaveAttribute('data-bg', 'clubroom_day')
  // 背景の CSS animation は、途中で duration が変わると終わったフェードをやり直す
  expect(await bgLayer(page).evaluate((el) => el.style.animationDuration)).toBe('0ms')
})

test('存在しないシーンを指定したら、黙って先頭から始めずに失敗として出る', async ({ page }) => {
  const dialogs: string[] = []
  page.on('dialog', (d) => { dialogs.push(d.message()); void d.dismiss() })

  await page.goto('/?scene=' + encodeURIComponent('無いシーン'))
  await page.getByRole('button', { name: 'はじめから' }).click()

  await expect(async () => expect(dialogs).toHaveLength(1)).toPass({ timeout: 5000 })
  expect(dialogs[0]).toContain('無いシーン')
  await expect(page.locator('.wn-title')).toBeVisible()
})

test('横持ちはステージが 16:9、縦持ちはビューポート全体を使う', async ({ page }) => {
  await page.goto('/')

  // 横長: ステージが 16:9 でレターボックスされる
  await page.setViewportSize({ width: 1600, height: 500 })
  const wide = (await stage(page).boundingBox())!
  expect(wide.width / wide.height).toBeCloseTo(16 / 9, 2)

  // 縦長: レターボックスをやめ、ビューポート全体をステージにする
  await page.setViewportSize({ width: 900, height: 1400 })
  const tall = (await stage(page).boundingBox())!
  expect(tall.width).toBeCloseTo(900, 0)
  expect(tall.height).toBeCloseTo(1400, 0)
})

/** 計算後のスタイルを数値で取る。'33.28px' → 33.28 */
const cssPx = (loc: Locator, prop: string) =>
  loc.evaluate((el, p) => parseFloat(getComputedStyle(el).getPropertyValue(p)), prop)

/**
 * 寸法は基準解像度に対する比で決まる。1280 幅なら本文は 2.6% = 33.28px。
 * 倍率変数（--wn-u）を入れても横持ちの見た目が変わらないことを、この数字で押さえる。
 */
test('横持ちの寸法はステージ幅に対する比で決まる', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  // .wn-speaker は本文ブロックに話者がいないと出ない。FIRST_BODY は地の文なので、
  // 話者（トオル）がいる屋上前シーンの3ブロック目から始める
  await page.goto('/?scene=' + encodeURIComponent('屋上前') + '&index=2')

  expect(await cssPx(page.locator('.wn-title h1'), 'font-size')).toBeCloseTo(76.8, 1)
  expect(await cssPx(page.locator('.wn-title .wn-button').first(), 'font-size')).toBeCloseTo(30.72, 1)

  await page.getByRole('button', { name: '設定' }).click()
  expect(await cssPx(page.locator('.wn-panel'), 'width')).toBeCloseTo(1024, 0)
  expect(await cssPx(page.locator('.wn-panel'), 'font-size')).toBeCloseTo(28.16, 1)
  await page.getByRole('button', { name: '閉じる' }).click()

  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-messagebox')
  expect(await cssPx(page.locator('.wn-messagebox'), 'font-size')).toBeCloseTo(33.28, 1)
  expect(await cssPx(page.locator('.wn-body'), 'height')).toBeCloseTo(192, 0)
  expect(await cssPx(page.locator('.wn-speaker'), 'font-size')).toBeCloseTo(28.16, 1)

  // .wn-body と .wn-measure は同じ幅でなければならない（片方だけ直すとページ測定がずれる）
  const bodyWidth = await cssPx(page.locator('.wn-body'), 'width')
  expect(await cssPx(page.locator('.wn-measure'), 'width')).toBeCloseTo(bodyWidth, 1)
})

/**
 * 立ち絵の高さは「場面」の 88%。横持ちでは場面＝ステージなので現状と同じ値になるが、
 * 縦持ちで場面が上半分になったときに巨大化しないための基準はここにある。
 */
test('立ち絵の高さは場面の 88%', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/?scene=' + encodeURIComponent('屋上前') + '&index=2')
  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-sprite')

  const scene = (await page.locator('.wn-scene').boundingBox())!
  const sprite = (await page.locator('.wn-sprite').first().boundingBox())!
  expect(sprite.height).toBeCloseTo(scene.height * 0.88, 0)
})

/** iPhone 14 相当。設計ドキュメントの表と同じ数字を検証する */
test('縦持ちは上下 50:50 に分割され、下は全部が本文枠になる', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-messagebox')

  const st = (await stage(page).boundingBox())!
  expect(st.width).toBeCloseTo(390, 0)
  expect(st.height).toBeCloseTo(844, 0)

  // 場面は画面高の 50%。16:9 ではない（背景は cover で左右が切れる）
  const scene = (await page.locator('.wn-scene').boundingBox())!
  expect(scene.width).toBeCloseTo(390, 0)
  expect(scene.height).toBeCloseTo(422, 0)

  // 場面の下は黒を残さず、全部を本文枠の領域が使う
  const area = (await page.locator('.wn-msg-area').boundingBox())!
  expect(area.y).toBeCloseTo(scene.y + scene.height, 0)
  expect(area.height).toBeCloseTo(844 - 422, 0)

  // 文字は横持ち相当まで拡大される（係数 2.6 × 倍率 1.7）
  expect(await cssPx(page.locator('.wn-messagebox'), 'font-size')).toBeCloseTo(390 * 0.026 * 1.7, 1)
  // 測定用の要素は本文と同じ幅でなければならない
  const bodyWidth = await cssPx(page.locator('.wn-body'), 'width')
  expect(await cssPx(page.locator('.wn-measure'), 'width')).toBeCloseTo(bodyWidth, 1)
  // 本文は枠の残り全部を使う（横持ちの固定高ではない）
  expect(await cssPx(page.locator('.wn-body'), 'height')).toBeGreaterThan(200)
})

test('縦持ちのタイトル画面は左右に余白があり、11文字の題名が1行に収まる', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const title = page.locator('.wn-title h1')
  const lines = (text: string) =>
    title.evaluate((el, t) => {
      el.textContent = t
      const range = document.createRange()
      range.selectNodeContents(el)
      return [...range.getClientRects()].map((r) => ({ left: r.left, right: r.right }))
    }, text)

  const one = await lines('港の時計が鳴るまで何時')
  expect(one).toHaveLength(1)

  // 1行に収まらない題名は、最後の1文字だけを落とさず、行の長さをそろえる
  const two = await lines('港の時計が鳴るまでは帰らない')
  expect(two).toHaveLength(2)
  const width = (r: { left: number; right: number }) => r.right - r.left
  expect(width(two[1])).toBeGreaterThan(width(two[0]) * 0.5)

  const tops = new Set<number>()
  for (const r of [...one, ...two]) {
    expect(r.left).toBeGreaterThanOrEqual(16)
    expect(r.right).toBeLessThanOrEqual(390 - 16)
  }
  for (const button of await page.locator('.wn-title-buttons button').all()) {
    const box = (await button.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(16)
    expect(box.x + box.width).toBeLessThanOrEqual(390 - 16)
    tops.add(Math.round(box.y))
  }
  expect(tops.size).toBe(1)
})

test('縦持ちでも立ち絵は場面の 88% に収まる', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?scene=' + encodeURIComponent('屋上前') + '&index=2')
  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-sprite')

  const scene = (await page.locator('.wn-scene').boundingBox())!
  const sprite = (await page.locator('.wn-sprite').first().boundingBox())!
  expect(sprite.height).toBeCloseTo(scene.height * 0.88, 0)
  // 場面からはみ出さない
  expect(sprite.height).toBeLessThan(scene.height)
})

/**
 * 回転で枠の形が変わると、収まっていた文字が overflow で隠れて読めなくなる。
 * クリック待ちの瞬間に、読んでいたページの先頭から割り直す。
 *
 * 本文の一致だけでは「割り直しが実際に起きたか」を判定できない。
 * CSS の overflow は視覚的にクリップするだけで DOM のテキストは消えないため、
 * 割り直しをサボって既存のページ境界をそのまま辿っても、本文の連続性チェックは
 * 素通りしてしまう（実測済み: 何も実装しなくても本文一致の assert は通った）。
 * そこで縦持ちと横持ちに極端に異なる font-size を当て、割り直しが起きたことを
 * 総ページ数（分母）の変化で検出する。割り直しが走らなければ分母は据え置きのまま
 * 変わらない。
 */
test('本文の途中で画面を回すと、読んでいた位置からページを割り直す', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  // 縦持ちは1行に収まる大きさ、横持ちはさらに大きくして総ページ数を増やす
  await page.addStyleTag({ content: `
    .wn-messagebox { font-size: 14cqw !important; }
    @media (orientation: landscape) { .wn-messagebox { font-size: 26cqw !important; } }
  ` })
  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-messagebox')
  await settle(page)

  const indicator = page.locator('.wn-page')
  // 縦持ちで複数ページに割れていること（割れていなければ font-size を上げる）
  await expect(indicator).toHaveText(/1 \/ [2-9]/)

  await tap(page)
  await settle(page)
  await expect(indicator).toHaveText(/2 \/ \d+/)
  const [, totalBefore] = (await indicator.textContent())!.split('/').map(Number)
  const before = (await pageText(page).textContent())!

  // 横持ちに回す
  await page.setViewportSize({ width: 844, height: 390 })
  await settle(page)

  // 割り直しが実際に起きたことを、総ページ数の変化で確認する。
  // 再測定中も phase は waiting のままなので settle() では待てない。
  // 割り直しが走らなければ分母は据え置きのままで、ここがタイムアウトする
  await expect
    .poll(async () => (await indicator.textContent())!.split('/').map(Number)[1])
    .not.toBe(totalBefore)
  // ページ番号は戻らない（通し番号のまま）
  await expect(indicator).toHaveText(/2 \/ \d+/)
  // 読んでいた位置が新しいページの先頭に来る。どちらかがもう一方の先頭一致になる
  const after = (await pageText(page).textContent())!
  expect(after.startsWith(before) || before.startsWith(after)).toBe(true)

  // 割り直しても本文は落ちない。最後まで送ると全文が揃う
  const rest: string[] = [after]
  for (;;) {
    const [current, total] = (await indicator.textContent())!.split('/').map(Number)
    if (current === total) break
    await tap(page)
    await expect(indicator).toHaveText(`${current + 1} / ${total}`)
    await settle(page)
    rest.push((await pageText(page).textContent())!)
  }
  expect(FIRST_BODY.endsWith(rest.join(''))).toBe(true)
  // 空のページが出ないこと。読み終えた分を差し引かずに測ると、割り位置が本文の
  // 長さを追い越して末尾に空ページが生える
  expect(rest.every((t) => t.length > 0)).toBe(true)
})

/**
 * 回転は文字送りの最中にも届く。割り直してよいのはクリック待ちだけなので、
 * 届いた要求をその場で捨てると、次に待ちへ来ても測り直さない。その本文ブロックの
 * 残りは古い区切りのまま進み、狭くなった枠では末尾が overflow で隠れたままになる。
 *
 * 見るのは「読者がクリックを挟まずに分母が変わること」。要求が捨てられていれば
 * 分母は据え置きのままで、poll がタイムアウトする。
 */
test('文字送りの最中に画面を回しても、次のクリック待ちで割り直される', async ({ page }) => {
  // 文字送りを遅くして、回しているあいだ typing のままでいられる幅を作る
  await page.addInitScript(() => {
    localStorage.setItem('wn:kieta-ippen:system', JSON.stringify({ settings: { textSpeed: 'slow' } }))
  })
  await page.setViewportSize({ width: 390, height: 844 })
  // 本文の長いブロックから始める。冒頭の短い本文では回す前に文字送りが終わる
  await page.goto('/?scene=' + encodeURIComponent('廊下') + '&index=0')
  // 縦持ちと横持ちで極端に文字の大きさを変え、割り直しを分母の変化で検出する
  await page.addStyleTag({ content: `
    .wn-messagebox { font-size: 14cqw !important; }
    @media (orientation: landscape) { .wn-messagebox { font-size: 26cqw !important; } }
  ` })
  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-messagebox')

  const indicator = page.locator('.wn-page')
  await expect(indicator).toHaveText(/1 \/ [2-9]/)
  const [, totalBefore] = (await indicator.textContent())!.split('/').map(Number)

  // settle() を挟まない。文字送りが続いているあいだに回す
  expect(await phase(page)).toBe('typing')
  await page.setViewportSize({ width: 844, height: 390 })
  // 回した時点でまだ文字送り中だったこと。waiting まで進んでいたなら
  // 従来の経路を通っただけで、この検証は空振りになる
  expect(await phase(page)).toBe('typing')

  // クリックを挟まずに分母が変わる
  await expect
    .poll(async () => (await indicator.textContent())!.split('/').map(Number)[1])
    .not.toBe(totalBefore)
  // 読んでいたページの先頭は動かず、ページ番号も戻らない
  await expect(indicator).toHaveText(/1 \/ \d+/)
  await expect(stage(page)).toHaveAttribute('data-phase', 'waiting')
})

test('長い本文は文か読点の切れ目で分かれ、続きは読み終えた行を残して上へ流れる', async ({ page }) => {
  await page.goto('/?scene=' + encodeURIComponent('廊下') + '&index=0')
  // 1行が14文字ほど、2行の枠にして、続きを何度か出させる
  await page.addStyleTag({ content: `
    .wn-messagebox { font-size: 4cqw !important; }
    .wn-body, .wn-measure { width: 58cqw; right: auto !important; }
    .wn-body { height: 15cqw !important; }
  ` })
  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-messagebox')
  await settle(page)
  const indicator = page.locator('.wn-page')
  await expect(indicator).toHaveText(/1 \/ [2-9]/)
  const total = Number((await indicator.textContent())!.split('/')[1])

  const pages: string[] = []
  for (let n = 1; ; n++) {
    await expect(indicator).toHaveText(`${n} / ${total}`)
    await settle(page)
    pages.push((await pageText(page).textContent())!)
    // 出した分は全部枠の中に見えていて、2ページ目からは読み終えた最後の行が一番上に残る
    const seen = await page.evaluate(() => {
      const box = document.querySelector('.wn-body')!.getBoundingClientRect()
      const line = parseFloat(getComputedStyle(document.querySelector('.wn-body')!).lineHeight)
      const mid = (r: DOMRect) => Math.floor((r.top + r.height / 2 - box.top) / line)
      const now = [...document.querySelector('.wn-page-text')!.getClientRects()].map(mid)
      const read = document.querySelector('.wn-roll')!.firstChild!
      const range = document.createRange()
      range.selectNodeContents(read)
      const old = read instanceof Text ? [...range.getClientRects()].at(-1) : undefined
      // 読み終えた行の中心が、枠の1行目の中心から何 px ずれているか
      const shift = old ? old.top + old.height / 2 - (box.top + line / 2) : null
      return { first: Math.min(...now), last: Math.max(...now), shift, rows: Math.floor(box.height / line) }
    })
    expect(seen.first).toBeGreaterThanOrEqual(0)
    expect(seen.last).toBeLessThan(seen.rows)
    if (n > 1) {
      expect(seen.shift).not.toBeNull()
      // 文字の高さの丸めで 1px 近くずれるので、その分は許す（1行は約 90px）
      expect(Math.abs(seen.shift!)).toBeLessThan(3)
    }
    if (n === total) break
    expect(pages.at(-1)).toMatch(/[。！？、][」』）]*$/)
    await tapNext(page)
  }
  await expect(body(page)).toHaveText(pages.join(''))
})

test('長い本文の途中で枠の高さが変わっても、続きの位置は動かない', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  await page.goto('/')
  // 3行ほどしか入らない大きさにして、必ず続きを出させる
  await page.addStyleTag({ content: '.wn-messagebox { font-size: 13cqw !important; }' })
  await page.getByRole('button', { name: 'はじめから' }).click()
  await page.waitForSelector('.wn-messagebox')
  await settle(page)
  await expect(page.locator('.wn-page')).toHaveText(/1 \/ [2-9]/)
  await tapNext(page)
  await settle(page)
  await expect(page.locator('.wn-page')).toHaveText(/2 \/ /)
  const roll = page.locator('.wn-roll')
  const before = await roll.evaluate((el) => el.style.transform)
  expect(before).toContain('translateY')

  // URL バーの伸縮を模す。向きは変わらないので、ページは割り直されない
  await page.setViewportSize({ width: 390, height: 960 })
  // 履歴を開閉して描き直させる
  await page.getByRole('button', { name: '履歴' }).click()
  await page.getByRole('button', { name: '閉じる' }).click()
  expect(await roll.evaluate((el) => el.style.transform)).toBe(before)
})

test('他の修飾キーと一緒に押した Ctrl ではスキップしない', async ({ page }) => {
  await startReading(page)
  const skip = page.getByRole('button', { name: 'スキップ' })
  for (const key of ['Shift', 'Alt', 'Meta']) {
    await page.keyboard.down(key)
    await page.keyboard.down('Control')
    await page.waitForTimeout(350)
    await expect(skip).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.up('Control')
    await page.keyboard.up(key)
  }
})

for (const size of [{ width: 1280, height: 720 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`操作ボタンは文字送り中も枠の右上に出ていて、本文と名札に重ならない（${size.width}x${size.height}）`, async ({ page }) => {
    await page.setViewportSize(size)
    await startReading(page)
    await expect(stage(page)).toHaveAttribute('data-phase', 'typing')
    const box = (await page.locator('.wn-messagebox').boundingBox())!
    const text = (await body(page).boundingBox())!
    for (const name of ['スキップ', '履歴', 'セーブ', 'ロード', '設定']) {
      const button = (await page.getByRole('button', { name }).boundingBox())!
      // 枠の上の縁にまたがり、枠の右半分に収まる
      expect(button.y).toBeLessThan(box.y)
      expect(button.y + button.height).toBeGreaterThan(box.y)
      expect(button.y + button.height).toBeLessThanOrEqual(text.y + 0.5)
      expect(button.x).toBeGreaterThan(size.width / 3)
      expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width + 0.5)
      expect(button.width).toBeGreaterThanOrEqual(size.width < 900 ? 34 : 30)
    }
    // 名札が長くてもボタンの下に潜らない
    while ((await speaker(page).count()) === 0) {
      await settle(page)
      await tap(page)
      await page.waitForTimeout(200)
    }
    await speaker(page).evaluate((el) => { el.textContent = 'とても長い名前の登場人物'.repeat(4) })
    const plate = (await speaker(page).boundingBox())!
    const first = (await page.getByRole('button', { name: 'スキップ' }).boundingBox())!
    expect(plate.x + plate.width).toBeLessThanOrEqual(first.x + 0.5)
  })
}

test('Ctrl を押しているあいだスキップし、終わりの画面からタイトルに戻る', async ({ page }) => {
  await startReading(page)
  await page.keyboard.down('Control')
  const skip = page.getByRole('button', { name: 'スキップ' })
  await expect(skip).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.wn-backlog-item')).toHaveCount(0)
  await page.waitForTimeout(600)
  await page.keyboard.up('Control')
  await expect(skip).toHaveAttribute('aria-pressed', 'false')
  await settle(page)
  const stopped = await body(page).textContent()
  await page.waitForTimeout(300)
  await expect(body(page)).toHaveText(stopped!)

  // ボタンは1回押すと進み続け、画面を押すと止まる
  await skip.click()
  await expect(skip).toHaveAttribute('aria-pressed', 'true')
  // 止めるクリックでは本文を進めない。60ms ごとに進むので、クリック待ちの瞬間に
  // 本文の記録とクリックをページの中で同時に行う
  const atStop = await stage(page).evaluate((el: HTMLElement) => new Promise<string>((done) => {
    const watch = () => {
      if (el.dataset.phase !== 'waiting') { requestAnimationFrame(watch); return }
      done(el.querySelector('.wn-body')!.textContent!)
      el.click()
    }
    watch()
  }))
  await expect(skip).toHaveAttribute('aria-pressed', 'false')
  await page.waitForTimeout(300)
  expect(await body(page).textContent()).toBe(atStop)

  await skip.click()
  await expect(page.locator('.wn-end')).toHaveText('End', { timeout: 20_000 })
  await expect(stage(page)).toHaveAttribute('data-phase', 'ended')
  await expect(skip).toHaveCount(0)
  // キーボードだけでも戻れる
  await page.keyboard.press('Enter')
  await expect(page.locator('.wn-title')).toBeVisible()
  await page.getByRole('button', { name: 'はじめから' }).click()
  await settle(page)
  await expect(body(page)).toHaveText(FIRST_BODY)
})
