import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Missing Supabase environment variables");
}

/**
 * Primary Supabase Client (User's database for Auth, Churches, Profiles, Usage Tracking & Realtime)
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

/**
 * Public Worship Catalog Fallback Client (For Songs & Scripture when hosted in a separate Supabase project)
 * Uses VITE_CATALOG_SUPABASE_URL / VITE_CATALOG_SUPABASE_ANON_KEY when configured,
 * otherwise falls back to the primary Supabase client.
 */
const catalogUrl = import.meta.env.VITE_CATALOG_SUPABASE_URL;
const catalogKey = import.meta.env.VITE_CATALOG_SUPABASE_ANON_KEY;

export const catalogSupabase =
  catalogUrl && catalogKey ? createClient(catalogUrl, catalogKey) : supabase;
