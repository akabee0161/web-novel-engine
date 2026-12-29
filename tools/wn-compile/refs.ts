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
}

/** 台本が使う素材を、出てきた順に重複を除いて集める */
export function collectAssetRefs(scenes: { steps: RawStep[] }[]): AssetRef[] {
  const refs = new Map<string, AssetRef>()
  const add = (key: string, explicit: boolean) => {
    const known = refs.get(key)
    if (!known) refs.set(key, { key, explicit })
    else if (explicit) known.explicit = true
  }

  // 立ち絵はシーンをまたいで残るので、作品全体を通して追う
  const shown = new Set<string>()
  for (const scene of scenes) {
    for (const step of scene.steps) {
      switch (step.t) {
        case 'bg':
        case 'bgm':
        case 'se':
          add(`${step.t}/${step.name}`, true)
          break
        case 'show':
          if (step.expr) add(`chara/${step.id}_${step.expr}`, true)
          else if (!shown.has(step.id)) add(`chara/${step.id}_normal`, false)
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
