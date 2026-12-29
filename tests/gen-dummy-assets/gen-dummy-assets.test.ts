import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { genDummyAssets } from '../../tools/gen-dummy-assets/index.ts'
import { compile } from '../../tools/wn-compile/index.ts'

function novel(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'dummy-'))
  writeFileSync(join(dir, 'script.wn'), script)
  return dir
}

describe('genDummyAssets', () => {
  it('台本が使う素材だけを作り、そのままコンパイルが通る', () => {
    const source = '@bg 部室\n@bgm daily\n@se door\n@show 千尋 笑顔\n本文\n@bg 部室'
    const dir = novel(source)
    const r = genDummyAssets(dir)
    expect(r.created).toEqual([
      'bg/部室.svg', 'bgm/daily.wav', 'se/door.wav', 'chara/千尋_笑顔.svg',
    ])
    expect(() => compile(source, 'script.wn', join(dir, 'public'))).not.toThrow()
    expect(readFileSync(join(dir, 'public/bg/部室.svg'), 'utf8')).toContain('部室')
    expect(readFileSync(join(dir, 'public/se/door.wav')).subarray(0, 4).toString()).toBe('RIFF')
  })

  it('表情を省いた @show は、初出と退場後の再登場で normal を作る', () => {
    const first = genDummyAssets(novel('@show mika\n本文'))
    expect(first.created).toEqual(['chara/mika_normal.svg'])

    const again = genDummyAssets(novel('@show mika smile\n@hide mika\n@show mika\n本文'))
    expect(again.created).toEqual(['chara/mika_smile.svg', 'chara/mika_normal.svg'])

    const all = genDummyAssets(novel('@show mika smile\n本文\n= scene B\n@hide *\n@show mika\n本文'))
    expect(all.created).toEqual(['chara/mika_smile.svg', 'chara/mika_normal.svg'])
  })

  it('表情を省いて位置だけ動かす @show では normal を作らない', () => {
    const r = genDummyAssets(novel('@show mika smile\n@show mika pos:left\n本文'))
    expect(r.created).toEqual(['chara/mika_smile.svg'])
  })

  it('拡張子が違っても、既にある素材は作らず上書きもしない', () => {
    const dir = novel('@bg 部室\n@bg 廊下\n本文')
    mkdirSync(join(dir, 'public/bg'), { recursive: true })
    writeFileSync(join(dir, 'public/bg/部室.webp'), '本物')
    const r = genDummyAssets(dir)
    expect(r.created).toEqual(['bg/廊下.svg'])
    expect(existsSync(join(dir, 'public/bg/部室.svg'))).toBe(false)
    expect(readFileSync(join(dir, 'public/bg/部室.webp'), 'utf8')).toBe('本物')
  })

  it('リンクで置いた素材の原本を上書きしない', () => {
    const dir = novel('@bg room\n本文')
    const original = join(dir, 'original.svg')
    mkdirSync(join(dir, 'public/bg'), { recursive: true })
    writeFileSync(original, '原本')
    symlinkSync(original, join(dir, 'public/bg/room.svg'))
    expect(genDummyAssets(dir).created).toEqual([])
    expect(readFileSync(original, 'utf8')).toBe('原本')
  })

  it('リンク切れがあれば止まり、リンクの先にも他の素材にも何も作らない', () => {
    const dir = novel('@bg 部室\n@bg room\n本文')
    const original = join(dir, 'original.svg')
    mkdirSync(join(dir, 'public/bg'), { recursive: true })
    symlinkSync(original, join(dir, 'public/bg/room.svg'))
    expect(() => genDummyAssets(dir)).toThrow('リンクの先が見つからない')
    expect(existsSync(original)).toBe(false)
    expect(existsSync(join(dir, 'public/bg/部室.svg'))).toBe(false)
  })

  it('表情名に _ が入っても、人物名と表情名を取り違えない', () => {
    const dir = novel('@show mika very_happy\n@show mika normal\n本文')
    genDummyAssets(dir)
    const svg = (name: string) => readFileSync(join(dir, `public/chara/${name}.svg`), 'utf8')
    expect(svg('mika_very_happy')).toContain('>mika<')
    expect(svg('mika_very_happy')).toContain('>very_happy<')
    const color = (s: string) => s.match(/hsl\([^)]*\)/)?.[0]
    expect(color(svg('mika_very_happy'))).toBe(color(svg('mika_normal')))
  })

  it('novel.config.json の assetsDir に作る', () => {
    const dir = novel('@bg 部室\n本文')
    mkdirSync(join(dir, 'assets'))
    writeFileSync(join(dir, 'novel.config.json'), '{"assetsDir":"assets"}')
    genDummyAssets(dir)
    expect(existsSync(join(dir, 'assets/bg/部室.svg'))).toBe(true)
    expect(existsSync(join(dir, 'public'))).toBe(false)
  })

  it('SVG で特別な意味を持つ文字を書いても壊れない', () => {
    const dir = novel('@bg A&B<C\n本文')
    genDummyAssets(dir)
    expect(readFileSync(join(dir, 'public/bg/A&B<C.svg'), 'utf8')).toContain('A&amp;B&lt;C')
  })

  it('素材の置き場所の外を指す名前は拒み、何も作らない', () => {
    const dir = novel('@bg 部室\n@bg ../../外\n本文')
    expect(() => genDummyAssets(dir)).toThrow('素材名に使えない文字: bg/../../外')
    expect(existsSync(join(dir, 'public'))).toBe(false)
  })

  it('script.wn が無ければ、その旨を伝える', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dummy-'))
    expect(() => genDummyAssets(dir)).toThrow('台本が見つからない')
  })
})
