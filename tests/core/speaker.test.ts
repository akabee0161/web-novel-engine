import { describe, expect, it } from 'vitest'
import { displayName } from '../../src/engine/ui/speaker.ts'

describe('displayName', () => {
  it('> が無い「…」は主人公の名前を出す', () => {
    expect(displayName({ speaker: null, body: '「うん」' }, '灯里')).toBe('灯里')
  })

  it('> が無い地の文には名前を出さない', () => {
    expect(displayName({ speaker: null, body: '雨が降っていた。' }, '灯里')).toBeNull()
  })

  it('空の > で伏せた行は、「…」で始まっていても名前を出さない', () => {
    expect(displayName({ speaker: '', body: '「読んでくれた?」' }, '灯里')).toBeNull()
  })
})
