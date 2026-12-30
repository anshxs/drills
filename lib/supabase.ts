import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const publishableKey = (
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  ""
).trim();
const secretKey = (
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  ""
).trim();

export const DRILL_BUCKET = "drill-images";

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && publishableKey);
}

export function isServerSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && (secretKey || publishableKey));
}

export function hasSecretKey(): boolean {
  return Boolean(supabaseUrl && secretKey);
}

let _publicClient: SupabaseClient | null = null;
let _serverClient: SupabaseClient | null = null;

/**
 * Public read-only client powered by the Supabase publishable key (`sb_publishable_...`).
 * Safe for querying public views/tables: players_public, team_settings, drill_uploads, monthly_overviews.
 */
export function getPublicSupabase(): SupabaseClient {
  if (!supabaseUrl || !publishableKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
    );
  }
  if (!_publicClient) {
    _publicClient = createClient(supabaseUrl, publishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return _publicClient;
}

/**
 * Server-only client for Route Handlers (uses `SUPABASE_SECRET_KEY` / `sb_secret_...`).
 * Never import this into a Client Component.
 */
export function getServerSupabase(): SupabaseClient {
  if (!supabaseUrl || !secretKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY on the server.",
    );
  }
  if (!_serverClient) {
    _serverClient = createClient(supabaseUrl, secretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return _serverClient;
}
