import { basicRockGroove } from './data/basicRockGroove'
import { basicSixEight } from './data/basicSixEight'
import { quarterNoteFoundation } from './data/quarterNoteFoundation'
import type { Exercise } from './types'

export const EXERCISE_LIBRARY: readonly Exercise[] = [
  basicRockGroove,
  quarterNoteFoundation,
  basicSixEight,
]
