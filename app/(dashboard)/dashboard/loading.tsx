const bar = "animate-pulse rounded bg-muted";
const card = "rounded-xl border border-border bg-card p-5";

/** Skeleton with the same blocks as the panel, so nothing jumps when it loads. */
export default function DashboardLoading() {
  return (
    <div className="flex h-full flex-col" aria-busy="true">
      <div className="flex items-center justify-between gap-4 border-b border-border px-4 py-2.5 sm:px-8">
        <div className={`${bar} h-6 w-24`} />
        <div className={`${bar} h-8 w-56`} />
      </div>
      <div className="flex-1 space-y-8 overflow-hidden p-4 sm:px-8 sm:py-6">
        <div className={`${bar} h-4 w-72 max-w-full`} />

        {/* Result: one main number and two supporting ones */}
        <div>
          <div className={`${bar} h-5 w-24`} />
          <div className="mt-3 grid gap-4 lg:grid-cols-[1.4fr_1fr_1fr]">
            <div className={card}>
              <div className={`${bar} h-4 w-32`} />
              <div className={`${bar} mt-3 h-12 w-20`} />
              <div className={`${bar} mt-3 h-3 w-44`} />
            </div>
            {[0, 1].map((i) => (
              <div key={i} className={card}>
                <div className={`${bar} h-4 w-32`} />
                <div className={`${bar} mt-3 h-7 w-16`} />
                <div className={`${bar} mt-3 h-3 w-36`} />
              </div>
            ))}
          </div>
        </div>

        {/* Act now: one card with a list */}
        <div>
          <div className={`${bar} h-5 w-24`} />
          <div className={`${card} mt-3`}>
            <div className={`${bar} h-8 w-64 max-w-full`} />
            <div className="mt-4 grid gap-2 md:grid-cols-2">
              {[0, 1, 2, 3].map((i) => <div key={i} className={`${bar} h-12 rounded-lg`} />)}
            </div>
          </div>
        </div>

        {/* Health: a single line */}
        <div className={`${bar} h-4 w-64 max-w-full`} />

        {/* Funnel and origin */}
        <div className="grid gap-8 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i}>
              <div className={`${bar} h-5 w-32`} />
              <div className={`${card} mt-3 space-y-4`}>
                {[0, 1, 2].map((j) => <div key={j} className={`${bar} h-6`} />)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
