import { useScreenCache } from './workspace'
import { useEffect, useState } from 'react'
import { isAxiosError } from 'axios'
import type { OnlineData, Summary, System } from '../types/admin'
import { adminApi, message } from './admin'

type Sample = System['samples'][number]
type Frame = {
    online?: OnlineData
    history?: System
    sample?: Sample
    summary?: Summary
    presence?: Pick<Summary, 'at' | 'online' | 'groups' | 'by_role'>
}
type State = {
    online?: OnlineData
    minutes: string
    data?: System
    summary?: Summary
    error?: string
    live: boolean
    recent: Sample[]
}

export function useMonitor(minutes: string, refresh: number, overviewQuery?: string, paused = false) {
    const cache = useScreenCache()
    const cacheKey = 'stream:' + minutes
    const [state, setState] = useState<State | undefined>(() => cache?.read<State>(cacheKey))
    useEffect(() => {
        if (state?.minutes === minutes && (state.live || (state.data && !state.error)))
            cache?.remember(cacheKey, { ...state, live: false, error: 'Đang cập nhật…' })
    }, [cache, cacheKey, minutes, state])
    useEffect(() => {
        let stopped = false
        let current: AbortController | undefined
        let retry: number
        let delay = 1000
        let history: System | undefined
        let summary: Summary | undefined
        let recent: Sample[] = []
        function stale(reason: string) {
            setState((prev) => ({
                minutes: prev?.minutes ?? minutes,
                online: prev?.online,
                summary: prev?.summary,
                data: prev?.data,
                recent: prev?.recent ?? [],
                live: false,
                error: reason,
            }))
        }
        function pause() {
            window.clearTimeout(retry)
            current?.abort()
            current = undefined
        }
        async function connect() {
            pause()
            if (stopped || paused) return
            if (!navigator.onLine) {
                recent = []
                stale('Ngoại tuyến · Dữ liệu lần cuối')
                return
            }
            if (document.hidden) {
                recent = []
                stale('Đang chờ kết nối SSE')
                return
            }
            const controller = new AbortController()
            current = controller
            const timeout = () => controller.abort()
            let watchdog = window.setTimeout(timeout, 10000)
            let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
            try {
                const response = await adminApi.get<ReadableStream<Uint8Array>>(
                    minutes === 'online'
                        ? '/admin/online/stream'
                        : overviewQuery
                          ? '/admin/overview/stream?' + overviewQuery
                          : '/admin/monitor/stream?minutes=' + minutes,
                    {
                        signal: controller.signal,
                        adapter: 'fetch',
                        responseType: 'stream',
                        timeout: 0,
                    }
                )
                if (!String(response.headers['content-type']).startsWith('text/event-stream')) throw new Error()
                reader = response.data.getReader()
                const decoder = new TextDecoder()
                let buffer = ''
                while (current === controller) {
                    const { done, value } = await reader.read()
                    if (done || current !== controller || controller.signal.aborted) break
                    buffer += decoder.decode(value, { stream: true })
                    let end: number
                    while ((end = buffer.indexOf('\n\n')) !== -1) {
                        const event = buffer.slice(0, end)
                        buffer = buffer.slice(end + 2)
                        if (!event.startsWith('data: ')) continue
                        if (event === 'data: revoked') {
                            cache?.forget(cacheKey)
                            history = undefined
                            summary = undefined
                            recent = []
                            setState({ minutes, live: false, recent, error: 'Đang kiểm tra lại quyền truy cập…' })
                            return
                        }
                        const frame: Frame = JSON.parse(event.slice(6))
                        if (frame.online) {
                            delay = 1000
                            window.clearTimeout(watchdog)
                            watchdog = window.setTimeout(timeout, 12000)
                            setState({ minutes, online: frame.online, live: true, recent: [] })
                            continue
                        }
                        if (frame.history) history = frame.history
                        if (overviewQuery) {
                            if (frame.summary) {
                                summary = frame.summary
                                history = frame.history
                            }
                            if (!summary) throw new Error()
                            if (frame.presence) {
                                const { online, at } = frame.presence
                                summary = { ...summary, ...frame.presence }
                                if (online > summary.today[0]) summary.today = [online, at]
                                if (online > summary.peak[0]) summary.peak = [online, at]
                            }
                            delay = 1000
                            window.clearTimeout(watchdog)
                            watchdog = window.setTimeout(timeout, 12000)
                            setState({ minutes, summary, data: history, live: true, recent: [] })
                            continue
                        }
                        if (!history) throw new Error()
                        window.clearTimeout(watchdog)
                        watchdog = window.setTimeout(timeout, 6000)
                        const sample = frame.sample
                        if (sample) {
                            delay = 1000
                            recent = [...recent.slice(-59), sample]
                        }
                        const bucket = (Number(minutes) * 60000) / 90
                        const samples = history.samples.slice()
                        for (const point of recent) {
                            const last = samples.at(-1)
                            if (last && Date.parse(point.at) <= Date.parse(last.at)) continue
                            if (
                                last &&
                                Math.floor(Date.parse(last.at) / bucket) === Math.floor(Date.parse(point.at) / bucket)
                            )
                                samples.pop()
                            samples.push(point)
                        }
                        setState({
                            minutes,
                            live: !!sample,
                            recent,
                            data: sample
                                ? {
                                      ...history,
                                      data: { ...history.data, ...sample },
                                      samples: samples.filter(
                                          (s) => Date.parse(s.at) >= Date.parse(sample.at) - Number(minutes) * 60000
                                      ),
                                  }
                                : history,
                        })
                    }
                }
            } catch (e) {
                if (current !== controller) return
                if (isAxiosError(e) && [401, 403].includes(e.response?.status ?? 0)) {
                    stopped = true
                    cache?.forget(cacheKey)
                    setState({ minutes, live: false, recent: [], error: message(e) })
                    return
                }
            } finally {
                window.clearTimeout(watchdog)
                void reader?.cancel().catch(() => undefined)
                if (!stopped && current === controller) {
                    stale('Mất kết nối SSE · Đang kết nối lại…')
                    recent = []
                    retry = window.setTimeout(connect, delay)
                    delay = Math.min(delay * 2, 10000)
                }
            }
        }
        document.addEventListener('visibilitychange', connect)
        window.addEventListener('online', connect)
        window.addEventListener('offline', connect)
        void connect()
        return () => {
            stopped = true
            pause()
            document.removeEventListener('visibilitychange', connect)
            window.removeEventListener('online', connect)
            window.removeEventListener('offline', connect)
        }
    }, [cache, cacheKey, minutes, refresh, overviewQuery, paused])
    if (!state || state.minutes === minutes) return state
    return { ...state, live: false, error: state.error || 'Đang cập nhật khoảng thời gian…' }
}
