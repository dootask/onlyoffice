import { LoadState } from "@/components/layout/LoadState"
import { Row, Rows } from "@/components/layout/Section"
import { Switch } from "@/components/ui/switch"
import type { MCPConfig } from "@/data/mcp-config"
import { MCP_ALL, MCP_PREFIX, type Skill } from "@/lib/employees"
import { getLocalizedText } from "@/lib/i18n-core"
import { useI18n } from "@/lib/i18n-context"

interface Props {
  value: string[]
  skills: Skill[] | null
  error: string
  onRetry: () => void
  mcps: MCPConfig[] | null
  onChange: (value: string[]) => void
}

export const SkillPicker = ({ value, skills, error, onRetry, mcps, onChange }: Props) => {
  const { t, lang } = useI18n()
  if (!skills) return <LoadState error={error && t("employee.skillsFailed")} onRetry={onRetry} />

  const all = value.includes(MCP_ALL)

  // 目录里没有的键（停用或暂时读不到的 MCP）原样留着
  const toggle = (key: string, checked: boolean) => {
    if (checked) {
      onChange([...value.filter((item) => item !== key), key])
      return
    }
    if (all && key.startsWith(MCP_PREFIX) && mcps) {
      // 关掉“全部”里的一个：展开成其余每一个，停用中的也算
      const others = mcps.map((mcp) => MCP_PREFIX + mcp.id).filter((item) => item !== key)
      onChange([...new Set([...value.filter((item) => item !== MCP_ALL && item !== key), ...others])])
      return
    }
    onChange(value.filter((item) => item !== key))
  }

  const toggleAll = (checked: boolean) => {
    const builtIn = value.filter((item) => !item.startsWith(MCP_PREFIX))
    onChange(checked ? [...builtIn, MCP_ALL] : builtIn)
  }

  const skillRow = ({ key, name, description }: Skill) => {
    const external = key.startsWith(MCP_PREFIX)
    return (
      <Row key={key} title={getLocalizedText(name, lang)} hint={getLocalizedText(description, lang)}>
        <Switch
          aria-label={getLocalizedText(name, lang)}
          checked={value.includes(key) || (external && all)}
          disabled={external && all && !mcps}
          onCheckedChange={(checked) => toggle(key, checked)}
        />
      </Row>
    )
  }
  const tools = skills.filter((skill) => skill.key.startsWith(MCP_PREFIX))

  return (
    <Rows>
      {skills.filter((skill) => !skill.key.startsWith(MCP_PREFIX)).map(skillRow)}
      {tools.length > 0 && (
        <Row title={t("employee.allTools")} hint={t("employee.allToolsHint")}>
          <Switch aria-label={t("employee.allTools")} checked={all} onCheckedChange={toggleAll} />
        </Row>
      )}
      {tools.map(skillRow)}
    </Rows>
  )
}
