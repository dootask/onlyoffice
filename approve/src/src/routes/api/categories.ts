import { createFileRoute } from '@tanstack/react-router'
import { listCategoriesHandler } from '#/lib/handlers/categories'

export const Route = createFileRoute('/api/categories')({
  server: { handlers: { GET: ({ request }) => listCategoriesHandler(request) } },
})
