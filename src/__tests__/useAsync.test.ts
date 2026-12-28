import { renderHook, act, waitFor } from '@testing-library/react'
import { useAsync, useDelayedAsync } from '../useAsync'
import { describe, it, jest, expect } from '@jest/globals'

describe('useAsync', () => {
  it('should execute on mount by default', async () => {
    const mockFn = jest.fn().mockResolvedValue('result')

    const { result } = renderHook(() => useAsync(mockFn))

    expect(result.current.isExecuting).toBe(true)
    expect(result.current.isLoading).toBe(true)

    await waitFor(() => {
      expect(result.current.isExecuting).toBe(false)
    })

    expect(result.current.data).toBe('result')
    expect(result.current.error).toBeNull()
    expect(mockFn).toHaveBeenCalledTimes(1)
  })

  it('should not execute on mount when executeOnMount is false', () => {
    const mockFn = jest.fn().mockResolvedValue('result')

    const { result } = renderHook(() => useAsync(mockFn, [], {}, false))

    expect(result.current.isExecuting).toBe(false)
    expect(result.current.isLoading).toBe(false)
    expect(result.current.data).toBeNull()
    expect(mockFn).not.toHaveBeenCalled()
  })

  it('should handle errors', async () => {
    const error = new Error('test error')
    const mockFn = jest.fn().mockRejectedValue(error)

    const { result } = renderHook(() => useAsync(mockFn))

    await waitFor(() => {
      expect(result.current.isExecuting).toBe(false)
    })

    expect(result.current.data).toBeNull()
    expect(result.current.error).toBe(error)
  })

  it('should execute manually with arguments', async () => {
    const mockFn = jest.fn().mockResolvedValue('manual result')

    const { result } = renderHook(() => useAsync(mockFn, [], {}, false))

    await act(async () => {
      await result.current.execute('arg1', 'arg2')
    })

    expect(result.current.data).toBe('manual result')
    expect(result.current.args).toEqual(['arg1', 'arg2'])
    expect(mockFn).toHaveBeenCalledWith('arg1', 'arg2')
  })

  it('gives the result of execute() to its caller, and undefined when it fails', async () => {
    const mockFn = jest
      .fn<(id: string) => Promise<string>>()
      .mockResolvedValueOnce('first')
      .mockRejectedValueOnce(new Error('test error'))

    const { result } = renderHook(() => useAsync(mockFn, [], {}, false))
    const answers: (string | undefined)[] = []
    await act(async () => {
      answers.push(await result.current.execute('1'))
      answers.push(await result.current.execute('2'))
    })

    expect(answers).toEqual(['first', undefined])
    expect(result.current.error?.message).toBe('test error')
  })

  describe('an older execution that finishes last', () => {
    /** Each call waits until the test answers it. */
    const askByHand = () => {
      const answers = new Map<
        string,
        (answer: string | Error) => Promise<void>
      >()
      const ask = (id: string) =>
        new Promise<string>((resolve, reject) => {
          answers.set(id, (answer) =>
            act(async () => {
              if (answer instanceof Error) {
                reject(answer)
              } else {
                resolve(answer)
              }
            }),
          )
        })
      return {
        ask,
        answer: (id: string, answer: string | Error) =>
          answers.get(id)!(answer),
      }
    }

    it('does not replace the newest answer, when a dependency changes', async () => {
      const { ask, answer } = askByHand()
      const { result, rerender } = renderHook(
        ({ folder }) => useAsync(() => ask(folder), [folder]),
        { initialProps: { folder: 'A' } },
      )
      rerender({ folder: 'B' })
      await answer('B', 'B is fine')
      await answer('A', 'A is full')

      expect(result.current.data).toBe('B is fine')
      expect(result.current.isExecuting).toBe(false)
    })

    it('keeps loading until the newest one answers, and leaves its own error out', async () => {
      const { ask, answer } = askByHand()
      const { result } = renderHook(() => useAsync(ask, [], {}, false))
      const given: (string | undefined)[] = []
      act(() => {
        void result.current.execute('A').then((value) => given.push(value))
        void result.current.execute('B').then((value) => given.push(value))
      })
      await answer('A', new Error('A is gone'))
      expect(result.current.error).toBeNull()
      expect(result.current.isExecuting).toBe(true)

      await answer('B', 'B is fine')
      expect(result.current.data).toBe('B is fine')
      expect(result.current.isExecuting).toBe(false)
      expect(given).toEqual([undefined, 'B is fine'])
    })

    it('still gives its own answer to its caller', async () => {
      const { ask, answer } = askByHand()
      const { result } = renderHook(() => useAsync(ask, [], {}, false))
      const given: (string | undefined)[] = []
      act(() => {
        void result.current.execute('A').then((value) => given.push(value))
        void result.current.execute('B')
      })
      await answer('A', 'A is full')
      expect(given).toEqual(['A is full'])
      expect(result.current.data).toBeNull()
    })

    it('adds no page of the older list to the newest one', async () => {
      const { ask, answer } = askByHand()
      const { result } = renderHook(() => useAsync(ask, [], {}, false))
      act(() => {
        void result.current.execute('A')
      })
      await answer('A', 'list A')
      const merger = (old: string | null, page: string | null) =>
        `${old}, ${page}`
      act(() => {
        void result.current.continueWith(() => ask('page 2 of A'), merger)()
        void result.current.execute('B')
      })
      await answer('B', 'list B')
      await answer('page 2 of A', 'page 2 of A')
      expect(result.current.data).toBe('list B')
      expect(result.current.isLoading).toBe(false)
    })
  })

  it('shows the error of a callback that throws before it gives a promise', async () => {
    const { result } = renderHook(() =>
      useAsync((): Promise<string> => {
        throw new Error('no connection')
      }),
    )
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.error?.message).toBe('no connection')
  })

  it('adds the pages of two continuations that run at the same time', async () => {
    const { result } = renderHook(() => useAsync(async () => ['page 1']))
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    const more = (page: string) =>
      result.current.continueWith(
        async () => [page],
        (old, next) => [...(old ?? []), ...(next ?? [])],
      )()
    await act(async () => {
      await Promise.all([more('page 2'), more('page 3')])
    })
    expect(result.current.data).toEqual(['page 1', 'page 2', 'page 3'])
    expect(result.current.isLoading).toBe(false)
  })

  describe('loading, with a list and its pages', () => {
    /** List A is there, unless `listIsLoading`. Each answer comes when the test gives it. */
    const openList = async ({ listIsLoading = false } = {}) => {
      const answers = new Map<
        string,
        { ok: (v: string) => void; no: (e: Error) => void }
      >()
      const ask = (id: string) =>
        new Promise<string>((ok, no) => {
          answers.set(id, { ok, no })
        })
      const { result } = renderHook(() => useAsync(ask, [], {}, false))
      const list = (id: string) => act(() => void result.current.execute(id))
      const page = (id: string) =>
        act(
          () =>
            void result.current.continueWith(
              () => ask(id),
              (old, next) => `${old}, ${next}`,
            )(),
        )
      const arrives = (id: string) => act(async () => answers.get(id)!.ok(id))
      const fails = (id: string) =>
        act(async () => answers.get(id)!.no(new Error(id)))
      const loading = () => result.current.isLoading
      list('A')
      if (!listIsLoading) {
        await arrives('A')
      }
      return { result, list, page, arrives, fails, loading }
    }

    it('stops when the page arrives', async () => {
      const { page, arrives, loading, result } = await openList()
      page('A2')
      expect(loading()).toBe(true)
      await arrives('A2')
      expect([loading(), result.current.data]).toEqual([false, 'A, A2'])
    })

    it('stops when the new list arrives, with a page of the old list still on its way', async () => {
      const { list, page, arrives, loading, result } = await openList()
      page('A2')
      list('B')
      await arrives('B')
      expect([loading(), result.current.data]).toEqual([false, 'B'])
      await arrives('A2')
      expect([loading(), result.current.data]).toEqual([false, 'B'])
    })

    it('goes on until the new list arrives, when the page of the old list comes first', async () => {
      const { list, page, arrives, loading, result } = await openList()
      page('A2')
      list('B')
      await arrives('A2')
      expect([loading(), result.current.data]).toEqual([true, 'A'])
      await arrives('B')
      expect([loading(), result.current.data]).toEqual([false, 'B'])
    })

    it('stops, and shows no error, when the page of the old list fails', async () => {
      const { list, page, arrives, fails, loading, result } = await openList()
      page('A2')
      list('B')
      await arrives('B')
      await fails('A2')
      expect([loading(), result.current.error]).toEqual([false, null])
    })

    it('goes on for a page of the new list, when the page of the old list comes late', async () => {
      const { list, page, arrives, loading, result } = await openList()
      page('A2')
      list('B')
      await arrives('B')
      page('B2')
      await arrives('A2')
      expect([loading(), result.current.data]).toEqual([true, 'B'])
      await arrives('B2')
      expect([loading(), result.current.data]).toEqual([false, 'B, B2'])
    })

    it('goes on until the list arrives, when its page comes first', async () => {
      const { page, arrives, loading } = await openList({ listIsLoading: true })
      page('A2')
      await arrives('A2')
      expect(loading()).toBe(true)
      await arrives('A')
      expect(loading()).toBe(false)
    })
  })

  it('should handle continueWith and merge data', async () => {
    const mockFn = jest.fn().mockResolvedValue({ items: [1, 2] })

    const { result } = renderHook(() => useAsync(mockFn))

    await waitFor(() => {
      expect(result.current.data).toEqual({ items: [1, 2] })
    })

    const continueCallback = jest.fn().mockResolvedValue({ items: [3, 4] })
    const merger = (
      oldData: { items: number[] } | null,
      newData: { items: number[] } | null,
    ) => ({
      items: [...(oldData?.items ?? []), ...(newData?.items ?? [])],
    })

    const continueFn = result.current.continueWith(continueCallback, merger)

    await act(async () => {
      await continueFn()
    })

    expect(result.current.data).toEqual({ items: [1, 2, 3, 4] })
    expect(result.current.isContinuing).toBe(false)
  })

  it('gives the new page of continueWith() to its caller, and undefined when it fails', async () => {
    const { result } = renderHook(() => useAsync(async () => [1, 2]))
    await waitFor(() => {
      expect(result.current.data).toEqual([1, 2])
    })

    const loadPage = jest
      .fn<() => Promise<number[]>>()
      .mockResolvedValueOnce([3, 4])
      .mockRejectedValueOnce(new Error('test error'))
    const loadMore = result.current.continueWith(loadPage, (old, page) => [
      ...(old ?? []),
      ...(page ?? []),
    ])
    const answers: (number[] | undefined)[] = []
    await act(async () => {
      answers.push(await loadMore())
      answers.push(await loadMore())
    })

    expect(answers).toEqual([[3, 4], undefined])
    expect(result.current.data).toEqual([1, 2, 3, 4])
    expect(result.current.error?.message).toBe('test error')
  })

  it('should clear error on new execution', async () => {
    const error = new Error('test error')
    const mockFn = jest
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce('success')

    const { result } = renderHook(() => useAsync(mockFn))

    await waitFor(() => {
      expect(result.current.error).toBe(error)
    })

    await act(async () => {
      await result.current.execute()
    })

    expect(result.current.error).toBeNull()
    expect(result.current.data).toBe('success')
  })

  it('should clear error when clearError is called', async () => {
    const error = new Error('test error')
    const mockFn = jest.fn().mockRejectedValue(error)

    const { result } = renderHook(() => useAsync(mockFn))

    await waitFor(() => {
      expect(result.current.error).toBe(error)
    })

    act(() => {
      result.current.clearError()
    })

    expect(result.current.error).toBeNull()
  })
})

describe('useDelayedAsync', () => {
  it('should not execute on mount', () => {
    const mockFn = jest.fn().mockResolvedValue('result')

    const { result } = renderHook(() => useDelayedAsync(mockFn))

    expect(result.current.isExecuting).toBe(false)
    expect(result.current.isLoading).toBe(false)
    expect(mockFn).not.toHaveBeenCalled()
  })

  it('should execute when execute is called', async () => {
    const mockFn = jest.fn().mockResolvedValue('delayed result')

    const { result } = renderHook(() => useDelayedAsync(mockFn))

    await act(async () => {
      await result.current.execute()
    })

    expect(result.current.data).toBe('delayed result')
  })
})
