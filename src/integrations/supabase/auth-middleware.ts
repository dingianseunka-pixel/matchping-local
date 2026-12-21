import { createMiddleware } from '@tanstack/react-start'
import { supabaseAdmin, LOCAL_USER } from './client.server'
export const requireSupabaseAuth = createMiddleware({ type: 'function' }).server(
  async ({ next }) => next({
    context: {
      supabase: supabaseAdmin,
      userId: LOCAL_USER.id,
      claims: { sub: LOCAL_USER.id, email: LOCAL_USER.email, role: 'authenticated' },
    },
  }),
)
