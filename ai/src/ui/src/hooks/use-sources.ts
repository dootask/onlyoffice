import { useCallback, useRef, useState } from "react"

import type { SourceType } from "@/data/sources"
import { loadSettings, saveSettings, settingsOf, type Settings } from "@/lib/source-settings"
import { useResource } from "@/lib/use-resource"

const without = (settings: Settings, drop: (key: string, value: string) => boolean): Settings =>
  Object.fromEntries(Object.entries(settings).filter(([key, value]) => !drop(key, value)))

/** 各来源的设置：saved 是已保存的值，edits 只放还没提交的改动 */
export const useSources = (onSaved: () => void) => {
  const { data: saved, setData: setSaved, error, reload: load } = useResource(loadSettings)
  const [edits, setEdits] = useState<Settings>({})
  const [saving, setSaving] = useState<SourceType | null>(null)
  const [reloading, setReloading] = useState<SourceType | null>(null)
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved

  const commit = useCallback(
    async (type: SourceType, values: Settings) => {
      const result = await saveSettings(type, values)
      setSaved((current) => ({ ...current, ...values, ...settingsOf(result, type) }))
      onSavedRef.current()
    },
    [setSaved],
  )

  const reset = useCallback(
    (type: SourceType) => setEdits((current) => without(current, (key) => key.startsWith(`${type}_`))),
    [],
  )

  const change = (key: string, value: string) =>
    setEdits((current) =>
      value === (saved?.[key] ?? "") ? without(current, (item) => item === key) : { ...current, [key]: value },
    )

  const submit = async (type: SourceType) => {
    const values = settingsOf(edits, type)
    setSaving(type)
    try {
      await commit(type, values)
      // 提交期间又改过的留着
      setEdits((current) => without(current, (key, value) => values[key] === value))
    } finally {
      setSaving(null)
    }
  }

  /** 立即保存给出的几项，其他没提交的改动不动 */
  const savePartial = useCallback(
    async (type: SourceType, values: Settings) => {
      await commit(type, values)
      setEdits((current) => without(current, (key) => key in values))
    },
    [commit],
  )

  const reload = async (type: SourceType) => {
    setReloading(type)
    try {
      const latest = await loadSettings()
      setSaved((current) => ({ ...current, ...settingsOf(latest, type) }))
      reset(type)
    } finally {
      setReloading(null)
    }
  }

  return {
    saved,
    values: { ...saved, ...edits },
    error,
    load,
    saving,
    reloading,
    dirty: (type: SourceType) => Object.keys(settingsOf(edits, type)).length > 0,
    change,
    reset,
    submit,
    savePartial,
    reload,
  }
}

export type Sources = ReturnType<typeof useSources>
