// Each Play or Resume owns a report. Never associate delayed callbacks with the latest run.
function installDiagnostics() {
  const history: object[] = []
  Object.defineProperty(window, 'drumLabAudio', {
    configurable: true,
    get: () => structuredClone({ latest: history.at(-1), history }),
  })
  let sequence = 0
  return (exercise: string, requestedBpm: number, volume: number, withClick: boolean) => {
    const report = {
      session: ++sequence, exercise, requestedBpm, volume, withClick,
      startedAt: new Date().toISOString(), phase: 'starting',
      generation: 0, effectiveBpm: 0, offset: 0, origin: null as number | null,
      firstTime: null as number | null, lastTime: null as number | null,
      expected: 0, scheduled: 0, skipped: 0, canceledDrums: 0, late: 0, recovered: 0,
      nextFrame: 0, firstTick: null as number | null,
      createdNodes: 0, startedSources: 0, endedSources: 0, stoppedSources: 0,
      disconnectedSources: 0, startState: '', state: '', startTime: 0, currentTime: 0,
      masterGain: 0, demoGain: 0, drumPeak: 0, outputPeak: 0, connected: false,
      connectedBeforeCleanup: false, completedAt: '', cleanedAt: '', stale: [] as string[],
      error: '',
    }
    history.push(report)
    if (history.length > 40) history.shift()
    return report
  }
}

export const debugSession = import.meta.env.DEV && typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('debugAudio') === '1'
  ? installDiagnostics() : undefined

export type PreviewReport = ReturnType<NonNullable<typeof debugSession>>
