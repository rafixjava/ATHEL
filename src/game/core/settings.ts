export type GraphicsPreset = 'low' | 'medium' | 'high';

export type BindableAction =
  | 'forward'
  | 'backward'
  | 'left'
  | 'right'
  | 'jump'
  | 'descend'
  | 'sprint'
  | 'flightToggle'
  | 'walkToggle'
  | 'melee'
  | 'blast'
  | 'dodge'
  | 'lockOn'
  | 'timeSlow'
  | 'rewind'
  | 'phaseShift'
  | 'signature'
  | 'heroWheel'
  | 'worldMap'
  | 'quickSave'
  | 'quickLoad';

export type KeyBindings = Record<BindableAction, string>;

export interface GameSettings {
  version: 1;
  graphicsPreset: GraphicsPreset;
  volume: number; // 0..1
  muted: boolean;
  tutorialSeen: boolean;
  bindings: KeyBindings;
}

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  descend: 'KeyC',
  sprint: 'ShiftLeft',
  flightToggle: 'KeyF',
  walkToggle: 'KeyZ',
  melee: 'KeyJ',
  blast: 'KeyE',
  dodge: 'KeyQ',
  lockOn: 'Tab',
  timeSlow: 'Digit1',
  rewind: 'Digit2',
  phaseShift: 'Digit3',
  signature: 'Digit4',
  heroWheel: 'KeyR',
  worldMap: 'KeyM',
  quickSave: 'F5',
  quickLoad: 'F9',
};

export const ACTION_LABELS: Array<{ action: BindableAction; label: string; group: string }> = [
  { action: 'forward', label: 'Move Forward', group: 'Movement' },
  { action: 'backward', label: 'Move Back', group: 'Movement' },
  { action: 'left', label: 'Move Left', group: 'Movement' },
  { action: 'right', label: 'Move Right', group: 'Movement' },
  { action: 'jump', label: 'Jump / Ascend', group: 'Movement' },
  { action: 'descend', label: 'Descend / Dive', group: 'Movement' },
  { action: 'sprint', label: 'Sprint / Boost', group: 'Movement' },
  { action: 'flightToggle', label: 'Toggle Flight', group: 'Movement' },
  { action: 'walkToggle', label: 'Walk / Jog Toggle', group: 'Movement' },
  { action: 'melee', label: 'Melee Combo (alt LMB)', group: 'Combat' },
  { action: 'blast', label: 'Energy Blast (alt RMB)', group: 'Combat' },
  { action: 'dodge', label: 'Dodge Dash', group: 'Combat' },
  { action: 'lockOn', label: 'Lock-On Target', group: 'Combat' },
  { action: 'timeSlow', label: 'Slow Time', group: 'Powers & Heroes' },
  { action: 'rewind', label: 'Rewind 5s', group: 'Powers & Heroes' },
  { action: 'phaseShift', label: 'Phase Shift', group: 'Powers & Heroes' },
  { action: 'signature', label: '5th-Dim Signature', group: 'Powers & Heroes' },
  { action: 'heroWheel', label: 'Hero Radial Menu', group: 'Powers & Heroes' },
  { action: 'worldMap', label: 'World Map / Missions', group: 'Story & System' },
  { action: 'quickSave', label: 'Quick-Save', group: 'Story & System' },
  { action: 'quickLoad', label: 'Quick-Load', group: 'Story & System' },
];

export const GRAPHICS_PRESET_INFO: Record<
  GraphicsPreset,
  {
    label: string;
    detail: string;
    maxPixelRatio: number;
    shadows: boolean;
    shadowMapSize: number;
    bloom: boolean;
    bloomStrength: number;
    bloomRadius: number;
    bloomThreshold: number;
    windParticleOpacity: number;
    maxChunksPerFrame: number;
  }
> = {
  low: {
    label: 'Low',
    detail: 'Fastest · No shadows, no bloom, 1× res',
    maxPixelRatio: 1,
    shadows: false,
    shadowMapSize: 512,
    bloom: false,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 1,
    windParticleOpacity: 0.4,
    maxChunksPerFrame: 4,
  },
  medium: {
    label: 'Medium',
    detail: 'Balanced 60 FPS · Soft shadows & subtle bloom',
    maxPixelRatio: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    bloom: true,
    bloomStrength: 0.2,
    bloomRadius: 0.5,
    bloomThreshold: 0.9,
    windParticleOpacity: 0.72,
    maxChunksPerFrame: 6,
  },
  high: {
    label: 'High',
    detail: 'Crisp · 2048px shadows, full bloom & hi-DPI',
    maxPixelRatio: 2,
    shadows: true,
    shadowMapSize: 2048,
    bloom: true,
    bloomStrength: 0.28,
    bloomRadius: 0.62,
    bloomThreshold: 0.85,
    windParticleOpacity: 0.95,
    maxChunksPerFrame: 8,
  },
};

const SETTINGS_KEY = 'aethel_settings_v1';

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl';
  if (code === 'AltLeft' || code === 'AltRight') return 'Alt';
  if (code === 'Space') return 'Space';
  if (code === 'ArrowUp') return '↑';
  if (code === 'ArrowDown') return '↓';
  if (code === 'ArrowLeft') return '←';
  if (code === 'ArrowRight') return '→';
  return code;
}

export function getDefaultSettings(): GameSettings {
  return {
    version: 1,
    graphicsPreset: 'medium',
    volume: 0.75,
    muted: false,
    tutorialSeen: false,
    bindings: { ...DEFAULT_KEY_BINDINGS },
  };
}

export function loadSettings(): GameSettings {
  const defaults = getDefaultSettings();
  try {
    if (typeof window === 'undefined' || !window.localStorage) return defaults;
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    const obj = parsed as Record<string, unknown>;

    const preset: GraphicsPreset =
      obj.graphicsPreset === 'low' ||
      obj.graphicsPreset === 'medium' ||
      obj.graphicsPreset === 'high'
        ? obj.graphicsPreset
        : 'medium';
    const volume =
      typeof obj.volume === 'number' && Number.isFinite(obj.volume)
        ? Math.max(0, Math.min(1, obj.volume))
        : defaults.volume;
    const muted = Boolean(obj.muted);
    const tutorialSeen = Boolean(obj.tutorialSeen);

    const bindings: KeyBindings = { ...DEFAULT_KEY_BINDINGS };
    if (obj.bindings && typeof obj.bindings === 'object') {
      const b = obj.bindings as Record<string, unknown>;
      for (const key of Object.keys(DEFAULT_KEY_BINDINGS) as BindableAction[]) {
        if (typeof b[key] === 'string' && b[key].length > 0 && b[key].length < 24) {
          bindings[key] = b[key];
        }
      }
    }

    return { version: 1, graphicsPreset: preset, volume, muted, tutorialSeen, bindings };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    }
  } catch {
    // Gracefully ignore storage quota / sandbox restrictions
  }
}
