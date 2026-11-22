import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

export const Segmented = <T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) => (
  <Tabs value={value} onValueChange={(next) => onChange(next as T)} className="max-w-full overflow-x-auto">
    <TabsList>
      {options.map((option) => (
        <TabsTrigger key={option.value} value={option.value}>
          {option.label}
        </TabsTrigger>
      ))}
    </TabsList>
  </Tabs>
)
