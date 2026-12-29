import type { ReactNode } from 'react'

export type Menu = 'backlog' | 'save' | 'load' | 'settings'

type Props = {
  skipping: boolean
  onSkip: () => void
  onOpen: (menu: Menu) => void
}

const ICONS: Record<'skip' | Menu, ReactNode> = {
  skip: <path d="M3 5l8 7-8 7zM12 5l8 7-8 7z" fill="currentColor" />,
  backlog: <path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5M12 7.5V12l3 2" />,
  save: <path d="M4 4h12.5L20 7.5V20H4zM8 4v5h7V4M7.5 20v-6.5h9V20" />,
  load: <path d="M3 19V5h6l2 2.5h8V11M3 19l3-8h16l-3 8z" />,
  settings: <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM9 14.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z" />,
}

const MENUS: { menu: Menu; label: string }[] = [
  { menu: 'backlog', label: '履歴' },
  { menu: 'save', label: 'セーブ' },
  { menu: 'load', label: 'ロード' },
  { menu: 'settings', label: '設定' },
]

const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
    {ICONS[name]}
  </svg>
)

/** 本文枠の右上に並ぶ操作ボタン。文字送りや演出の途中でも出したままにする */
export function Bar({ skipping, onSkip, onOpen }: Props) {
  return (
    <div className="wn-bar" onClick={(e) => e.stopPropagation()}>
      <button aria-label="スキップ" title="スキップ（Ctrl を押しているあいだも）" aria-pressed={skipping} onClick={onSkip}>
        <Icon name="skip" />
      </button>
      {MENUS.map(({ menu, label }) => (
        <button key={menu} aria-label={label} title={label} onClick={() => onOpen(menu)}>
          <Icon name={menu} />
        </button>
      ))}
    </div>
  )
}
