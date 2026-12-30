import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Public Supabase configuration for browser clients.
// Uses VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
// Never exposes service_role key to the frontend.
const rawSupabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL;
const rawSupabaseAnonKey = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY;

const supabaseUrl = typeof rawSupabaseUrl === 'string' ? rawSupabaseUrl.trim() : '';
const supabaseAnonKey = typeof rawSupabaseAnonKey === 'string' ? rawSupabaseAnonKey.trim() : '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null;
