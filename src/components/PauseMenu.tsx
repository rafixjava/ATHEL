interface PauseMenuProps {
  muted: boolean;
  graphicsPresetLabel: string;
  hasActiveMission: boolean;
  saveStatus: { text: string; isError: boolean } | null;
  onResume: () => void;
  onOpenMap: () => void;
  onOpenSettings: () => void;
  onOpenTutorial: () => void;
  onSaveGame: () => void;
  onLoadGame: () => void;
  onRestartMission: () => void;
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
  ['1', 'Slow Time (shatters Boss Aegis)'],
  ['2', 'Rewind last 5s (shatters Boss Aegis)'],
  ['3', 'Phase Shift (shared Echo Realm)'],
  ['4', 'Hero 5th-Dim Power (Echo / Gravity / Prob)'],
  ['F1 / F2 / F3', 'Switch: Meridian / Bastion / Vesper'],
  ['R', 'Hero Switch Radial Menu (slow-mo)'],
  ['M', 'World Map & Story Mission Launcher'],
  ['Enter / X', 'Advance / Skip story dialogue'],
  ['F5 / F9', 'Quick-Save / Quick-Load in browser'],
  ['B', 'Spawn test enemies ahead'],
  ['H', 'Hide / show controls bar'],
  ['Esc', 'Close Map/Wheel or Pause / Resume'],
];

export function PauseMenu({
  muted,
  graphicsPresetLabel,
  hasActiveMission,
  saveStatus,
  onResume,
  onOpenMap,
  onOpenSettings,
  onOpenTutorial,
  onSaveGame,
  onLoadGame,
  onRestartMission,
  onResetSpawn,
  onToggleMute,
}: PauseMenuProps) {
  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(6, 11, 20, 0.72)' }}
    >
      <div
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-xl border border-white/12 p-6 text-slate-100 shadow-2xl"
        style={{ backgroundColor: 'rgba(12, 19, 32, 0.96)' }}
      >
        <div className="font-display text-2xl font-bold tracking-wide text-white">
          Paused
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Graphics: {graphicsPresetLabel} &middot; Solis Prime Story
        </p>

        {saveStatus && (
          <div
            className={`mt-3 rounded-md border px-3 py-1.5 text-xs font-medium ${
              saveStatus.isError
                ? 'border-rose-400/50 bg-rose-950/60 text-rose-200'
                : 'border-emerald-400/45 bg-emerald-950/50 text-emerald-200'
            }`}
          >
            {saveStatus.text}
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={onResume}
            className="w-full cursor-pointer rounded-md bg-sky-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-300"
          >
            Resume
          </button>
          <button
            type="button"
            onClick={onOpenMap}
            className="w-full cursor-pointer rounded-md border border-sky-400/40 bg-sky-500/15 px-4 py-2 text-sm font-medium text-sky-100 transition-colors hover:bg-sky-500/25"
          >
            World Map &amp; Missions (M)
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenSettings}
              className="cursor-pointer rounded-md border border-white/15 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
            >
              Settings &amp; Keys
            </button>
            <button
              type="button"
              onClick={onOpenTutorial}
              className="cursor-pointer rounded-md border border-white/15 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
            >
              Tutorial
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onSaveGame}
              className="cursor-pointer rounded-md border border-white/15 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
            >
              Save Game (F5)
            </button>
            <button
              type="button"
              onClick={onLoadGame}
              className="cursor-pointer rounded-md border border-white/15 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
            >
              Load Game (F9)
            </button>
          </div>
          {hasActiveMission && (
            <button
              type="button"
              onClick={onRestartMission}
              className="w-full cursor-pointer rounded-md border border-amber-400/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/20"
            >
              Restart Active Mission
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onResetSpawn}
              className="cursor-pointer rounded-md border border-white/15 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
            >
              Return to Spawn
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="cursor-pointer rounded-md border border-white/15 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
            >
              Audio: {muted ? 'Muted' : 'On'}
            </button>
          </div>
        </div>

        <div className="mt-5 border-t border-white/10 pt-4">
          <div className="mb-2 text-xs font-semibold tracking-wider text-slate-300">
            Controls
          </div>
          <div className="space-y-1 text-[11px]">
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
