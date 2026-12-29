import type { RawStep } from './parse.ts'

export type AssetRef = {
  /** 論理名。`bg/部室` や `chara/mika_smile` */
  key: string
  /**
   * 台本に名前がそのまま書かれているか。
   * false は、表情を省いた @show が既定の normal を使うと読み取ったもの。
   * ビルドの存在チェックは true だけを見る（docs/architecture.md の「素材の解決」）
   */
  explicit: boolean
  /** 立ち絵のとき。どちらの名前にも `_` を使えるため、key からは取り出せない */
  chara?: { id: string; expr: string }
}

/** 台本が使う素材を、出てきた順に重複を除いて集める */
export function collectAssetRefs(scenes: { steps: RawStep[] }[]): AssetRef[] {
  const refs = new Map<string, AssetRef>()
  const add = (ref: AssetRef) => {
    const known = refs.get(ref.key)
    if (!known) refs.set(ref.key, ref)
    else if (ref.explicit) known.explicit = true
  }
  const addChara = (id: string, expr: string, explicit: boolean) =>
    add({ key: `chara/${id}_${expr}`, explicit, chara: { id, expr } })

  // 立ち絵はシーンをまたいで残るので、作品全体を通して追う
  const shown = new Set<string>()
  for (const scene of scenes) {
    for (const step of scene.steps) {
      switch (step.t) {
        case 'bg':
        case 'bgm':
        case 'se':
          add({ key: `${step.t}/${step.name}`, explicit: true })
          break
        case 'show':
          if (step.expr) addChara(step.id, step.expr, true)
          else if (!shown.has(step.id)) addChara(step.id, 'normal', false)
          shown.add(step.id)
          break
        case 'hide':
          if (step.id === null) shown.clear()
          else shown.delete(step.id)
          break
      }
    }
  }
  return [...refs.values()]
}
