import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

// Classic <script defer> tags run before module scripts, so window.supabase is ready here.
export const sb = SUPABASE_URL
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
  : null;
