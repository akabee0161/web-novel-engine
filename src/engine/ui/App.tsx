import { useEffect, useState } from 'react'
import type { Runtime } from '../core/runtime.ts'
import { Backlog } from './Backlog.tsx'
import { Bar, type Menu } from './Bar.tsx'
import { Chapter } from './Chapter.tsx'
import { MessageBox } from './MessageBox.tsx'
import { SaveMenu } from './SaveMenu.tsx'
import { Settings } from './Settings.tsx'
import { Stage } from './Stage.tsx'
import { Title } from './Title.tsx'
import { useEngine } from './useEngine.ts'

type Ui = 'none' | Menu

/** Ctrl をこれだけ押し続けたらスキップを始める */
const CTRL_HOLD_MS = 200

export function App({ runtime }: { runtime: Runtime }) {
  // 「タイトル画面か本編か」はエンジンの状態ではなく画面の状態なので useState でよい
  const [started, setStarted] = useState(false)
  // 開いている UI も画面の状態。エンジンの状態ではないので useState でよい
  const [ui, setUi] = useState<Ui>('none')
  const state = useEngine(runtime)

  const start = () => {
    // await を挟まず同期的に呼ぶ。挟むとユーザージェスチャの資格が切れる
    runtime.unlockAudio()
    setStarted(true)

    // 開発時に途中から確認するための入口。Vite の定数畳み込みで本番ビルドには残らない
    if (import.meta.env.DEV) {
      const params = new URLSearchParams(location.search)
      const scene = params.get('scene')
      if (scene) {
        // index はシーン内のローカル連番なので、scene と対でのみ意味を持つ
        const index = Number(params.get('index') ?? 0)
        void runtime.startAt(scene, Number.isFinite(index) ? index : 0)
          .catch((e: unknown) => {
            setStarted(false)
            alert(e instanceof Error ? e.message : String(e))
          })
        return
      }
    }
    void runtime.start()
  }

  // 「つづきから」はタイトル画面のままロードメニューを開く。
  // 先に本編へ切り替えると、スロットを選ばずに閉じたとき戻る先が無くなる
  const continueGame = () => {
    runtime.unlockAudio()
    setUi('load')
  }

  const pickSlot = (slot: string) => {
    setUi('none')
    if (ui === 'save') {
      runtime.saveTo(slot)
      return
    }
    setStarted(true)
    // loadFrom は台本の終端まで解決しない。ここで捕まえられるのは復元の失敗だけ
    void runtime.loadFrom(slot).catch((e: unknown) => {
      setStarted(false)
      alert(e instanceof Error ? e.message : String(e))
    })
  }

  // 途中で押されたら、クリック待ちに着かせてから開く
  const openMenu = (menu: Menu) => {
    void runtime.settle().then(() => {
      if (runtime.canOpenUi()) setUi(menu)
    })
  }

  const onStageClick = () => {
    // resume() は冪等なので、visibilitychange と両方走っても害はない
    runtime.resumeAudio()
    if (!started) return
    if (state.view.phase === 'ended') {
      runtime.returnToTitle()
      setStarted(false)
      return
    }
    // スキップを止めるクリックでは、本文を進めない
    if (state.view.skipping) runtime.setSkipping(false)
    else runtime.advance()
  }

  // Ctrl を押しているあいだスキップする。Ctrl+C などの一部として押されたときに
  // 本文が飛ばないよう、少し押し続けられてから始め、他のキーが来たらやめる
  const reading = started && ui === 'none'
  useEffect(() => {
    if (!reading) return
    let timer = 0
    let held = false
    const release = () => {
      clearTimeout(timer)
      if (held) runtime.setSkipping(false)
      held = false
    }
    const onDown = (e: KeyboardEvent) => {
      if (e.key !== 'Control') { release(); return }
      if (e.repeat || e.shiftKey || e.altKey || e.metaKey) return
      clearTimeout(timer)
      timer = window.setTimeout(() => { held = true; runtime.setSkipping(true) }, CTRL_HOLD_MS)
    }
    const onUp = (e: KeyboardEvent) => { if (e.key === 'Control') release() }
    addEventListener('keydown', onDown)
    addEventListener('keyup', onUp)
    addEventListener('blur', release)
    return () => {
      release()
      removeEventListener('keydown', onDown)
      removeEventListener('keyup', onUp)
      removeEventListener('blur', release)
    }
  }, [runtime, reading])

  // タブ復帰や画面ロック明けに AudioContext が suspended へ落ちる
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') runtime.resumeAudio()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [runtime])

  /**
   * 画面の回転でメッセージ枠の形が変わると、収まっていた文字が隠れて読めなくなる。
   * コアが要求を預かり、安全な瞬間（クリック待ち）まで持ち越して割り直す。
   * ここは向きが変わったことを伝えるだけでよく、いつ効かせるかを UI が持つ必要はない。
   *
   * resize は使わない。モバイルは URL バーの伸縮で頻発するため、向きの変化だけを見る。
   */
  useEffect(() => {
    const mq = window.matchMedia('(orientation: portrait)')
    const onChange = () => runtime.requestRepaginate()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [runtime])

  return (
    <div className="wn-viewport">
      {/* data-phase は CSS の演出フックであり、E2E が進行を決定的に待つための手掛かりでもある */}
      <div
        className="wn-stage"
        data-phase={state.view.phase}
        onClick={onStageClick}
      >
        {started ? (
          <>
            <Stage runtime={runtime} state={state} />
            <div className="wn-msg-area">
              <MessageBox runtime={runtime} state={state}>
                {!state.view.endCard && (
                  <Bar
                    skipping={state.view.skipping}
                    onSkip={() => runtime.setSkipping(!state.view.skipping)}
                    onOpen={openMenu}
                  />
                )}
              </MessageBox>
            </div>
            <Chapter state={state} />
            {/* 押すとステージのクリックとして届く。ボタンにするのは Enter でも戻れるようにするため */}
            {state.view.endCard && <button className="wn-end" autoFocus>End</button>}
          </>
        ) : (
          <Title
            title={runtime.script.title}
            hasSave={runtime.listSaves().length > 0}
            onStart={start}
            onContinue={continueGame}
            onSettings={() => setUi('settings')}
          />
        )}
        {ui === 'settings' && <Settings runtime={runtime} onClose={() => setUi('none')} />}
        {ui === 'backlog' && (
          <Backlog
            entries={state.view.backlog}
            script={runtime.script}
            onClose={() => setUi('none')}
          />
        )}
        {(ui === 'save' || ui === 'load') && (
          <SaveMenu
            mode={ui}
            slots={runtime.saveSlots}
            saves={runtime.listSaves()}
            onPick={pickSlot}
            onClose={() => setUi('none')}
          />
        )}
      </div>
    </div>
  )
}
