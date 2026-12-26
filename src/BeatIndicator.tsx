import { memo, useEffect, useState } from 'react'
import { METERS, type Meter } from './audio/meter'

type BeatIndicatorProps = {
  meter: Meter
  readPosition?: () => number | null
}

export const BeatIndicator = memo(function BeatIndicator({ meter, readPosition }: BeatIndicatorProps) {
  const [position, setPosition] = useState<number | null>(null)

  useEffect(() => {
    if (!readPosition) return
    let previous: number | null = null
    let frame: number
    const draw = () => {
      const next = readPosition()
      if (next !== previous) {
        previous = next
        setPosition(next)
      }
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [readPosition])

  return (
    <ol className="beat-strip" aria-label={meter === '6/8' ? 'Eighth-note positions' : 'Beats'}>
      {METERS[meter].accents.map((accent, index) => (
        <li key={index} data-accent={accent} aria-current={position === index ? 'step' : undefined}>
          {index + 1}
          {accent !== 'normal' && <span className="visually-hidden"> {accent} accent</span>}
        </li>
      ))}
    </ol>
  )
})
