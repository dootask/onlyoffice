import { selectImage } from "@dootask/tools"
import { Camera } from "lucide-react"

import { EmployeeAvatar } from "@/components/layout/EmployeeAvatar"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/lib/i18n-context"
import { useFeedback } from "@/lib/use-feedback"

/** 头像：点开 DooTask 的图片空间，选上传过的图片或上传新图片（裁成 512 的正方形） */
export const AvatarPicker = ({ value, onChange }: { value: string; onChange: (url: string) => void }) => {
  const { t } = useI18n()
  const { showError } = useFeedback()

  const pick = async () => {
    try {
      const { url } = await selectImage({ width: 512, height: 512, crop: true })
      onChange(url)
    } catch (error) {
      if ((error as { code?: string }).code !== "cancelled") showError(error, t("common.error"))
    }
  }

  return (
    <div className="flex shrink-0 flex-col items-center gap-1.5">
      <button
        type="button"
        className="relative rounded-full"
        aria-label={t("employee.avatarUpload")}
        title={t("employee.avatarUpload")}
        onClick={() => void pick()}
      >
        <EmployeeAvatar src={value} className="h-16 w-16" />
        <span className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-overlay text-text-2 shadow-overlay">
          <Camera className="h-3.5 w-3.5" />
        </span>
      </button>
      {/* 默认头像的地址在 avatar/ 下 */}
      {value && !value.includes("avatar/") && (
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>
          {t("employee.avatarReset")}
        </Button>
      )}
    </div>
  )
}
