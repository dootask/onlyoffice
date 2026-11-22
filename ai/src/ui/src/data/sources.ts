import type { Language, LocalizedText } from "@/lib/i18n-core"
import { getLocalizedText } from "@/lib/i18n-core"

export type SourceType =
  | "dooai"
  | "openai"
  | "claude"
  | "deepseek"
  | "gemini"
  | "grok"
  | "ollama"
  | "zhipu"
  | "qianwen"
  | "wenxin"

export interface ModelSource {
  type: SourceType
  name: LocalizedText
  /** 在哪里拿 API Key */
  keyLink?: string
  /** 模型清单的官方文档 */
  modelsLink?: string
}

const same = (text: string): LocalizedText => ({ zh: text, en: text })

// 顺序即页面顺序；各家的官网地址只用来给管理员指路
export const SOURCES: ModelSource[] = [
  { type: "dooai", name: same("Doo AI") },
  {
    type: "openai",
    name: same("ChatGPT"),
    keyLink: "https://platform.openai.com/account/api-keys",
    modelsLink: "https://platform.openai.com/docs/models",
  },
  {
    type: "claude",
    name: same("Claude"),
    keyLink: "https://docs.anthropic.com/en/api/getting-started",
    modelsLink: "https://docs.anthropic.com/en/docs/about-claude/models",
  },
  {
    type: "deepseek",
    name: same("DeepSeek"),
    keyLink: "https://platform.deepseek.com/api_keys",
    modelsLink: "https://api-docs.deepseek.com/zh-cn/quick_start/pricing",
  },
  {
    type: "gemini",
    name: same("Gemini"),
    keyLink: "https://makersuite.google.com/app/apikey",
    modelsLink: "https://ai.google.dev/models/gemini",
  },
  {
    type: "grok",
    name: same("Grok"),
    keyLink: "https://docs.x.ai/docs/tutorial",
    modelsLink: "https://docs.x.ai/docs/models",
  },
  { type: "ollama", name: same("Ollama") },
  {
    type: "zhipu",
    name: { zh: "智谱清言", en: "GLM" },
    keyLink: "https://open.bigmodel.cn/usercenter/apikeys",
    modelsLink: "https://open.bigmodel.cn/dev/api",
  },
  {
    type: "qianwen",
    name: { zh: "通义千问", en: "Qwen" },
    keyLink: "https://bailian.console.aliyun.com/",
    modelsLink: "https://help.aliyun.com/zh/model-studio/models",
  },
  {
    type: "wenxin",
    name: { zh: "文心一言", en: "ERNIE Bot" },
    keyLink: "https://cloud.baidu.com/doc/qianfan/s/Kmh4sutww",
    modelsLink: "https://cloud.baidu.com/doc/qianfan/s/rmh4stp0j",
  },
]

/** 序列化后的模型列表最长多少字符 */
export const MODELS_MAX_LENGTH = 4000

export const sourceName = (type: string, lang: Language) => {
  const source = SOURCES.find((item) => item.type === type)
  return source ? getLocalizedText(source.name, lang) : type
}

export const sourceAvatar = (type: SourceType) =>
  `/ai/ui/avatars/${type}.${type === "dooai" ? "svg" : "png"}`
