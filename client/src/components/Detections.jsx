import { percent, SHOW_SCORE, visibleObjects } from '@/lib/recognition'

// An image with a box around each detected object. Boxes are stored as fractions of the image and placed in percent
// of the wrapper, which is exactly the image's size, so they stay on target at any screen width.
export default function Detections({ src, alt, objects, minScore = SHOW_SCORE }) {
  return (
    <div className="relative w-full overflow-hidden rounded-xl border border-white/10 bg-black">
      <img src={src} alt={alt} className="block h-auto w-full" />
      {visibleObjects(objects, minScore).map((o, i) => (
        <div
          key={i}
          className="pointer-events-none absolute rounded-sm border-2 border-white shadow-[0_0_14px_oklch(1_0_0/55%),inset_0_0_14px_oklch(1_0_0/25%)]"
          style={{ left: `${o.box.x * 100}%`, top: `${o.box.y * 100}%`, width: `${o.box.w * 100}%`, height: `${o.box.h * 100}%` }}
        >
          <span className="absolute -top-px -left-px rounded-br-md bg-white px-1.5 text-[11px] leading-5 font-semibold whitespace-nowrap text-black">
            {o.label} {percent(o.score)}
          </span>
        </div>
      ))}
    </div>
  )
}
