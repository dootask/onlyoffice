import type { SourceType } from "./sources"
import type { EmployeeDraft, EmployeePreset, EnabledModel } from "@/lib/employees"
import type { Translate } from "@/lib/i18n-core"

export const TEMPLATES = [
  { preset: "", name: "template.blankName", intro: "template.blankIntro", skills: [] },
  {
    preset: "project",
    name: "template.projectName",
    intro: "template.projectIntro",
    skills: ["project", "task", "message"],
  },
  {
    preset: "researcher",
    name: "template.researcherName",
    intro: "template.researcherIntro",
    skills: ["task", "project", "file", "message"],
  },
] as const

export type Template = (typeof TEMPLATES)[number]

export const draftFromTemplate = (
  template: Template,
  models: EnabledModel[],
  t: Translate,
): EmployeeDraft & { preset: EmployeePreset } => {
  const type: SourceType = models[0]?.type ?? "dooai"
  // 空白模板的名称和简介只是选择时的说明
  const named = template.preset !== ""
  return {
    preset: template.preset,
    name: named ? t(template.name) : "",
    intro: named ? t(template.intro) : "",
    avatar: "",
    skills: [...template.skills],
    model: { default: { type, name: "" }, range: "all" },
    scope: {
      users: { type: "all" },
      mention: true,
      project: template.preset === "project",
      task: template.preset === "researcher",
      mode: "auto",
    },
    run_limit: 0,
    run_limit_rules: [],
    instructions: "",
  }
}
