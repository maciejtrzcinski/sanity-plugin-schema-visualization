// @vitest-environment jsdom
import {act, renderHook, waitFor} from '@testing-library/react'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {useDocumentCounts} from './useDocumentCounts'

const fetchIn = {current: vi.fn(), raw: vi.fn()}
const withConfig = vi.fn(({perspective}: {perspective: unknown}) => ({
  fetch: perspective === 'raw' ? fetchIn.raw : fetchIn.current,
}))
/** The Studio caches one client per apiVersion, so this identity is stable. */
const studioClient = {fetch: vi.fn(), withConfig}
const useClient = vi.fn((_options: {apiVersion: string}) => studioClient)

const DRAFTS = {perspectiveStack: ['drafts']}
const RELEASE = {perspectiveStack: ['rSpring', 'drafts']}
const perspective = {current: DRAFTS}

const typeNames = ['post']

const translation = {t: (_key: string, options: {defaultValue: string}) => options.defaultValue}

vi.mock('sanity', () => ({
  useClient: (options: {apiVersion: string}) => useClient(options),
  usePerspective: () => perspective.current,
}))
vi.mock('sanity/i18n', () => ({useTranslation: () => translation}))
const toast = {push: vi.fn()}
vi.mock('@sanity/ui/toast', () => ({useToast: () => toast}))

beforeEach(() => {
  vi.clearAllMocks()
  perspective.current = DRAFTS
  fetchIn.current.mockResolvedValue({post: 2})
  fetchIn.raw.mockResolvedValue({post: {published: 1, drafts: 2}})
})

describe('useDocumentCounts', () => {
  it('counts in the Studio’s perspective, and splits published from drafts in raw', async () => {
    const {result} = renderHook(() => useDocumentCounts({enabled: true, typeNames}))

    expect(useClient).toHaveBeenCalledWith({apiVersion: '2025-02-19'})
    expect(withConfig).toHaveBeenCalledWith({perspective: ['drafts']})
    expect(withConfig).toHaveBeenCalledWith({perspective: 'raw'})

    await act(() => result.current.load())

    await waitFor(() => expect(result.current.state.status).toBe('loaded'))
    expect(fetchIn.current).toHaveBeenCalledOnce()
    expect(fetchIn.raw).toHaveBeenCalledOnce()
    expect(result.current.state.counts.get('post')).toBe(2)
    expect(result.current.state.breakdown.get('post')).toEqual({published: 1, drafts: 2})
    expect(result.current.state.perspective).toBe('drafts')
  })

  it('follows a release perspective, and never shows one perspective’s counts in another', async () => {
    const {result, rerender} = renderHook(() => useDocumentCounts({enabled: true, typeNames}))
    await act(() => result.current.load())
    await waitFor(() => expect(result.current.state.status).toBe('loaded'))

    perspective.current = RELEASE
    rerender()

    expect(withConfig).toHaveBeenCalledWith({perspective: ['rSpring', 'drafts']})
    expect(result.current.state.status).toBe('idle')
    expect(result.current.state.counts.size).toBe(0)

    fetchIn.current.mockResolvedValueOnce({post: 5})
    await act(() => result.current.load())
    await waitFor(() => expect(result.current.state.counts.get('post')).toBe(5))
    expect(result.current.state.perspective).toBe('rSpring,drafts')
  })

  it('restores a cache only into the perspective it was counted in', () => {
    const cached = {counts: {post: 7}, perspective: 'drafts', fetchedAt: 1}

    const drafts = renderHook(() => useDocumentCounts({enabled: true, typeNames, cached}))
    expect(drafts.result.current.state.counts.get('post')).toBe(7)

    perspective.current = RELEASE
    const release = renderHook(() => useDocumentCounts({enabled: true, typeNames, cached}))
    expect(release.result.current.state.status).toBe('idle')
  })

  it('keeps one pair of clients across re-renders, so `load` stays stable', () => {
    const {result, rerender} = renderHook(() => useDocumentCounts({enabled: true, typeNames}))
    const first = result.current.load

    rerender()

    expect(withConfig).toHaveBeenCalledTimes(2)
    expect(result.current.load).toBe(first)
  })

  it('drops a superseded load, so a slow answer for an old perspective can’t land last', async () => {
    let answerDrafts: (value: unknown) => void = () => {}
    fetchIn.current.mockImplementationOnce(() => new Promise((resolve) => (answerDrafts = resolve)))
    const {result, rerender} = renderHook(() => useDocumentCounts({enabled: true, typeNames}))
    let draftsLoad: Promise<void> = Promise.resolve()
    act(() => {
      draftsLoad = result.current.load()
    })

    perspective.current = RELEASE
    rerender()
    fetchIn.current.mockResolvedValueOnce({post: 5})
    await act(() => result.current.load())
    await waitFor(() => expect(result.current.state.counts.get('post')).toBe(5))

    expect(fetchIn.current.mock.calls[0][2].signal.aborted).toBe(true)
    answerDrafts({post: 2})
    await act(() => draftsLoad)

    expect(result.current.state.counts.get('post')).toBe(5)
    expect(result.current.state.perspective).toBe('rSpring,drafts')
  })

  it('abandons a load when the tool unmounts, without a toast', async () => {
    fetchIn.raw.mockImplementationOnce(
      (_query: string, _params: unknown, {signal}: {signal: AbortSignal}) =>
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(new Error('The operation was aborted'))),
        ),
    )
    const {result, unmount} = renderHook(() => useDocumentCounts({enabled: true, typeNames}))
    let pending: Promise<void> = Promise.resolve()
    act(() => {
      pending = result.current.load()
    })

    unmount()
    await pending

    expect(toast.push).not.toHaveBeenCalled()
  })

  it('reports a failed load in a localized toast and keeps the counts it had', async () => {
    const {result} = renderHook(() => useDocumentCounts({enabled: true, typeNames}))
    await act(() => result.current.load())
    await waitFor(() => expect(result.current.state.status).toBe('loaded'))

    fetchIn.raw.mockRejectedValueOnce(new Error('Request timed out'))
    await act(() => result.current.load())

    expect(result.current.state.status).toBe('error')
    expect(result.current.state.counts.get('post')).toBe(2)
    expect(toast.push).toHaveBeenCalledExactlyOnceWith({
      status: 'error',
      title: 'Could not load document counts',
      description: 'Request timed out',
    })
  })
})
