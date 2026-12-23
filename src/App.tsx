import { useCallback, useEffect, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { PauseMenu } from './components/PauseMenu';
import { TitleScreen } from './components/TitleScreen';
import { COMBAT_CONFIG } from './data/combatConfig';
import { AethelEngine, type GamePhase, type HudSnapshot } from './game/core/engine';

const INITIAL_HUD: HudSnapshot = {
  heroName: 'Meridian',
  regionName: 'Vance Overlook',
  mode: 'idle',
  speedKmh: 0,
  altitudeM: 0,
  worldXKm: 0,
  worldZKm: 0,
  headingDeg: 0,
  isFlying: false,
  isBoosting: false,
  isDiving: false,
  walkMode: false,
  pointerLocked: false,
  muted: false,
  health: COMBAT_CONFIG.player.maxHealth,
  maxHealth: COMBAT_CONFIG.player.maxHealth,
  energy: COMBAT_CONFIG.player.maxEnergy,
  maxEnergy: COMBAT_CONFIG.player.maxEnergy,
  comboStep: 0,
  enemiesAlive: 5,
  enemiesDefeated: 0,
  hurtFlash: 0,
  blastCharge: 0,
  aimHasTarget: false,
  isRespawning: false,
  respawnSec: 0,
  inPhaseRealm: false,
  timeSlowBlend: 0,
  isRewinding: false,
  phaseFlash: 0,
  riftBanner: null,
  powers: [],
  lockedTarget: null,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<AethelEngine | null>(null);
  const phaseRef = useRef<GamePhase>('title');

  const [phase, setPhase] = useState<GamePhase>('title');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);

  const applyPhase = useCallback((next: GamePhase) => {
    phaseRef.current = next;
    setPhase(next);
    engineRef.current?.setPhase(next);
  }, []);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new AethelEngine(mount, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onPauseRequest: () => {
        if (phaseRef.current === 'playing') {
          applyPhase('paused');
        } else if (phaseRef.current === 'paused') {
          applyPhase('playing');
        }
      },
      onStartFromKey: () => {
        if (phaseRef.current === 'title') {
          applyPhase('playing');
        }
      },
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [applyPhase]);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.setMuted(!hud.muted);
  }, [hud.muted]);

  const handleResetSpawn = useCallback(() => {
    engineRef.current?.resetToSpawn();
    applyPhase('playing');
  }, [applyPhase]);

  const handleRespawnNow = useCallback(() => {
    engineRef.current?.respawnNow();
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#081018]">
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full" />

      {phase === 'title' && (
        <TitleScreen onStart={() => applyPhase('playing')} />
      )}

      {phase === 'playing' && (
        <HudOverlay
          hud={hud}
          onPause={() => applyPhase('paused')}
          onToggleMute={handleToggleMute}
          onRespawnNow={handleRespawnNow}
        />
      )}

      {phase === 'paused' && (
        <PauseMenu
          muted={hud.muted}
          onResume={() => applyPhase('playing')}
          onResetSpawn={handleResetSpawn}
          onToggleMute={handleToggleMute}
        />
      )}
    </div>
  );
}
