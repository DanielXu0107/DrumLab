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

type InputPort = MidiPortOperations & Pick<MIDIInput,
  'state' | 'connection' | 'addEventListener' | 'removeEventListener'>

// One subscription belongs to one connection, even if the browser reuses the port.
export function listenToMidiInput(
  input: InputPort,
  openInput: ReturnType<typeof createMidiInputOpener>,
  handlers: {
    message: (event: MIDIMessageEvent) => void
    opened: () => void
    failed: () => void
    disconnected: () => void
  },
) {
  const connection = openInput(input)
  let released = false
  let listening = false

  function release() {
    if (released) return
    released = true
    input.removeEventListener('statechange', checkConnection)
    input.removeEventListener('midimessage', handlers.message)
    void connection.release()
  }

  function checkConnection() {
    if (input.state === 'disconnected' || (listening && input.connection === 'closed')) {
      release()
      handlers.disconnected()
    }
  }

  input.addEventListener('statechange', checkConnection)
  void connection.ready.then(
    () => {
      if (released) return
      if (input.connection !== 'open') {
        handlers.failed()
        return
      }
      // Adding a message listener can itself open a port.
      input.addEventListener('midimessage', handlers.message)
      listening = true
      handlers.opened()
    },
    () => {
      if (!released) handlers.failed()
    },
  )
  return release
}
