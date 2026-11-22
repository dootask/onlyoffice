import { pluginData, pluginFetch } from "@/lib/dootask"
import { type MCPConfig, type MCPConfigList, createMcpId } from "@/data/mcp-config"

const normalize = (mcp: Partial<MCPConfig>): MCPConfig => ({
  id: mcp.id ?? createMcpId(),
  name: typeof mcp.name === "string" ? mcp.name : "",
  config: typeof mcp.config === "string" ? mcp.config : "",
  supportedModels: Array.isArray(mcp.supportedModels) ? mcp.supportedModels : [],
  enabled: mcp.enabled ?? true,
})

// 保存是整份覆盖：读失败必须报出来，不能当成空列表，否则下一次保存会把原有配置冲掉
export const loadMCPConfigs = async (): Promise<MCPConfig[]> => {
  const response = await pluginFetch("/ai/mcp/config")
  if (response.status === 404) return []
  const result: { code?: number; error?: string; data?: MCPConfigList } | null = await response
    .json()
    .catch(() => null)
  if (!response.ok || result?.code !== 200) throw new Error(result?.error || "")
  return (result.data?.mcps ?? []).map(normalize)
}

export const saveMCPConfigs = async (mcps: MCPConfig[]): Promise<void> => {
  await pluginData("/ai/mcp/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mcps }),
  })
}

/** 列表为空表示所有模型都能用 */
export const mcpSupports = (mcp: MCPConfig, modelId: string) =>
  mcp.supportedModels.length === 0 || mcp.supportedModels.some((model) => model.id === modelId)
