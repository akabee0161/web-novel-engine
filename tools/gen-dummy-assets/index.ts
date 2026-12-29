import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { scanAssets } from '../wn-compile/assets.ts'
import { resolveAssetsDir } from '../wn-compile/config.ts'
import { parse } from '../wn-compile/parse.ts'
import { collectAssetRefs, type AssetRef } from '../wn-compile/refs.ts'

/**
 * 台本が使う素材のうち、まだ無いものだけをダミーで作る。
 * 既にある素材は、拡張子が違っていても作らず、上書きもしない。
 *
 * @param novelDir 作品ディレクトリ（`novels/<作品ID>`）の絶対パス
 */
export function genDummyAssets(novelDir: string): { assetsDir: string; created: string[] } {
  const script = join(novelDir, 'script.wn')
  if (!existsSync(script)) throw new Error(`台本が見つからない: ${script}`)

  const assetsDir = resolveAssetsDir(novelDir)
  const existing = scanAssets(assetsDir)
  const files = collectAssetRefs(parse(readFileSync(script, 'utf8'), script).scenes)
    .filter((ref) => !(ref.key in existing))
    .map((ref) => {
      const name = ref.key.slice(ref.key.indexOf('/') + 1)
      if (/[/\\]/.test(name) || name.startsWith('.')) throw new Error(`素材名に使えない文字: ${ref.key}`)
      const { ext, data } = dummy(ref, name)
      return { file: `${ref.key}${ext}`, data }
    })

  // 書き始める前に全部調べる。途中で止まって半端に残さないため
  for (const { file } of files) {
    const path = join(assetsDir, file)
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error(`リンクの先が見つからない: ${path}`)
    }
  }

  for (const { file, data } of files) {
    const path = join(assetsDir, file)
    mkdirSync(dirname(path), { recursive: true })
    // wx: 同じ名前のものがあれば書かずに落とす。素材の原本を壊さないため
    writeFileSync(path, data, { flag: 'wx' })
  }
  return { assetsDir, created: files.map(({ file }) => file) }
}

function dummy(ref: AssetRef, name: string): { ext: string; data: string | Buffer } {
  // 同じ人物は表情が違っても同じ色にする
  if (ref.chara) {
    const { id, expr } = ref.chara
    return { ext: '.svg', data: charaSvg(`hsl(${hashOf(id) % 360} 50% 65%)`, id, expr) }
  }
  const n = hashOf(name)
  if (ref.key.startsWith('bg/')) return { ext: '.svg', data: bgSvg(`hsl(${n % 360} 30% 60%)`, name) }
  if (ref.key.startsWith('bgm/')) return { ext: '.wav', data: wav(200 + (n % 200), 4) }
  return { ext: '.wav', data: wav(400 + (n % 800), 0.25) }
}

/** 名前から決まる数。作り直しても同じ色と音になる */
function hashOf(text: string): number {
  let h = 0
  for (const c of text) h = (h * 31 + c.codePointAt(0)!) >>> 0
  return h
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 1280x720 の単色板に名前を書いた SVG */
function bgSvg(color: string, label: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">
<rect width="1280" height="720" fill="${color}"/>
<text x="640" y="380" font-size="64" text-anchor="middle" fill="#00000066">${escapeXml(label)}</text>
</svg>`
}

/** 立ち絵。透過の板に名前と表情を書く */
function charaSvg(color: string, id: string, expr: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="700">
<rect x="60" y="120" width="280" height="580" rx="24" fill="${color}" opacity="0.85"/>
<circle cx="200" cy="130" r="90" fill="${color}"/>
<text x="200" y="300" font-size="44" text-anchor="middle" fill="#fff">${escapeXml(id)}</text>
<text x="200" y="360" font-size="32" text-anchor="middle" fill="#ffffffcc">${escapeXml(expr)}</text>
</svg>`
}

/** 16bit モノラル 22050Hz のサイン波 WAV */
function wav(freq: number, seconds: number): Buffer {
  const rate = 22050
  const n = Math.floor(rate * seconds)
  const data = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) {
    const fade = Math.min(1, i / 400, (n - i) / 400) // 端のプチノイズを消す
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 6000 * fade), i * 2)
  }
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVE', 8)
  head.write('fmt ', 12)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

// CLI: node tools/gen-dummy-assets/index.ts <作品ID>
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const novelId = process.argv[2]
  if (!novelId || !/^[A-Za-z0-9-]+$/.test(novelId)) {
    console.error('使い方: node tools/gen-dummy-assets/index.ts <作品ID>')
    process.exit(1)
  }
  try {
    const novelDir = resolve(import.meta.dirname, '..', '..', 'novels', novelId)
    const { assetsDir, created } = genDummyAssets(novelDir)
    const where = relative(process.cwd(), assetsDir)
    if (created.length === 0) {
      console.log(`足りない素材は無い: ${where}`)
    } else {
      console.log(`ダミー素材を ${created.length} 件作った: ${where}`)
      for (const file of created) console.log(`  ${file}`)
      console.log('本物を置くときは、同じ名前のダミーを消すこと')
    }
  } catch (e) {
    console.error((e as Error).message)
    process.exit(1)
  }
}
