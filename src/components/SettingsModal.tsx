import { useEffect, useState } from 'react';
import { Keyboard, Monitor, RotateCcw, Volume2, X } from 'lucide-react';
import {
  ACTION_LABELS,
  DEFAULT_KEY_BINDINGS,
  formatKeyCode,
  GRAPHICS_PRESET_INFO,
  type BindableAction,
  type GameSettings,
  type GraphicsPreset,
} from '../game/core/settings';

interface SettingsModalProps {
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  onClose: () => void;
}

const PRESETS: GraphicsPreset[] = ['low', 'medium', 'high'];

export function SettingsModal({ settings, onChange, onClose }: SettingsModalProps) {
  const [tab, setTab] = useState<'graphics' | 'controls'>('graphics');
  const [listeningAction, setListeningAction] = useState<BindableAction | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!listeningAction) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setListeningAction(null);
        setConflictMsg(null);
        return;
      }
      if (e.code === 'Enter') {
        setListeningAction(null);
        return;
      }
      // Check if another action already uses this key and swap cleanly so no action becomes unbound
      const nextBindings = { ...settings.bindings };
      const existingAction = (Object.keys(nextBindings) as BindableAction[]).find(
        (k) => k !== listeningAction && nextBindings[k] === e.code,
      );
      const prevCode = nextBindings[listeningAction];
      nextBindings[listeningAction] = e.code;
      if (existingAction) {
        nextBindings[existingAction] = prevCode;
        const swappedLabel = ACTION_LABELS.find((a) => a.action === existingAction)?.label ?? existingAction;
        setConflictMsg(`Swapped ${formatKeyCode(e.code)} with "${swappedLabel}".`);
      } else {
        setConflictMsg(null);
      }
      onChange({ ...settings, bindings: nextBindings });
      setListeningAction(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listeningAction, settings, onChange]);

  const groups = ['Movement', 'Combat', 'Powers & Heroes', 'Story & System'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(5, 8, 14, 0.84)' }}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-400/25 shadow-2xl"
        style={{ backgroundColor: 'rgba(11, 16, 26, 0.98)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-700/60 px-5 py-3.5">
          <div>
            <h2 className="font-display text-lg font-bold tracking-wide text-white">Settings</h2>
            <p className="text-[11px] text-slate-400">
              Graphics presets, audio, and key rebinding (auto-saved)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-md border border-slate-700 bg-slate-900/70 p-1.5 text-slate-300 hover:border-slate-500 hover:text-white"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-slate-700/60 px-5 py-2.5">
          <button
            type="button"
            onClick={() => {
              setListeningAction(null);
              setTab('graphics');
            }}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'graphics'
                ? 'border-sky-400/60 bg-sky-500/20 text-sky-100'
                : 'border-slate-700 bg-slate-900/50 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Monitor className="h-3.5 w-3.5" /> Graphics &amp; Audio
          </button>
          <button
            type="button"
            onClick={() => setTab('controls')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'controls'
                ? 'border-sky-400/60 bg-sky-500/20 text-sky-100'
                : 'border-slate-700 bg-slate-900/50 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Keyboard className="h-3.5 w-3.5" /> Key Rebinding
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto px-5 py-4">
          {tab === 'graphics' ? (
            <div className="space-y-5">
              <div>
                <div className="mb-2 text-xs font-bold tracking-[0.14em] text-slate-300 uppercase">
                  Graphics Preset
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {PRESETS.map((preset) => {
                    const info = GRAPHICS_PRESET_INFO[preset];
                    const active = settings.graphicsPreset === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => onChange({ ...settings, graphicsPreset: preset })}
                        className={`cursor-pointer rounded-lg border p-3 text-left transition-colors ${
                          active
                            ? 'border-sky-400 bg-sky-500/18 text-white'
                            : 'border-slate-700 bg-slate-900/60 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold">{info.label}</span>
                          {preset === 'medium' && (
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-semibold text-sky-300 uppercase">
                              60 FPS
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] leading-snug text-slate-400">{info.detail}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-slate-700/60 pt-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] text-slate-300 uppercase">
                    <Volume2 className="h-3.5 w-3.5 text-sky-300" /> Master Volume
                  </span>
                  <span className="font-mono-data text-xs text-slate-200">
                    {settings.muted ? 'Muted' : `${Math.round(settings.volume * 100)}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={settings.muted ? 0 : Math.round(settings.volume * 100)}
                  onChange={(e) => {
                    const nextVol = Number(e.target.value) / 100;
                    onChange({ ...settings, volume: nextVol, muted: nextVol === 0 });
                  }}
                  className="w-full cursor-pointer accent-sky-400"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] text-slate-400">
                  {listeningAction
                    ? 'Press any key to assign (Esc to cancel)...'
                    : 'Click any binding button to rebind. Duplicate keys swap cleanly.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setListeningAction(null);
                    setConflictMsg('Restored default key bindings.');
                    onChange({ ...settings, bindings: { ...DEFAULT_KEY_BINDINGS } });
                  }}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-slate-600 bg-slate-900/70 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-slate-400"
                >
                  <RotateCcw className="h-3 w-3" /> Reset Defaults
                </button>
              </div>

              {conflictMsg && (
                <div className="rounded border border-sky-400/35 bg-sky-950/50 px-3 py-1.5 text-[11px] text-sky-200">
                  {conflictMsg}
                </div>
              )}

              {groups.map((group) => (
                <div key={group}>
                  <div className="mb-1.5 text-[10px] font-bold tracking-[0.16em] text-slate-400 uppercase">
                    {group}
                  </div>
                  <div className="space-y-1.5">
                    {ACTION_LABELS.filter((a) => a.group === group).map(({ action, label }) => {
                      const listening = listeningAction === action;
                      return (
                        <div
                          key={action}
                          className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-900/55 px-3 py-1.5 text-xs"
                        >
                          <span className="text-slate-200">{label}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setConflictMsg(null);
                              setListeningAction(listening ? null : action);
                            }}
                            className={`font-mono-data min-w-[78px] cursor-pointer rounded border px-2.5 py-0.5 text-center text-[11px] font-semibold transition-colors ${
                              listening
                                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                : 'border-slate-600 bg-slate-950 text-sky-300 hover:border-sky-400'
                            }`}
                          >
                            {listening ? 'Press key…' : formatKeyCode(settings.bindings[action])}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
