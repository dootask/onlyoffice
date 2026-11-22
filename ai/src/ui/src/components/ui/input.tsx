import * as React from "react"

import { cn } from "@/lib/utils"
import { fieldClass, fieldDisabledClass, fieldFocusClass } from "@/components/ui/styles"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          fieldClass,
          fieldFocusClass,
          fieldDisabledClass,
          "flex h-8 w-full min-w-0 px-2.5 pointer-coarse:h-10 pointer-coarse:px-3",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
