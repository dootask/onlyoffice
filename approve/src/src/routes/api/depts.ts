import { createFileRoute } from '@tanstack/react-router'
import { getRequestToken, ok, requireUser } from '#/lib/auth'
import { fetchDepartments } from '#/lib/dootask-server'

// GET /apps/approve/api/depts → 主程序全部部门（表单「部门」字段选择、显示名称用）。
export const Route = createFileRoute('/api/depts')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const auth = await requireUser(request)
        if (auth instanceof Response) return auth
        return ok(await fetchDepartments(getRequestToken(request)))
      },
    },
  },
})
