interface TitleScreenProps {
  onStart: () => void;
}

export function TitleScreen({ onStart }: TitleScreenProps) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-8 md:p-12">
      {/* Subtle top-left gradient scrim for crisp legibility over bright sky */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(105deg, rgba(7, 14, 24, 0.72) 0%, rgba(7, 14, 24, 0.28) 42%, rgba(7, 14, 24, 0.0) 70%)',
        }}
      />

      <div className="relative max-w-xl pt-6 md:pt-12">
        <div className="mb-3 text-xs font-medium tracking-[0.22em] text-sky-200/85">
          Stage 3 · Dimensional Powers
        </div>

        {/* Bespoke inline SVG title lockup */}
        <svg
          viewBox="0 0 420 92"
          className="h-auto w-[280px] sm:w-[360px] md:w-[410px]"
          aria-label="AETHEL"
        >
          <defs>
            <linearGradient id="aethelWordGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#B8D8F0" />
            </linearGradient>
          </defs>
          {/* Minimalist horizon chevron emblem */}
          <path
            d="M4 66 L26 22 L48 66 L36 66 L26 45 L16 66 Z"
            fill="#4FD2FF"
          />
          <rect x="14" y="72" width="24" height="3" fill="#E2F2FF" opacity="0.8" />
          <text
            x="64"
            y="68"
            fill="url(#aethelWordGrad)"
            fontFamily="Oxanium, sans-serif"
            fontSize="68"
            fontWeight="700"
            letterSpacing="6"
          >
            AETHEL
          </text>
        </svg>

        <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-200/90 md:text-base">
          A 500 &times; 500 km procedural world built to run and soar across. Play as Meridian on the ridge overlooking Cobalt Bay.
        </p>

        <div className="pointer-events-auto mt-8 flex items-center gap-4">
          <button
            type="button"
            onClick={onStart}
            className="cursor-pointer rounded-md bg-sky-400 px-7 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 whitespace-nowrap shrink-0"
          >
            Start Game
          </button>
        </div>
      </div>

      {/* Single flat control-hint line */}
      <div className="relative text-xs tracking-wide text-slate-100/80">
        WASD Move &middot; F Flight &middot; 1 Slow Time &middot; 2 Rewind &middot; 3 Phase Shift &middot; LMB Melee &middot; RMB / E Blast &middot; Esc Pause
      </div>
    </div>
  );
}
