import { useSyncExternalStore } from 'react'
import type { Exercise } from './exercises/types'
import type { StepGridModel } from './exercises/stepGrid'
import type { PracticeController } from './practice/controller'

const noSubscription = () => () => {}

export function useExerciseStep(controller: PracticeController | undefined, exercise: Exercise,
  practice: boolean | undefined, grid?: StepGridModel) {
  // The shared scheduler can poll much faster than the displayed steps change.
  return useSyncExternalStore(
    controller?.subscribe ?? noSubscription,
    () => {
      if (!controller || !grid) return -1
      if (practice) {
        const session = controller.getSession()
        const position = controller.exercisePosition()
        return session.phase !== 'idle' && session.phase !== 'completed' &&
          session.config.exercise?.id === exercise.id && position ? Math.floor(position.tick / grid.stepTicks) : -1
      }
      return controller.preview.currentStep(grid.stepTicks, grid.steps.length)
    },
    () => -1,
  )
}
