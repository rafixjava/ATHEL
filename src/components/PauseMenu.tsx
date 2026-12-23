interface PauseMenuProps {
  muted: boolean;
  onResume: () => void;
  onResetSpawn: () => void;
  onToggleMute: () => void;
}

const CONTROL_ROWS: Array<[string, string]> = [
  ['W / A / S / D', 'Move or steer flight'],
  ['Shift', 'Sprint on ground / Boost in flight'],
  ['Space', 'Jump / Ascend (2x in air = Flight)'],
  ['C / Ctrl', 'Descend / Fast dive while falling'],
  ['F', 'Toggle Flight on / off'],
  ['Z', 'Toggle Walk / Jog on ground'],
  ['LMB (or J)', '3-hit Melee Combo'],
  ['RMB / E (or K)', 'Energy Blast (tap bolt / hold charge)'],
  ['Q (or Alt)', 'Dodge dash (brief i-frames)'],
  ['Tab / MMB (or T)', 'Toggle / Cycle Soft Lock-On'],
  ['1', 'Slow Time (enemies & shots)'],
  ['2', 'Rewind last 5 seconds (keeps energy spent)'],
  ['3', 'Phase Shift (normal / Echo Realm + rifts)'],
  ['B', 'Spawn test enemies ahead'],
  ['H', 'Hide / show controls bar'],
  ['Esc', 'Pause / Resume'],
];

export function PauseMenu({ muted, onResume, onResetSpawn, onToggleMute }: PauseMenuProps) {
  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center p-6"
      style={{ backgroundColor: 'rgba(6, 11, 20, 0.72)' }}
    >
      <div
        className="w-full max-w-md rounded-xl border border-white/12 p-7 text-slate-100 shadow-2xl"
        style={{ backgroundColor: 'rgba(12, 19, 32, 0.96)' }}
      >
        <div className="font-display text-2xl font-bold tracking-wide text-white">
          Paused
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Stage 3 &middot; Dimensional Powers
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full cursor-pointer rounded-md bg-sky-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-300"
          >
            Resume
          </button>
          <button
            type="button"
            onClick={onResetSpawn}
            className="w-full cursor-pointer rounded-md border border-white/15 px-4 py-2.5 text-sm font-medium text-slate-100 transition-colors hover:bg-white/10"
          >
            Return to Vance Overlook
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="w-full cursor-pointer rounded-md border border-white/15 px-4 py-2.5 text-sm font-medium text-slate-100 transition-colors hover:bg-white/10"
          >
            Audio: {muted ? 'Muted' : 'On'}
          </button>
        </div>

        <div className="mt-6 border-t border-white/10 pt-5">
          <div className="mb-2.5 text-xs font-semibold tracking-wider text-slate-300">
            Controls
          </div>
          <div className="space-y-1.5 text-xs">
            {CONTROL_ROWS.map(([key, action]) => (
              <div key={key} className="flex items-center justify-between gap-4">
                <span className="font-mono-data text-sky-300">{key}</span>
                <span className="text-right text-slate-300">{action}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
