import { useEffect, useRef, type Ref } from 'react'
import './cover.css'

const ART = '/brand/run'

/**
 * The poster, alive. One still picture of him and a sheet of drawings for all
 * that the wind has hold of, shown one after another by the stylesheet: no code
 * runs here but a glance at the mouse. `mouth` is where the gun points out of.
 */
export function Cover({ mouth }: { mouth: Ref<HTMLElement> }) {
  const box = useRef<HTMLDivElement>(null)

  // With a mouse, the moon, the city and the man are at different distances. A few pixels, on twos.
  useEffect(() => {
    if (!matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return
    let last = 0
    const look = (e: PointerEvent) => {
      if (e.timeStamp - last < 80) return
      last = e.timeStamp
      box.current?.style.setProperty('--px', (1 - (2 * e.clientX) / innerWidth).toFixed(2))
      box.current?.style.setProperty('--py', (1 - (2 * e.clientY) / innerHeight).toFixed(2))
    }
    addEventListener('pointermove', look, { passive: true })
    return () => removeEventListener('pointermove', look)
  }, [])

  return (
    <div ref={box} className="cover">
      <div className="cover-moon" />
      <div className="cover-city" />
      <i className="cover-bit ash a" />
      <i className="cover-bit ash b" />
      <i className="cover-bit ash c" />
      <i className="cover-bit ash d" />
      <div className="cover-him">
        <i className="cover-bit tails" />
        <picture>
          <source media="(max-aspect-ratio: 9/10) and (min-width: 640px)" srcSet={`${ART}/him-tall-2x.webp`} width={1960} height={2088} />
          <source media="(max-aspect-ratio: 9/10)" srcSet={`${ART}/him-tall.webp`} width={980} height={1044} />
          <img
            src={`${ART}/him-wide.webp`}
            srcSet={`${ART}/him-wide.webp, ${ART}/him-wide-2x.webp 2x`}
            width={1225}
            height={915}
            fetchPriority="high"
            draggable={false}
            alt="John Wicked: long black hair, a red blindfold, a sack with a lit fuse over his shoulder, and a silenced pistol pointed straight at you. His dog sits beside him, perfectly calm."
          />
        </picture>
        <i className="cover-bit tie" />
        <i className="cover-bit hair" />
        <i className="cover-bit wag" />
        <i className="cover-bit flame" />
        <i className="cover-spark a" />
        <i className="cover-spark b" />
        <i className="cover-spark c" />
        <i ref={mouth} className="cover-mouth" />
      </div>
      <i className="cover-bit shell a" />
      <i className="cover-bit shell b" />
      <i className="cover-bit shell c" />
      <i className="cover-bit shell d" />
    </div>
  )
}
