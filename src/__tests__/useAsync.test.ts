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
