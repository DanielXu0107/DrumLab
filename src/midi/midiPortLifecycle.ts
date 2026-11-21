type MidiPortOperations = {
  readonly id: string
  open: () => Promise<unknown>
  close: () => Promise<unknown>
}

export function createMidiInputOpener() {
  const pendingCloses = new Map<string, Promise<void>>()

  return function openInput(port: MidiPortOperations) {
    let disposed = false
    let attemptedOpen = false
    let cleanup: Promise<void> | undefined

    const ready = (async () => {
      await pendingCloses.get(port.id)
      if (disposed) return

      attemptedOpen = true
      await port.open()
    })()

    return {
      ready,
      release() {
        if (cleanup) return cleanup

        disposed = true
        const closing = ready
          .catch(() => {})
          .then(async () => {
            if (attemptedOpen) await port.close()
          })
          .catch(() => {
            // A disconnected input may reject close().
          })
        cleanup = closing
        pendingCloses.set(port.id, closing)
        void closing.then(() => {
          if (pendingCloses.get(port.id) === closing) pendingCloses.delete(port.id)
        })
        return closing
      },
    }
  }
}
