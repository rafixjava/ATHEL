import React from 'react';
import { ChevronRight, FastForward } from 'lucide-react';

interface DialogueBoxProps {
  speaker: string;
  role: string;
  color: string;
  text: string;
  remaining: number;
  onAdvance: () => void;
  onSkip: () => void;
}

export const DialogueBox: React.FC<DialogueBoxProps> = ({
  speaker,
  role,
  color,
  text,
  remaining,
  onAdvance,
  onSkip,
}) => {
  return (
    <div className="pointer-events-auto fixed bottom-24 left-1/2 z-20 w-[min(640px,92vw)] -translate-x-1/2">
      <div
        className="rounded-lg border px-4 py-3 shadow-2xl"
        style={{
          backgroundColor: 'rgba(8, 12, 20, 0.92)',
          borderColor: 'rgba(148, 163, 184, 0.28)',
          borderLeftWidth: 4,
          borderLeftColor: color,
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-bold tracking-wide" style={{ color }}>
              {speaker}
            </span>
            <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
              {role}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSkip}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900/80 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-slate-300 uppercase hover:border-slate-500 hover:text-white"
            >
              <FastForward className="h-3 w-3" /> Skip · X
            </button>
            <button
              type="button"
              onClick={onAdvance}
              className="inline-flex items-center gap-1 rounded border border-sky-400/50 bg-sky-500/20 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-sky-100 uppercase hover:bg-sky-500/30"
            >
              {remaining > 1 ? 'Next' : 'Close'} · Enter <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        </div>
        <p className="mt-1.5 text-[13px] leading-relaxed text-slate-100">{text}</p>
      </div>
    </div>
  );
};
