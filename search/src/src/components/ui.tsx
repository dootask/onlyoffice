/**
 * 极简 UI 原件（Tailwind + DooTask 主题 token，深浅色跟着 token 走）。
 * 卡片靠色块分层，不用边框和投影；确认框 / 消息统一走 @dootask/tools（见 lib/dialogs.ts）。
 */
import { Loader2 } from 'lucide-react'

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode
  className?: string
}) {
  return <div className={`bg-block rounded-2xl ${className}`}>{children}</div>
}

export function CardHeader({
  title,
  hint,
  right,
}: {
  title: React.ReactNode
  hint?: React.ReactNode
  right?: React.ReactNode
}) {
  return (
    <div className="px-5 h-14 shrink-0 flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold min-w-0 truncate">
        {title}
        {hint ? (
          <span className="text-xs font-normal text-text-3 ml-2 hidden sm:inline">{hint}</span>
        ) : null}
      </h2>
      {right}
    </div>
  )
}

export type Tone = 'green' | 'blue' | 'red' | 'amber' | 'gray'

export function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  const tones: Record<Tone, string> = {
    green: 'text-primary-text bg-primary-soft',
    blue: 'text-info-text bg-info-soft',
    red: 'text-danger-text bg-danger-soft',
    amber: 'text-warning-text bg-warning-soft',
    gray: 'text-text-3 bg-fill',
  }
  return (
    <span className={`inline-flex items-center gap-1 text-xs rounded-full px-2 py-0.5 whitespace-nowrap ${tones[tone]}`}>
      {children}
    </span>
  )
}

export function Btn({
  children,
  onClick,
  tone = 'secondary',
  size = 'sm',
  disabled,
  busy,
  className = '',
}: {
  children: React.ReactNode
  onClick?: () => void
  tone?: 'secondary' | 'primary' | 'danger'
  /** sm：行内操作，高 28（触屏 36）；default：主操作，高 32（触屏 40） */
  size?: 'sm' | 'default'
  disabled?: boolean
  busy?: boolean
  className?: string
}) {
  const tones = {
    secondary: 'text-foreground bg-fill-button hover:bg-fill-button-hover',
    primary: 'text-primary-foreground bg-primary hover:bg-brand-hover active:bg-brand-pressed',
    danger: 'text-danger-text bg-danger-soft hover:bg-fill-button',
  }
  const sizes = {
    sm: 'h-7 px-3 text-xs pointer-coarse:h-9',
    default: 'h-8 px-4 text-sm pointer-coarse:h-10',
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className={`inline-flex items-center justify-center gap-1 font-medium rounded-md pointer-coarse:rounded-lg whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${sizes[size]} ${tones[tone]} ${className}`}
    >
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : children}
    </button>
  )
}

export function Progress({ percent, tone }: { percent: number; tone: 'green' | 'blue' }) {
  const bar = tone === 'green' ? 'bg-primary' : 'bg-info'
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 bg-fill rounded-full overflow-hidden min-w-16">
        <div className={`h-full ${bar} rounded-full`} style={{ width: `${percent}%` }} />
      </div>
      <span className="text-xs text-text-2 w-9 shrink-0">{percent}%</span>
    </div>
  )
}

export function Dot({ color }: { color: 'green' | 'red' | 'amber' }) {
  const map = { green: 'bg-primary', red: 'bg-danger', amber: 'bg-warning' }
  return <span className={`inline-block w-1.5 h-1.5 rounded-full ${map[color]}`} />
}
