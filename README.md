# web-novel-engine

文章に絵と音を付けて、ブラウザで読めるノベルゲームにするエンジンです。自分の作品を掲載するために開発しており、2026年12月時点では開発途上です。

*An engine that turns written stories into visual novels you can read in a browser. I am developing it to publish my own stories; as of December 2026, it is still under development. → [English README](README.en.md)*

台本は、以下のような文章から始められます。

```
「おつかれ。刷り上がったよ」

部長は束の一番上を持ち上げた。
```

このままで動き、あとから背景・曲・話す人を足していきます。

```
@bg clubroom_day fade:600
@bgm daily

>ミカ
「おつかれ。刷り上がったよ」

部長は束の一番上を持ち上げた。
```

## できること

- **演出:** 背景と立ち絵の切り替え、曲と効果音、回想の画面効果
- **読む機能:** 文字送り、スキップ、読み返し、セーブとロード
- **画面:** 横持ちと縦持ちの両方に合わせて並べ替える
- **変換:** 章ごとの原稿から台本を作る（Claude Code のスキル `/novel-to-wn`）

## 使い方

Node.js 22.18 以上を使います。見本の短編「消えた一篇」を動かします。

```bash
npm ci
NOVEL=kieta-ippen npm run dev     # 開発サーバ
NOVEL=kieta-ippen npm run build   # dist/kieta-ippen/ に出力
```

自分の作品は、ひな形を作ってから `novels/my-novel/script.wn` に台本を書きます。

```bash
npm run scaffold:novel -- kieta-ippen my-novel            # ひな形を作る
npm run wn:validate -- novels/my-novel/script.wn          # 台本の書き方を確かめる
```

## 開発における工夫など

- **文章がそのまま台本になる:** 記号のない文章でもエラーにならない。演出は、あとから足すだけ
- **画面と進行を分ける:** 物語を進める処理は自動テストで確かめられる

## 開発

TypeScript と React、Vite で書いています。

```bash
npm run typecheck && npm run lint && npm test
```

| 場所 | 中身 |
|---|---|
| `src/engine/core/` | 物語を進める処理 |
| `src/engine/ui/` | 画面 |
| `tools/` | 台本の変換と検査、ひな形、仮の素材を作る道具 |
| `novels/kieta-ippen/` | 見本の短編 |

## 詳しい文書

- [手引き](docs/guide.md)：作る目的、原稿から作品を作る流れ、台本の考え方
- [台本の書き方](docs/script-syntax.md)：記号と命令の一覧
- [エンジンの仕様](docs/engine-spec.md)と[構成](docs/architecture.md)
- [決定の記録](docs/decisions/)：何をなぜ決めたか
- [`CLAUDE.md`](CLAUDE.md)：Claude が守る決まり
