import { createMiddleware } from '@tanstack/react-start'
export const attachSupabaseAuth = createMiddleware({ type: 'function' }).client(
  async ({ next }) => next({ headers: { Authorization: 'Bearer local-iphone-token' } }),
)
