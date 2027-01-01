import { createClient, SupabaseClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

/** True only when both server-side Supabase variables are present. */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseServiceRoleKey);

if (!isSupabaseConfigured) {
  console.warn(
    '[Supabase] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set. The server will start, but ' +
      'database-backed features will report the database as unavailable.'
  );
}

// createClient() throws on an empty URL, which used to crash the whole process at import time.
// When unconfigured we hand it a non-routable placeholder so every query fails fast with a normal
// error (already handled by callers and by checkSupabaseHealth) instead of killing the server.
export const supabase: SupabaseClient = createClient(
  supabaseUrl || 'https://supabase-not-configured.invalid',
  supabaseServiceRoleKey || 'not-configured',
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  }
);

/**
 * Validates connectivity to the Supabase database.
 */
export async function testConnection(): Promise<{
  success: boolean;
  message: string;
  wardCount?: number;
}> {
  if (!isSupabaseConfigured) {
    return { success: false, message: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured' };
  }
  try {
    const { data, error, count } = await supabase.from('wards').select('id', { count: 'exact' });
    if (error) {
      return { success: false, message: error.message };
    }
    return {
      success: true,
      message: 'Supabase PostgreSQL connected successfully',
      wardCount: typeof count === 'number' ? count : data?.length ?? 0,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Connection failed' };
  }
}

/**
 * Checks if Supabase connection is healthy and tables are created
 */
export async function checkSupabaseHealth(): Promise<{
  connected: boolean;
  tablesExist: boolean;
  error?: string;
}> {
  if (!isSupabaseConfigured) {
    return { connected: false, tablesExist: false, error: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured' };
  }
  try {
    const { data, error } = await supabase.from('wards').select('id').limit(1);
    if (error) {
      return { connected: false, tablesExist: false, error: error.message };
    }
    return { connected: true, tablesExist: true };
  } catch (err: any) {
    return { connected: false, tablesExist: false, error: err?.message || 'Network error' };
  }
}
