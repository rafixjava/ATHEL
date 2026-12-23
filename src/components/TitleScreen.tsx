import { BookOpen, Settings } from 'lucide-react';

interface TitleScreenProps {
  hasSave: boolean;
  graphicsPresetLabel: string;
  onStart: () => void;
  onContinue: () => void;
  onOpenSettings: () => void;
  onOpenTutorial: () => void;
}

export function TitleScreen({
  hasSave,
  graphicsPresetLabel,
  onStart,
  onContinue,
  onOpenSettings,
  onOpenTutorial,
}: TitleScreenProps) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-8 md:p-12">
      {/* Rich atmospheric scrim for crisp title contrast over the sky & bay */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(105deg, rgba(6, 12, 22, 0.78) 0%, rgba(6, 12, 22, 0.34) 44%, rgba(6, 12, 22, 0.0) 74%)',
        }}
      />

      <div className="relative flex items-start justify-between gap-4">
        <div className="max-w-xl pt-6 md:pt-10">
          <div className="mb-3 flex items-center gap-3 text-xs font-medium tracking-[0.22em] text-sky-200/85 uppercase">
            <span>Aethel</span>
            <span className="h-1 w-1 rounded-full bg-sky-300/70" />
            <span>{graphicsPresetLabel} Preset</span>
          </div>

          {/* Bespoke inline SVG title lockup */}
          <svg
            viewBox="0 0 420 92"
            className="h-auto w-[280px] sm:w-[360px] md:w-[420px]"
            aria-label="AETHEL"
          >
            <defs>
              <linearGradient id="aethelWordGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="100%" stopColor="#B8D8F0" />
              </linearGradient>
            </defs>
            <path d="M4 66 L26 22 L48 66 L36 66 L26 45 L16 66 Z" fill="#4FD2FF" />
            <rect x="14" y="72" width="24" height="3" fill="#E2F2FF" opacity="0.85" />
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
            Soar across a 500 &times; 500 km world, defend Solis Prime across parallel realms, and command Meridian, Bastion, and Vesper.
          </p>

          <div className="pointer-events-auto mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onStart}
              className="cursor-pointer rounded-md bg-sky-400 px-7 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 whitespace-nowrap shrink-0"
            >
              {hasSave ? 'New Game' : 'Play'}
            </button>
            {hasSave && (
              <button
                type="button"
                onClick={onContinue}
                className="cursor-pointer rounded-md border border-sky-300/55 bg-slate-900/80 px-6 py-3 text-sm font-semibold text-sky-100 transition-colors hover:bg-slate-800/90 whitespace-nowrap shrink-0"
              >
                Continue Save
              </button>
            )}
            <button
              type="button"
              onClick={onOpenTutorial}
              className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-white/20 bg-slate-950/65 px-4 py-3 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800/85 whitespace-nowrap shrink-0"
            >
              <BookOpen className="h-4 w-4 text-sky-300" /> Tutorial
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-white/20 bg-slate-950/65 px-4 py-3 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800/85 whitespace-nowrap shrink-0"
            >
              <Settings className="h-4 w-4 text-sky-300" /> Settings
            </button>
          </div>
        </div>
      </div>

      {/* Flat subtle control hint */}
      <div className="relative text-xs tracking-wide text-slate-100/80">
        WASD Move &middot; F Flight &middot; F1–F3 / R Hero &middot; 1–4 Powers &middot; M Map &middot; F5/F9 Save/Load &middot; Esc Pause
      </div>
    </div>
  );
}
