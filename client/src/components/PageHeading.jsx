// Title block at the top of each page: small label, large glowing heading, one-line description.
export default function PageHeading({ eyebrow, title, description, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pt-8 pb-6">
      <div className="min-w-0 space-y-2">
        {eyebrow && (
          <p className="font-mono text-[11px] font-medium tracking-[0.2em] text-muted-foreground uppercase">{eyebrow}</p>
        )}
        <h2 className="glow-text text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
        {description && <p className="max-w-xl text-sm text-muted-foreground sm:text-base">{description}</p>}
      </div>
      {children}
    </div>
  )
}
