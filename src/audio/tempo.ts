export const MIN_BPM = 40
export const MAX_BPM = 240

export function isValidBpm(bpm: number) {
  return Number.isFinite(bpm) && bpm >= MIN_BPM && bpm <= MAX_BPM
}

export function beatInterval(bpm: number) {
  if (!isValidBpm(bpm)) throw new RangeError('BPM must be between 40 and 240.')
  return 60 / bpm
}
