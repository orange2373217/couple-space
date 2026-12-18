import { describe, expect, it } from 'vitest'
import { parseSupabaseConfig } from './supabase'

describe('parseSupabaseConfig', () => {
  it('accepts a valid project URL and strips path', () => {
    expect(parseSupabaseConfig('https://abc.supabase.co/', 'anon-key')).toEqual({
      configured: true,
      url: 'https://abc.supabase.co',
      anonKey: 'anon-key',
    })
  })

  it('treats missing values as unconfigured without error', () => {
    expect(parseSupabaseConfig('', '')).toEqual({ configured: false, error: null })
    expect(parseSupabaseConfig(undefined, 'key')).toEqual({ configured: false, error: null })
  })

  it('reports invalid URL instead of throwing', () => {
    const result = parseSupabaseConfig('not-a-url', 'key')
    expect(result.configured).toBe(false)
    if (!result.configured) expect(result.error).toContain('VITE_SUPABASE_URL')
  })

  it('strips accidental quotes from env values', () => {
    expect(parseSupabaseConfig('"https://abc.supabase.co"', '"anon-key"')).toEqual({
      configured: true,
      url: 'https://abc.supabase.co',
      anonKey: 'anon-key',
    })
  })
})
