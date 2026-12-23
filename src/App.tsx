import { useCallback, useEffect, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { PauseMenu } from './components/PauseMenu';
import { RadialHeroMenu } from './components/RadialHeroMenu';
import { SettingsModal } from './components/SettingsModal';
import { TitleScreen } from './components/TitleScreen';
import { TutorialOverlay } from './components/TutorialOverlay';
import { WorldMapModal } from './components/WorldMapModal';
import { COMBAT_CONFIG } from './data/combatConfig';
import { AethelEngine, type GamePhase, type HudSnapshot } from './game/core/engine';
import {
  GRAPHICS_PRESET_INFO,
  loadSettings,
  saveSettings,
  type GameSettings,
} from './game/core/settings';

const INITIAL_HUD: HudSnapshot = {
  activeHeroId: 'meridian',
  activeHeroIndex: 0,
  heroName: 'Meridian',
  heroRole: 'Horizon Strider',
  heroAccentHex: '#4fd2ff',
  switchCooldown: 0,
  switchFlash: 0,
  radialOpen: false,
  roster: [],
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
  worldX: 0,
  worldZ: 0,
  worldMapOpen: false,
  hasSave: false,
  saveToast: null,
  enemyDots: [],
  mission: {
    activeMissionId: null,
    activeMissionTitle: null,
    activeMissionNumber: null,
    objectiveText: null,
    hintText: null,
    stepIndex: 0,
    stepCount: 0,
    completedIds: [],
    hasCheckpoint: false,
    checkpointLabel: null,
    bossStatus: null,
    dialogue: null,
    bannerText: null,
    wrongRealmWarning: null,
    markers: [],
  },
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<AethelEngine | null>(null);
  const phaseRef = useRef<GamePhase>('title');
  const modalOpenRef = useRef(false);
  const startAfterTutorialRef = useRef(false);

  const [phase, setPhase] = useState<GamePhase>('title');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);

  modalOpenRef.current = settingsOpen || tutorialOpen;

  const applyPhase = useCallback((next: GamePhase) => {
    phaseRef.current = next;
    setPhase(next);
    engineRef.current?.setPhase(next);
  }, []);

  const handleSettingsChange = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.applySettings(next);
  }, []);

  const handleCloseTutorial = useCallback(() => {
    setTutorialOpen(false);
    setSettings((prev) => {
      if (prev.tutorialSeen) return prev;
      const next = { ...prev, tutorialSeen: true };
      saveSettings(next);
      return next;
    });
    if (startAfterTutorialRef.current) {
      startAfterTutorialRef.current = false;
      applyPhase('playing');
    }
  }, [applyPhase]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const initialSettings = loadSettings();
    const engine = new AethelEngine(mount, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onPauseRequest: () => {
        if (modalOpenRef.current) {
          setSettingsOpen(false);
          setTutorialOpen(false);
          return;
        }
        if (phaseRef.current === 'playing') {
          applyPhase('paused');
        } else if (phaseRef.current === 'paused') {
          applyPhase('playing');
        }
      },
      onStartFromKey: () => {
        if (phaseRef.current === 'title' && !modalOpenRef.current) {
          applyPhase('playing');
        }
      },
    });
    engine.applySettings(initialSettings);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [applyPhase]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !settings.muted;
    handleSettingsChange({ ...settings, muted: nextMuted });
  }, [settings, handleSettingsChange]);

  const handleStartNewGame = useCallback(() => {
    if (!settings.tutorialSeen) {
      startAfterTutorialRef.current = true;
      setTutorialOpen(true);
      return;
    }
    applyPhase('playing');
  }, [applyPhase, settings.tutorialSeen]);

  const handleResetSpawn = useCallback(() => {
    engineRef.current?.resetToSpawn();
    applyPhase('playing');
  }, [applyPhase]);

  const handleRespawnNow = useCallback(() => {
    engineRef.current?.respawnNow();
  }, []);

  const handleOpenRadial = useCallback(() => {
    engineRef.current?.setRadialOpen(true);
  }, []);

  const handleCloseRadial = useCallback(() => {
    engineRef.current?.setRadialOpen(false);
  }, []);

  const handleSelectHero = useCallback((index: number) => {
    engineRef.current?.selectHeroFromWheel(index);
  }, []);

  const handleSwitchHero = useCallback((index: number) => {
    engineRef.current?.switchToHero(index);
  }, []);

  const handleOpenWorldMap = useCallback(() => {
    applyPhase('playing');
    engineRef.current?.setWorldMapOpen(true);
  }, [applyPhase]);

  const handleCloseWorldMap = useCallback(() => {
    engineRef.current?.setWorldMapOpen(false);
  }, []);

  const handleStartMission = useCallback((missionId: string) => {
    engineRef.current?.startMission(missionId);
  }, []);

  const handleRestartMission = useCallback(() => {
    applyPhase('playing');
    engineRef.current?.restartMission();
  }, [applyPhase]);

  const handleAdvanceDialogue = useCallback(() => {
    engineRef.current?.advanceDialogue();
  }, []);

  const handleSkipDialogue = useCallback(() => {
    engineRef.current?.skipDialogue();
  }, []);

  const handleSaveGame = useCallback(() => {
    engineRef.current?.saveGame(false);
  }, []);

  const handleLoadGame = useCallback(() => {
    const ok = engineRef.current?.loadGame();
    if (ok) applyPhase('playing');
  }, [applyPhase]);

  const handleContinueSave = useCallback(() => {
    applyPhase('playing');
    engineRef.current?.loadGame();
  }, [applyPhase]);

  const presetLabel = GRAPHICS_PRESET_INFO[settings.graphicsPreset].label;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#081018]">
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full" />

      {phase === 'title' && (
        <TitleScreen
          hasSave={hud.hasSave}
          graphicsPresetLabel={presetLabel}
          onStart={handleStartNewGame}
          onContinue={handleContinueSave}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenTutorial={() => setTutorialOpen(true)}
        />
      )}

      {phase === 'playing' && (
        <>
          <HudOverlay
            hud={hud}
            onPause={() => applyPhase('paused')}
            onToggleMute={handleToggleMute}
            onRespawnNow={handleRespawnNow}
            onOpenRadial={handleOpenRadial}
            onSwitchHero={handleSwitchHero}
            onOpenWorldMap={handleOpenWorldMap}
            onRestartMission={handleRestartMission}
            onAdvanceDialogue={handleAdvanceDialogue}
            onSkipDialogue={handleSkipDialogue}
          />
          {hud.radialOpen && (
            <RadialHeroMenu
              roster={hud.roster}
              switchCooldown={hud.switchCooldown}
              onSelectHero={handleSelectHero}
              onClose={handleCloseRadial}
            />
          )}
          {hud.worldMapOpen && (
            <WorldMapModal
              worldX={hud.worldX}
              worldZ={hud.worldZ}
              headingDeg={hud.headingDeg}
              realm={hud.inPhaseRealm ? 'phase' : 'normal'}
              mission={hud.mission}
              enemies={hud.enemyDots}
              onClose={handleCloseWorldMap}
              onStartMission={handleStartMission}
              onRestartMission={handleRestartMission}
            />
          )}
        </>
      )}

      {phase === 'paused' && (
        <PauseMenu
          muted={settings.muted}
          graphicsPresetLabel={presetLabel}
          hasActiveMission={hud.mission.activeMissionId !== null}
          saveStatus={hud.saveToast}
          onResume={() => applyPhase('playing')}
          onOpenMap={handleOpenWorldMap}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenTutorial={() => setTutorialOpen(true)}
          onSaveGame={handleSaveGame}
          onLoadGame={handleLoadGame}
          onRestartMission={handleRestartMission}
          onResetSpawn={handleResetSpawn}
          onToggleMute={handleToggleMute}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onChange={handleSettingsChange}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {tutorialOpen && (
        <TutorialOverlay
          bindings={settings.bindings}
          onClose={handleCloseTutorial}
        />
      )}
    </div>
  );
}
