import { describe, expect, it, vi } from 'vitest'
import { createMidiInputOpener } from './midiPortLifecycle'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve }
}

describe('MIDI port lifecycle', () => {
  it('finishes an in-flight open, closes it, and only then reopens the same port', async () => {
    const openInput = createMidiInputOpener()
    const opening = deferred()
    const closing = deferred()
    const closingStarted = deferred()
    const port = {
      id: 'td-07',
      open: vi.fn()
        .mockImplementationOnce(() => opening.promise)
        .mockResolvedValue(undefined),
      close: vi.fn(() => {
        closingStarted.resolve()
        return closing.promise
      }),
    }

    const first = openInput(port)
    await Promise.resolve()
    expect(port.open).toHaveBeenCalledTimes(1)
    const released = first.release()
    const second = openInput(port)
    expect(first.release()).toBe(released)
    expect(port.close).not.toHaveBeenCalled()

    opening.resolve()
    await closingStarted.promise
    expect(port.open).toHaveBeenCalledTimes(1)
    closing.resolve()
    await released
    await second.ready
    expect(port.open).toHaveBeenCalledTimes(2)
    expect(port.close).toHaveBeenCalledTimes(1)
  })

  it('skips an abandoned queued reopen and gives the next selection the port', async () => {
    const openInput = createMidiInputOpener()
    const closing = deferred()
    const first = { id: 'td-07', open: vi.fn(async () => {}), close: vi.fn(() => closing.promise) }
    const replacement = { id: 'td-07', open: vi.fn(async () => {}), close: vi.fn(async () => {}) }

    const session = openInput(first)
    await session.ready
    const firstRelease = session.release()
    const obsolete = openInput(replacement)
    const obsoleteRelease = obsolete.release()
    const latest = openInput(replacement)

    closing.resolve()
    await Promise.all([firstRelease, obsoleteRelease, latest.ready])
    expect(replacement.open).toHaveBeenCalledTimes(1)
    expect(replacement.close).not.toHaveBeenCalled()
  })

  it('lets another device open independently and recovers from failed open and close calls', async () => {
    const openInput = createMidiInputOpener()
    const closing = deferred()
    const a = {
      id: 'a',
      open: vi.fn().mockRejectedValueOnce(new Error('Busy')).mockResolvedValue(undefined),
      close: vi.fn(async () => {
        await closing.promise
        throw new Error('Disconnected')
      }),
    }
    const b = { id: 'b', open: vi.fn(async () => {}), close: vi.fn(async () => {}) }

    const broken = openInput(a)
    await expect(broken.ready).rejects.toThrow('Busy')
    const cleanup = broken.release()
    await openInput(b).ready
    expect(b.open).toHaveBeenCalledTimes(1)
    const retry = openInput(a)
    expect(a.open).toHaveBeenCalledTimes(1)
    closing.resolve()
    await cleanup
    await retry.ready
    expect(a.open).toHaveBeenCalledTimes(2)
  })
})
