import { Annotation, Beam, Dot, Formatter, Renderer, Stave, StaveNote, Voice } from 'vexflow/bravura'
import { beamGroups, type Score, type StaffVoice } from './notation'
import { TICKS_PER_QUARTER } from './types'

function makeNotes({ up, symbols }: StaffVoice, split: boolean) {
  return symbols.map(({ hits, ticks }) => {
    const dotted = ticks === TICKS_PER_QUARTER * 1.5
    const value = dotted ? '4d' : String(4 * TICKS_PER_QUARTER / ticks)
    const keys = hits.map(h => h.key + (h.cross ? '/X2' : ''))
    const note = new StaveNote({
      clef: 'percussion', stemDirection: up ? 1 : -1,
      keys: keys.length ? keys : [split ? up ? 'e/5' : 'g/4' : 'b/4'],
      duration: keys.length ? value : value + 'r',
    })
    if (dotted) Dot.buildAndAttach([note], { all: true })
    hits.forEach(({ mark }, i) => {
      if (mark) note.addModifier(new Annotation(mark).setFont('Arial', 10, 'bold')
        .setVerticalJustification(up ? 'top' : 'bottom'), i)
    })
    return note
  })
}

export function engrave(host: HTMLDivElement, score: Score) {
  const [numBeats, beatValue] = score.meter.split('/').map(Number)
  score.measures.forEach((layers, index) => {
    const container = document.createElement('div')
    host.append(container)
    container.dataset.measure = String(index + 1)
    container.setAttribute('role', 'img')
    container.setAttribute('aria-label', 'Measure ' + (index + 1) + '. ' + layers.map(layer =>
      layer.symbols.map(s => s.hits.map(({ event }) => [event.instrument, event.articulation].join(' ')).join(' + ')
        || 'rest').join(', ')).join('. '))
    const width = Math.max(370, 100 + Math.max(...layers.map(l => l.symbols.length)) * 40)
    const renderer = new Renderer(container, Renderer.Backends.SVG)
    renderer.resize(width, 184)
    const ctx = renderer.getContext()
    ctx.setFillStyle('#edf4ff').setStrokeStyle('#edf4ff')
    const stave = new Stave(12, 32, width - 24).addClef('percussion').addTimeSignature(score.meter)
    stave.setContext(ctx).draw()
    const beams: Beam[] = []
    const notes = layers.map(layer => makeNotes(layer, layers.length > 1))
    const voices = notes.map((row, i) => {
      for (const group of beamGroups(layers[i].symbols)) {
        beams.push(new Beam(group.map(n => row[n])))
      }
      return new Voice({ numBeats, beatValue }).addTickables(row)
    })
    new Formatter().joinVoices(voices).formatToStave(voices, stave)
    voices.forEach(v => v.draw(ctx, stave))
    beams.forEach(b => b.setContext(ctx).draw())
    notes.forEach((row, i) => row.forEach((note, j) => {
      const symbol = layers[i].symbols[j]
      const element = note.getSVGElement()
      // VexFlow combines simultaneous rests of equal length into one visible sign.
      if (!element && note.isRest() && note.renderOptions.draw === false) return
      if (!element) throw new Error('Missing engraved group')
      element.dataset.tick = String(symbol.tick)
      element.dataset.end = String(symbol.tick + symbol.ticks)
      element.dataset.eventIds = JSON.stringify(symbol.hits.map(h => h.event.id))
    }))
  })
}
