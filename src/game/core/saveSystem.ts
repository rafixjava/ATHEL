import { HERO_ROSTER } from '../../data/heroes';
import { MISSIONS } from '../../data/missions';
import { WORLD_CONFIG } from '../../data/worldConfig';

const SAVE_KEY = 'aethel_save_v1';
const SAVE_VERSION = 1;

export interface SavedHeroState {
  id: string;
  health: number;
  energy: number;
}

export interface SavedMissionState {
  completedIds: string[];
  activeMissionId: string | null;
  stepIndex: number;
  checkpointIndex: number;
}

export interface AethelSaveData {
  version: number;
  savedAt: string;
  activeHeroIndex: number;
  heroes: SavedHeroState[];
  player: {
    worldX: number;
    worldY: number;
    worldZ: number;
    yaw: number;
    isFlying: boolean;
  };
  realm: 'normal' | 'phase';
  enemiesDefeated: number;
  mission: SavedMissionState;
}

export interface LoadSaveResult {
  ok: boolean;
  data?: AethelSaveData;
  error?: string;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function hasSavedGame(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(SAVE_KEY) !== null;
  } catch {
    return false;
  }
}

export function writeSave(data: AethelSaveData): { ok: boolean; error?: string } {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ok: false, error: 'Browser storage unavailable.' };
    }
    const payload = JSON.stringify(data);
    window.localStorage.setItem(SAVE_KEY, payload);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not write save (storage full or blocked).' };
  }
}

/**
 * Loads and strictly validates the saved game state.
 * Safely rejects missing, malformed, wrong-version, NaN, or out-of-range saves without throwing.
 */
export function readSave(): LoadSaveResult {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ok: false, error: 'Browser storage unavailable.' };
    }
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) {
      return { ok: false, error: 'No saved game found.' };
    }

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Save file is corrupted (not an object).' };
    }
    const obj = parsed as Record<string, unknown>;
    if (obj.version !== SAVE_VERSION) {
      return { ok: false, error: 'Save version mismatch.' };
    }

    const activeHeroIndex = obj.activeHeroIndex;
    if (
      typeof activeHeroIndex !== 'number' ||
      !Number.isInteger(activeHeroIndex) ||
      activeHeroIndex < 0 ||
      activeHeroIndex >= HERO_ROSTER.length
    ) {
      return { ok: false, error: 'Corrupted hero selection in save.' };
    }

    if (!Array.isArray(obj.heroes) || obj.heroes.length !== HERO_ROSTER.length) {
      return { ok: false, error: 'Corrupted hero roster stats in save.' };
    }
    const validatedHeroes: SavedHeroState[] = [];
    for (let i = 0; i < HERO_ROSTER.length; i++) {
      const h = obj.heroes[i] as Record<string, unknown> | null;
      const spec = HERO_ROSTER[i];
      if (!h || typeof h !== 'object' || !isFiniteNum(h.health) || !isFiniteNum(h.energy)) {
        return { ok: false, error: 'Corrupted hero health/energy in save.' };
      }
      validatedHeroes.push({
        id: spec.id,
        health: Math.max(1, Math.min(spec.stats.maxHealth, h.health)),
        energy: Math.max(0, Math.min(spec.stats.maxEnergy, h.energy)),
      });
    }

    const p = obj.player as Record<string, unknown> | null;
    if (
      !p ||
      typeof p !== 'object' ||
      !isFiniteNum(p.worldX) ||
      !isFiniteNum(p.worldY) ||
      !isFiniteNum(p.worldZ) ||
      !isFiniteNum(p.yaw)
    ) {
      return { ok: false, error: 'Corrupted player position in save.' };
    }
    const limit = WORLD_CONFIG.playableLimit;
    const worldX = Math.max(-limit, Math.min(limit, p.worldX));
    const worldZ = Math.max(-limit, Math.min(limit, p.worldZ));
    const worldY = Math.max(WORLD_CONFIG.seaLevel, Math.min(1800, p.worldY));

    const realm: 'normal' | 'phase' = obj.realm === 'phase' ? 'phase' : 'normal';
    const enemiesDefeated =
      isFiniteNum(obj.enemiesDefeated) && obj.enemiesDefeated >= 0
        ? Math.floor(obj.enemiesDefeated)
        : 0;

    const m = obj.mission as Record<string, unknown> | null;
    const validMissionIds = new Set<string>(MISSIONS.map((spec) => spec.id));
    let completedIds: string[] = [];
    let activeMissionId: string | null = null;
    let stepIndex = 0;
    let checkpointIndex = 0;
    if (m && typeof m === 'object') {
      if (Array.isArray(m.completedIds)) {
        completedIds = m.completedIds.filter(
          (id): id is string => typeof id === 'string' && validMissionIds.has(id),
        );
      }
      if (typeof m.activeMissionId === 'string' && validMissionIds.has(m.activeMissionId)) {
        const spec = MISSIONS.find((ms) => ms.id === m.activeMissionId)!;
        activeMissionId = spec.id;
        stepIndex =
          isFiniteNum(m.stepIndex) && m.stepIndex >= 0
            ? Math.min(spec.steps.length - 1, Math.floor(m.stepIndex))
            : 0;
        checkpointIndex =
          isFiniteNum(m.checkpointIndex) && m.checkpointIndex >= 0
            ? Math.min(stepIndex, Math.floor(m.checkpointIndex))
            : 0;
      }
    }

    return {
      ok: true,
      data: {
        version: SAVE_VERSION,
        savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
        activeHeroIndex,
        heroes: validatedHeroes,
        player: {
          worldX,
          worldY,
          worldZ,
          yaw: p.yaw,
          isFlying: Boolean(p.isFlying),
        },
        realm,
        enemiesDefeated,
        mission: {
          completedIds,
          activeMissionId,
          stepIndex,
          checkpointIndex,
        },
      },
    };
  } catch {
    return { ok: false, error: 'Corrupted save data — could not parse JSON.' };
  }
}

export function clearSave(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(SAVE_KEY);
    }
  } catch {
    // Ignore cleanly
  }
}
