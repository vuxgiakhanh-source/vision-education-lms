'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../features/auth/session/authenticatedApi'
import { useLiveRevision } from '../../../lib/useLiveRevision'

type Rights = { accounts: boolean; journal: boolean }
const Access = createContext<Rights | null | undefined>(undefined)

export function useTeacherAccess() {
    return useContext(Access)
}

export function TeacherAccess({ children }: { children: ReactNode }) {
    const revision = useLiveRevision(true, 'admin_access')
    const [access, setAccess] = useState<Rights | null>()
    useEffect(() => {
        const controller = new AbortController()
        let timer: number | undefined
        async function refresh() {
            try {
                const result = await authenticatedApi.get<Rights>('/teacher/access', {
                    signal: controller.signal, timeout: 8000,
                })
                if (!controller.signal.aborted) setAccess(result.data)
            } catch (error) {
                if (controller.signal.aborted) return
                // Keep mounted forms on transient failures. Each protected API still checks current rights.
                const status = isAxiosError(error) ? error.response?.status : undefined
                const transient = !status || status >= 500 || status === 408 || status === 429
                setAccess(previous => transient ? previous ?? null : null)
                timer = window.setTimeout(refresh, 15000)
            }
        }
        void refresh()
        return () => {
            controller.abort()
            window.clearTimeout(timer)
        }
    }, [revision])
    return <Access.Provider value={access}>{children}</Access.Provider>
}
