import { percent, SHOW_SCORE, visibleObjects } from '@/lib/recognition'

// An image with a box around each detected object. Boxes are stored as fractions of the image and placed in percent
// of the wrapper, which is exactly the image's size, so they stay on target at any screen width.
export default function Detections({ src, alt, objects, minScore = SHOW_SCORE }) {
  return (
    <div className="relative w-full overflow-hidden rounded-md border bg-muted">
      <img src={src} alt={alt} className="block h-auto w-full" />
      {visibleObjects(objects, minScore).map((o, i) => (
        <div
          key={i}
          className="pointer-events-none absolute border-2 border-online"
          style={{ left: `${o.box.x * 100}%`, top: `${o.box.y * 100}%`, width: `${o.box.w * 100}%`, height: `${o.box.h * 100}%` }}
        >
          <span className="absolute top-0 left-0 bg-black/75 px-1 text-[11px] leading-4 whitespace-nowrap text-white">
            {o.label} {percent(o.score)}
          </span>
        </div>
      ))}
    </div>
  )
}
