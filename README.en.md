# web-novel-engine

An engine that adds pictures and sound to written stories and turns them into visual novels you can read in a browser. I am developing it to publish my own stories; as of December 2026, it is still under development.

*[日本語の README](README.md)*

A script can start from text like the following. (The lines mean: "Nice work. The prints are done." The club president lifted the top of the stack.)

```
「おつかれ。刷り上がったよ」

部長は束の一番上を持ち上げた。
```

This already runs. You then add the background, music, and speaker.

```
@bg clubroom_day fade:600
@bgm daily

>ミカ
「おつかれ。刷り上がったよ」

部長は束の一番上を持ち上げた。
```

## Features

- **Staging:** change backgrounds and characters, play music and sound effects, and show flashbacks
- **Reading:** text that appears letter by letter, skip, a log of past lines, and save and load
- **Layout:** rearranges itself for landscape and portrait
- **Conversion:** makes a script from a manuscript split into chapters (the Claude Code skill `/novel-to-wn`)

## Usage

You need Node.js 22.18 or later. This runs the sample short story, 「消えた一篇」.

```bash
npm ci
NOVEL=kieta-ippen npm run dev     # development server
NOVEL=kieta-ippen npm run build   # writes to dist/kieta-ippen/
```

For your own story, create the template and then write the script in `novels/my-novel/script.wn`.

```bash
npm run scaffold:novel -- kieta-ippen my-novel            # creates the template
npm run wn:validate -- novels/my-novel/script.wn          # checks the script
```

## How it's built

- **Plain text is already a script:** text without any symbols never causes an error, and staging is only ever added on top
- **The story runs apart from the screen:** the part that moves the story forward is checked by automated tests

## Development

Written in TypeScript with React and Vite.

```bash
npm run typecheck && npm run lint && npm test
```

| Path | Contents |
|---|---|
| `src/engine/core/` | Moves the story forward |
| `src/engine/ui/` | The screen |
| `tools/` | Converting and checking scripts, the template, and placeholder assets |
| `novels/kieta-ippen/` | The sample short story |

## Documentation (in Japanese)

- [Guide](docs/guide.md): goals, turning a manuscript into a work, and the idea behind the script format
- [Writing scripts](docs/script-syntax.md): symbols and commands
- [Engine specification](docs/engine-spec.md) and [architecture](docs/architecture.md)
- [Decision records](docs/decisions/): what was decided and why
- [`CLAUDE.md`](CLAUDE.md): the rules Claude follows
