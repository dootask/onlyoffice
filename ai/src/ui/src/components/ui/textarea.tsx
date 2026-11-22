import * as React from "react"

import { cn } from "@/lib/utils"
import { fieldClass, fieldDisabledClass, fieldFocusClass } from "@/components/ui/styles"

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        fieldClass,
        fieldFocusClass,
        fieldDisabledClass,
        "flex min-h-[60px] w-full px-2.5 py-1.5 pointer-coarse:px-3 pointer-coarse:py-2",
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Textarea.displayName = "Textarea"

export { Textarea }
