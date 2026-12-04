import { createFileRoute } from '@tanstack/react-router'
import { deleteInstHandler } from '#/lib/handlers/admin-insts'

export const Route = createFileRoute('/api/admin/insts/$id')({
  server: { handlers: { DELETE: ({ request }) => deleteInstHandler(request) } },
})
