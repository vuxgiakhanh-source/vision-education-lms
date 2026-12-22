import { createContext, useContext } from 'react'
import type { Access } from '../types/admin'

export const AdminContext = createContext<{ access: Access; refresh: number } | null>(null)

// Each authenticated workspace owns its snapshots. Never persist them in browser storage.
export class ScreenCache {
    private entries = new Map<string, { at: number; data: unknown }>()
    read<T>(key: string) {
        const entry = this.entries.get(key)
        if (entry && Date.now() - entry.at < 60000) return entry.data as T
    }
    remember(key: string, data: unknown) {
        this.entries.delete(key)
        if (this.entries.size >= 16) this.entries.delete(this.entries.keys().next().value!)
        this.entries.set(key, { data, at: Date.now() })
    }
    forget(key: string) {
        this.entries.delete(key)
    }
}
export const CacheContext = createContext<ScreenCache | null>(null)
export function useScreenCache() {
    return useContext(CacheContext)
}
