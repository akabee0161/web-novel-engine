import { describe, expect, it } from 'vitest'
import { cutAt } from '../../src/engine/ui/paginate.ts'

/** 枠に入るのが先頭から n 文字のとき、1ページ目に出る文字列 */
const first = (text: string, n: number) => text.slice(0, cutAt(text, 0, n))

describe('cutAt（ページを分ける位置）', () => {
  it('枠に収まる最後の文の終わりで分ける', () => {
    const text = '港は小さかった。模型のように見える。鞄だけが、いつもどおりの重さだった。'
    expect(first(text, text.length - 2)).toBe('港は小さかった。模型のように見える。')
  })

  it('閉じ括弧は前の文に付ける', () => {
    const text = '「もう帰ろう。」「まだだよ。もう少しだけ待って」'
    expect(first(text, 12)).toBe('「もう帰ろう。」')
  })

  it.each(['『』', '【】', '（）', '〈〉', '《》', '〔〕', '[]', '“”'])('%s の閉じ括弧も前の文に付ける', ([open, close]) => {
    expect(first(`${open}そうだった。${close}そして次の長い文が続く`, 14)).toBe(`${open}そうだった。${close}`)
  })

  it('閉じ括弧が枠に入りきらないときは、その文の終わりを使わない', () => {
    // 「。」までは入るが「」」が入らない。括弧だけが次のページに残るのを避ける
    expect(first('彼はそう、言ったんだよ。」続き', 12)).toBe('彼はそう、')
  })

  it('文の終わりが無ければ読点で分ける', () => {
    expect(first('放課後の部室は、いつも通り紙の匂いがした。', 19)).toBe('放課後の部室は、')
  })

  it('切れ目が手前すぎるときは使わず、枠いっぱいまで出す', () => {
    // 1文字だけのページを作ると、かえって読みにくい
    const text = 'え。長い長い長い長い長い長い長い長い文が続く'
    expect(first(text, 18)).toBe(text.slice(0, 18))
  })

  it('2ページ目以降は、そのページの先頭から数える', () => {
    const text = '一つ目の文。二つ目の文。三つ目の文がある。'
    expect(cutAt(text, 6, 16)).toBe(12)
  })
})
