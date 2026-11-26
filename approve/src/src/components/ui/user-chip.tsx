import { Avatar, AvatarFallback, AvatarImage } from '#/components/ui/avatar'
import { openUserCard } from '#/lib/dootask'
import { cn } from '#/lib/utils'
import type { UserLite } from '#/lib/types'

/** 取昵称首字作头像占位。 */
function initial(nickname: string): string {
  const s = nickname.trim()
  return s ? s.slice(0, 1) : '?'
}

/** card=true 时整块可点，打开 DooTask 用户卡片（不冒泡，避免触发外层行点击） */
function cardProps(user: UserLite, card?: boolean) {
  if (!card) return null
  return {
    type: 'button' as const,
    onClick: (event: React.MouseEvent) => {
      event.stopPropagation()
      void openUserCard(user.userid)
    },
  }
}

const CARD_CLASS =
  'cursor-pointer rounded-md outline-none hover:opacity-80 focus-visible:ring-[3px] focus-visible:ring-ring/50'

/** 单独头像（带昵称首字回退）。 */
export function UserAvatar({
  user,
  size = 'sm',
  className,
  card,
}: {
  user: UserLite
  size?: 'default' | 'sm' | 'lg'
  className?: string
  card?: boolean
}) {
  const avatar = (
    <Avatar size={size} className={className}>
      {user.avatar ? (
        <AvatarImage src={user.avatar} alt={user.nickname} />
      ) : null}
      <AvatarFallback>{initial(user.nickname)}</AvatarFallback>
    </Avatar>
  )
  const props = cardProps(user, card)
  if (!props) return avatar
  return (
    <button
      {...props}
      aria-label={user.nickname}
      className={cn('inline-flex shrink-0 rounded-full', CARD_CLASS)}
    >
      {avatar}
    </button>
  )
}

/** 头像 + 昵称的内联展示（参与人/时间线/列表发起人通用）。 */
export function UserChip({
  user,
  size = 'sm',
  className,
  nameClassName,
  card,
}: {
  user: UserLite
  size?: 'default' | 'sm' | 'lg'
  className?: string
  nameClassName?: string
  card?: boolean
}) {
  const content = (
    <>
      <UserAvatar user={user} size={size} />
      <span className={cn('truncate', nameClassName)}>{user.nickname}</span>
    </>
  )
  const props = cardProps(user, card)
  if (!props)
    return (
      <span className={cn('inline-flex items-center gap-1.5', className)}>
        {content}
      </span>
    )
  return (
    <button
      {...props}
      className={cn(
        'inline-flex min-w-0 items-center gap-1.5 text-left',
        CARD_CLASS,
        className,
      )}
    >
      {content}
    </button>
  )
}
