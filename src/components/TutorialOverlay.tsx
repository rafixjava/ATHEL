import { useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { formatKeyCode, type KeyBindings } from '../game/core/settings';

interface TutorialOverlayProps {
  bindings: KeyBindings;
  onClose: () => void;
}

export function TutorialOverlay({ bindings, onClose }: TutorialOverlayProps) {
  const [step, setStep] = useState(0);
  const k = (a: keyof KeyBindings) => formatKeyCode(bindings[a]);

  const cards = [
    {
      badge: '1 / 5 · Movement & Flight',
      title: 'Run, Climb, and Soar Across Aethel',
      body: `Move with ${k('forward')}${k('left')}${k('backward')}${k('right')}, hold ${k('sprint')} to sprint or boost, and tap ${k('walkToggle')} to walk. Press ${k('flightToggle')} (or double-tap ${k('jump')}) to fly. Hold ${k('descend')} in mid-air to dive headfirst toward the land below.`,
      tip: 'Smooth momentum carries you through turns, rooftops, and open arches.',
    },
    {
      badge: '2 / 5 · Combat',
      title: 'Chain Melee Combos & Charged Blasts',
      body: `Tap LMB (or ${k('melee')}) for a 3-hit melee combo. Tap RMB (or ${k('blast')}) for a quick homing bolt, or hold to charge a heavy blast. Press ${k('dodge')} to dodge red telegraph shots and ${k('lockOn')} to lock onto targets.`,
      tip: 'Energy regenerates automatically between bursts.',
    },
    {
      badge: '3 / 5 · Dimensional Powers',
      title: 'Bend Time and Phase Across Realms',
      body: `${k('timeSlow')} slows enemies and projectiles. ${k('rewind')} rewinds the last 5 seconds (restoring health and enemy states, including the boss, without refunding energy). ${k('phaseShift')} shifts Solis Prime into the parallel Echo Realm.`,
      tip: 'Floating rifts inside the Echo Realm act as fast sky-shortcuts.',
    },
    {
      badge: '4 / 5 · Three Heroes',
      title: 'Switch Heroes Anytime',
      body: `Switch between Meridian (Echo copy), Bastion (Gravity pull/lift/slam), and Vesper (Probability blink) with F1–F3 or the ${k('heroWheel')} radial wheel. Activate each hero’s unique 5th-dimension power with ${k('signature')}.`,
      tip: 'Each hero keeps their own health, energy, and cooldowns.',
    },
    {
      badge: '5 / 5 · Story & Saves',
      title: 'Explore Solis Prime & Save Anytime',
      body: `Press ${k('worldMap')} to open the World Map and launch any of the 3 story missions—or fly straight into their glowing beacon columns. Press ${k('quickSave')} to save and ${k('quickLoad')} to load in your browser.`,
      tip: 'Checkpoints auto-save automatically during missions.',
    },
  ];

  const current = cards[step];
  const isLast = step === cards.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(5, 8, 14, 0.8)' }}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-sky-400/35 p-6 text-slate-100 shadow-2xl"
        style={{ backgroundColor: 'rgba(11, 16, 26, 0.98)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[10px] font-bold tracking-[0.18em] text-sky-300 uppercase">
              {current.badge}
            </div>
            <h2 className="font-display mt-1 text-xl font-bold text-white">{current.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tutorial"
            className="cursor-pointer rounded-md border border-slate-700 bg-slate-900/70 p-1.5 text-slate-300 hover:border-slate-500 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-200">{current.body}</p>
        <div className="mt-3 rounded-md border border-slate-700/70 bg-slate-950/70 px-3 py-2 text-xs text-slate-400">
          {current.tip}
        </div>

        {/* Step dots */}
        <div className="mt-5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer text-xs font-medium text-slate-400 hover:text-slate-200"
          >
            Skip Tutorial
          </button>

          <div className="flex items-center gap-1.5">
            {cards.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Tutorial step ${i + 1}`}
                onClick={() => setStep(i)}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  i === step ? 'w-6 bg-sky-400' : 'w-2 bg-slate-600 hover:bg-slate-400'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((s) => s - 1)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-900/70 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Back
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) onClose();
                else setStep((s) => s + 1);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-sky-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-300"
            >
              {isLast ? 'Got It' : 'Next'} {!isLast && <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
