import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export type SupabaseConfig =
  | { configured: true; url: string; anonKey: string }
  | { configured: false; error: string | null }

export function parseSupabaseConfig(rawUrl?: string, rawAnonKey?: string): SupabaseConfig {
  const url = rawUrl?.trim().replace(/^["']|["']$/g, '')
  const anonKey = rawAnonKey?.trim().replace(/^["']|["']$/g, '')
  if (!url || !anonKey) return { configured: false, error: null }
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { configured: false, error: 'VITE_SUPABASE_URL 格式不正確，請填 Supabase 的 Project URL（https://…supabase.co）。' }
    }
    return { configured: true, url: parsed.origin, anonKey }
  } catch {
    return { configured: false, error: 'VITE_SUPABASE_URL 格式不正確，請填 Supabase 的 Project URL（https://…supabase.co），不要加引號。' }
  }
}

const config = parseSupabaseConfig(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
)

export const supabaseConfigError = config.configured ? null : config.error
export const isSupabaseConfigured = config.configured

function createSupabaseClient(): SupabaseClient | null {
  if (!config.configured) return null
  try {
    return createClient(config.url, config.anonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  } catch {
    return null
  }
}

export const supabase: SupabaseClient | null = createSupabaseClient()
export const supabaseInitError = isSupabaseConfigured && !supabase
  ? 'Supabase 初始化失敗，請檢查環境變數後重新部署。'
  : supabaseConfigError
