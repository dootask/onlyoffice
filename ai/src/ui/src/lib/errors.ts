/** 主程序接口的错误带 msg，SDK 和插件接口的错误带 message */
export const errorText = (error: unknown, fallback: string): string => {
  if (error && typeof error === "object") {
    if ("msg" in error && error.msg) return String(error.msg)
    if ("message" in error && error.message) return String(error.message)
  }
  return fallback
}
