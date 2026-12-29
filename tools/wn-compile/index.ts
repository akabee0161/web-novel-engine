import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'
import type { CompiledScript, Scene, Step } from '../../src/engine/core/script.ts'
import { scanAssets } from './assets.ts'
import { parse, WnError, type RawStep } from './parse.ts'
import { collectAssetRefs } from './refs.ts'

/** engine-spec の定義: シーン名 \n 話者名 \n 本文 を SHA-256、先頭12桁 */
function hash(sceneId: string, speaker: string | null, body: string): string {
  return createHash('sha256')
    .update(`${sceneId}\n${speaker ?? ''}\n${body}`, 'utf8')
    .digest('hex')
    .slice(0, 12)
}

/**
 * 台本が参照している素材が assets に存在するか確かめる。足りないものは一度に全部知らせる。
 *
 * RawStep は行番号を保持していないため、エラーは file:1 を指す。行番号まで出すには
 * 全 step に行番号を持たせる必要があり、実行時に不要な情報が載る。
 * 素材名はメッセージに出るので、どの行かは検索すれば分かる。この妥協は意図的なもの。
 *
 * 表情を省略した @show は、その時点の表情がビルド時に確定しないため検査しない
 */
function checkAssets(scenes: { steps: RawStep[] }[], assets: Record<string, string>, file: string) {
  const missing = collectAssetRefs(scenes)
    .filter((ref) => ref.explicit && !(ref.key in assets))
    .map((ref) => ref.key)
  if (missing.length === 0) return
  throw new WnError(
    file,
    1,
    missing.length === 1
      ? `素材が見つからない: ${missing[0]}`
      : `素材が見つからない（${missing.length}件）:\n${missing.map((key) => `  ${key}`).join('\n')}`,
  )
}

export function compile(source: string, file: string, publicDir: string): CompiledScript {
  const raw = parse(source, file)
  const assets = scanAssets(publicDir)
  checkAssets(raw.scenes, assets, file)

  const scenes: Scene[] = raw.scenes.map((scene) => ({
    id: scene.id,
    steps: scene.steps.map((step): Step =>
      step.t === 'text' ? { ...step, h: hash(scene.id, step.speaker, step.body) } : step,
    ),
  }))

  return { title: raw.title, protagonist: raw.protagonist, scenes, assets }
}

/** `assetsDir` は `resolveAssetsDir()`（config.ts）が決めた絶対パス */
export function wnCompile(opts: { assetsDir: string }): Plugin {
  return {
    name: 'wn-compile',
    transform(code, id) {
      if (!id.endsWith('.wn')) return
      const script = compile(code, id, opts.assetsDir)
      return { code: `export default ${JSON.stringify(script)}`, map: null }
    },
  }
}
