import { useRef, useState, type ChangeEvent } from "react"
import { Camera, Loader2 } from "lucide-react"

import { EmployeeAvatar } from "@/components/layout/EmployeeAvatar"
import { Button } from "@/components/ui/button"
import { uploadAvatar } from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"
import { useFeedback } from "@/lib/use-feedback"

export const AvatarPicker = ({
  value,
  onChange,
  onBusyChange,
}: {
  value: string
  onChange: (url: string) => void
  onBusyChange: (busy: boolean) => void
}) => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    setUploading(true)
    onBusyChange(true)
    try {
      onChange(await uploadAvatar(file))
    } catch (error) {
      showError(error, t("employee.avatarFailed"))
    } finally {
      setUploading(false)
      onBusyChange(false)
    }
  }

  return (
    <div className="flex shrink-0 flex-col items-center gap-1.5">
      <button
        type="button"
        className="relative rounded-full"
        disabled={uploading}
        aria-label={t("employee.avatarUpload")}
        title={t("employee.avatarUpload")}
        onClick={() => inputRef.current?.click()}
      >
        <EmployeeAvatar src={value} className="h-16 w-16" />
        <span className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-overlay text-text-2 shadow-overlay">
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
        </span>
      </button>
      {/* 默认头像的地址在 avatar/ 下 */}
      {value && !value.includes("avatar/") && (
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>
          {t("employee.avatarReset")}
        </Button>
      )}
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={upload} />
    </div>
  )
}
