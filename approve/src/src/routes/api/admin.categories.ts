import { createFileRoute } from '@tanstack/react-router'
import { saveCategoriesHandler } from '#/lib/handlers/categories'

export const Route = createFileRoute('/api/admin/categories')({
  server: {
    handlers: { PUT: ({ request }) => saveCategoriesHandler(request) },
  },
})
