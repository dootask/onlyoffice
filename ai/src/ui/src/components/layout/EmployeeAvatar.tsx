import { Bot } from "lucide-react"

import { cn } from "@/lib/utils"

export const EmployeeAvatar = ({ src, className }: { src: string; className?: string }) =>
  src ? (
    <img src={src} alt="" className={cn("h-12 w-12 shrink-0 rounded-full bg-fill object-cover", className)} />
  ) : (
    <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-text", className)}>
      <Bot className="h-1/2 w-1/2" />
    </span>
  )
