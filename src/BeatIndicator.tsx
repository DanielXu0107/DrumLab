import { memo, useEffect, useState } from 'react'
import { METERS, type Meter } from './audio/meter'
import { positionAccents, type BeatPosition, type CountInBars, type Subdivision } from './audio/rhythm'

type BeatIndicatorProps = {
  meter: Meter
  subdivision: Subdivision
  countingBars: CountInBars
  readPosition?: () => BeatPosition | null
}

export const BeatIndicator = memo(function BeatIndicator({
  meter, subdivision, countingBars, readPosition,
}: BeatIndicatorProps) {
  const [position, setPosition] = useState<BeatPosition | null>(null)
  const counting = countingBars > 0 && position?.countInBar !== null
  const accents = counting ? METERS[meter].accents : positionAccents(meter, subdivision)
  const bar = position?.countInBar ?? 1
  const beat = (position?.index ?? 0) + 1

  useEffect(() => {
    if (!readPosition) return
    let previous: BeatPosition | null = null
    let frame: number
    const draw = () => {
      const next = readPosition()
      if (next?.index !== previous?.index || next?.countInBar !== previous?.countInBar) {
        previous = next
        setPosition(next)
      }
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [readPosition])

  return (
    <>
      <ol className="beat-strip" aria-label={meter === '6/8' ? 'Eighth-note positions' : 'Beats'}>
        {accents.map((accent, index) => (
          <li key={index} data-accent={accent ?? 'silent'} aria-current={position?.index === index ? 'step' : undefined}>
            {index + 1}
            {accent !== 'normal' && (
              <span className="visually-hidden">{accent ? ` ${accent} accent` : ' silent'}</span>
            )}
          </li>
        ))}
      </ol>
      {counting && (
        <div className="count-progress">
          <span>Bar {bar} of {countingBars}</span>
          <progress
            aria-label="Count-in progress"
            value={position ? (bar - 1) * accents.length + beat : 0}
            max={countingBars * accents.length}
          />
          <span>Beat {beat} of {accents.length}</span>
        </div>
      )}
    </>
  )
})
