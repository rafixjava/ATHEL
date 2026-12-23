import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { COMBAT_CONFIG } from '../../data/combatConfig';
import { HERO_ROSTER, type HeroSpec, type PowerIconId } from '../../data/heroes';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { POWERS_CONFIG } from '../../data/powersConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { DroneManager, type DroneEntity, type WorldRealm } from '../ai/droneManager';
import { CombatSystem } from '../combat/combatSystem';
import { buildHeroModel, type HeroRig } from '../player/heroModel';
import {
  type InputState,
  PlayerController,
  type PlayerTelemetry,
} from '../player/playerController';
import { PhaseRiftManager } from '../powers/phaseRifts';
import { RewindSystem } from '../powers/rewindBuffer';
import { SignaturePowersSystem } from '../powers/signaturePowers';
import { ChunkManager } from '../world/chunkManager';
import { CitySystem } from '../world/citySystem';
import { OceanSurface } from '../world/ocean';
import { SkyDome } from '../world/sky';
import { getRegionName, getTerrainHeight } from '../world/terrainMath';
import { createProceduralTextures, type ProceduralTextures } from '../world/textures';
import { SoundEngine } from './audio';
import { CameraRig } from './cameraRig';
import { MissionManager, type MissionCallbacks, type MissionHudState } from '../missions/missionManager';
import { MISSIONS } from '../../data/missions';
import { hasSavedGame, readSave, writeSave } from './saveSystem';
import {
  DEFAULT_KEY_BINDINGS,
  GRAPHICS_PRESET_INFO,
  type GameSettings,
  type KeyBindings,
} from './settings';

export type GamePhase = 'title' | 'playing' | 'paused';

export interface PowerHudState {
  id: string;
  name: string;
  icon: PowerIconId;
  keyLabel: string;
  energyCost: number;
  cooldownRemaining: number;
  cooldownMax: number;
  active: boolean;
  ready: boolean;
  statusText?: string;
}

export interface HeroRosterHudItem {
  id: HeroSpec['id'];
  codename: string;
  role: string;
  hotkey: string;
  accentHex: string;
  health: number;
  maxHealth: number;
  energy: number;
  maxEnergy: number;
  signatureName: string;
  active: boolean;
}

interface HeroRuntimeState {
  health: number;
  energy: number;
  energyRegenDelayTimer: number;
  comboStep: number;
  blastCooldown: number;
  dodgeCooldown: number;
  timeSlowCooldown: number;
  rewindCooldown: number;
  phaseCooldown: number;
  signatureCooldown: number;
}

export interface HudSnapshot {
  activeHeroId: HeroSpec['id'];
  activeHeroIndex: number;
  heroName: string;
  heroRole: string;
  heroAccentHex: string;
  switchCooldown: number;
  switchFlash: number;
  radialOpen: boolean;
  roster: HeroRosterHudItem[];
  regionName: string;
  mode: PlayerTelemetry['mode'];
  speedKmh: number;
  altitudeM: number;
  worldXKm: number;
  worldZKm: number;
  headingDeg: number;
  isFlying: boolean;
  isBoosting: boolean;
  isDiving: boolean;
  walkMode: boolean;
  pointerLocked: boolean;
  muted: boolean;
  health: number;
  maxHealth: number;
  energy: number;
  maxEnergy: number;
  comboStep: number;
  enemiesAlive: number;
  enemiesDefeated: number;
  hurtFlash: number;
  blastCharge: number;
  aimHasTarget: boolean;
  isRespawning: boolean;
  respawnSec: number;
  inPhaseRealm: boolean;
  timeSlowBlend: number;
  isRewinding: boolean;
  phaseFlash: number;
  riftBanner: string | null;
  powers: PowerHudState[];
  lockedTarget: {
    name: string;
    hp: number;
    maxHp: number;
    state: DroneEntity['state'];
    distanceM: number;
  } | null;
  worldX: number;
  worldZ: number;
  worldMapOpen: boolean;
  hasSave: boolean;
  saveToast: { text: string; isError: boolean } | null;
  enemyDots: Array<{ x: number; z: number; kind: 'drone' | 'wraith' | 'boss' }>;
  mission: MissionHudState;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onPauseRequest: () => void;
  onStartFromKey: () => void;
}

const WIND_PARTICLE_COUNT = 140;
const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _playerFwd = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class AethelEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly isSoftwareGl: boolean;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraRig: CameraRig;
  private readonly composer: EffectComposer | null;
  private readonly bloomPass: UnrealBloomPass | null;
  private bloomEnabled = true;
  private currentShadowSize = 1024;
  private windOpacityScale = 0.72;
  private keyBindings: KeyBindings = { ...DEFAULT_KEY_BINDINGS };
  private readonly textures: ProceduralTextures;
  private readonly chunkManager: ChunkManager;
  private readonly city: CitySystem;
  private readonly sky: SkyDome;
  private readonly ocean: OceanSurface;
  private readonly heroRigs: HeroRig[];
  private readonly heroStates: HeroRuntimeState[];
  private activeHeroIndex = 0;
  private readonly player: PlayerController;
  private readonly droneManager: DroneManager;
  private readonly combat: CombatSystem;
  private readonly rewind: RewindSystem;
  private readonly phaseRifts: PhaseRiftManager;
  private readonly signaturePowers: SignaturePowersSystem;
  private readonly missions: MissionManager;
  private readonly sound: SoundEngine;
  private readonly missionCallbacks: MissionCallbacks;

  private get activeHero(): HeroSpec {
    return HERO_ROSTER[this.activeHeroIndex];
  }

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly sunDirection = new THREE.Vector3(0.58, 0.44, -0.68).normalize();
  private readonly shadowSpan = 160;
  private readonly _colA = new THREE.Color();
  private readonly _colB = new THREE.Color();
  private readonly _colOut = new THREE.Color();

  private readonly windPoints: THREE.Points;
  private readonly windPositions: Float32Array;
  private readonly windMaterial: THREE.PointsMaterial;

  private readonly heldKeys = new Set<string>();
  private readonly inputState: InputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    jump: false,
    descend: false,
    sprint: false,
    walkMode: false,
    justJumped: false,
    justToggledFlight: false,
  };
  private walkMode = false;
  private pendingJump = false;
  private pendingFlightToggle = false;
  private pendingMelee = false;
  private pendingDodge = false;
  private pendingLockToggle = false;
  private pendingSpawnDrones = false;
  private blastHeld = false;
  private blastHoldTime = 0;
  private blastCharging = false;
  private blastChargeRatio = 0;
  private chargeSoundPlayed = false;
  private aimHasTarget = false;

  private isDragging = false;
  private pointerDownButton = -1;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLocked = false;

  // Player combat state
  private health: number = COMBAT_CONFIG.player.maxHealth;
  private energy: number = COMBAT_CONFIG.player.maxEnergy;
  private energyRegenDelayTimer = 0;
  private invulnTimer = 0;
  private hurtFlashTimer = 0;
  private respawnTimer = 0;
  private enemiesDefeated = 0;

  private hitstopTimer = 0;
  private activeAction: 'none' | 'melee' | 'blast' | 'dodge' = 'none';
  private actionTimer = 0;
  private actionDuration = 0;
  private comboStep = 0;
  private comboResetTimer = 0;
  private meleeHitExecuted = false;
  private meleeQueued = false;
  private blastCooldown = 0;
  private dodgeCooldown = 0;
  private lockedDrone: DroneEntity | null = null;

  // Stage 3 & 4 dimensional power & hero switching state
  private pendingTimeSlow = false;
  private pendingRewind = false;
  private pendingPhaseShift = false;
  private pendingSignature = false;
  private timeSlowRemaining = 0;
  private timeSlowCooldown = 0;
  private timeSlowBlend = 0;
  private rewindCooldown = 0;
  private activeRealm: WorldRealm = 'normal';
  private phaseBlend = 0;
  private phaseCooldown = 0;
  private phaseFlashTimer = 0;
  private signatureCooldown = 0;
  private switchCooldown = 0;
  private switchFlashTimer = 0;
  private radialOpen = false;
  private radialOpenedAtMs = 0;
  private riftBannerText: string | null = null;
  private riftBannerTimer = 0;
  private worldMapOpen = false;
  private saveToast: { text: string; isError: boolean } | null = null;
  private saveToastTimer = 0;

  private phase: GamePhase = 'title';
  private rafId = 0;
  private timeoutId = 0;
  private disposed = false;
  private lastTimeMs = 0;
  private physicsAccum = 0;
  private elapsedSec = 0;
  private hudEmitAccum = 0;

  private readonly telemetry: PlayerTelemetry = {
    worldX: WORLD_CONFIG.spawnX,
    worldY: 52,
    worldZ: WORLD_CONFIG.spawnZ,
    groundY: 52,
    altitude: 0,
    speedMs: 0,
    headingDeg: 0,
    mode: 'idle',
    isFlying: false,
    isBoosting: false,
    isDiving: false,
    walkMode: false,
  };

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const horizonColor = 0xcde0ec;
    this.scene.background = new THREE.Color(horizonColor);
    this.scene.fog = new THREE.FogExp2(horizonColor, 0.000088);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xa8cef0, 0x4b5c3e, 0.92);
    this.hemiLight = hemi;
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff0d4, 2.35);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.left = -this.shadowSpan;
    this.sunLight.shadow.camera.right = this.shadowSpan;
    this.sunLight.shadow.camera.top = this.shadowSpan;
    this.sunLight.shadow.camera.bottom = -this.shadowSpan;
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 900;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.08;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rimLight = new THREE.DirectionalLight(0x88b8ee, 0.45);
    rimLight.position.set(-140, 90, 120);
    this.scene.add(rimLight);

    this.cameraRig = new CameraRig(width / height);
    this.textures = createProceduralTextures(this.renderer);
    this.sky = new SkyDome(this.sunDirection);
    this.scene.add(this.sky.mesh);

    this.chunkManager = new ChunkManager(this.textures);
    this.scene.add(this.chunkManager.root);
    this.chunkManager.preloadAround(WORLD_CONFIG.spawnX, WORLD_CONFIG.spawnZ);

    this.city = new CitySystem(this.renderer.capabilities.getMaxAnisotropy());
    this.scene.add(this.city.root);

    this.ocean = new OceanSurface(this.textures);
    this.scene.add(this.ocean.mesh);

    // Pre-build all 3 hero rigs once at boot for zero-GC instant switching
    this.heroRigs = HERO_ROSTER.map((spec) => buildHeroModel(spec, this.textures));
    this.heroStates = HERO_ROSTER.map((spec) => ({
      health: spec.stats.maxHealth,
      energy: spec.stats.maxEnergy,
      energyRegenDelayTimer: 0,
      comboStep: 0,
      blastCooldown: 0,
      dodgeCooldown: 0,
      timeSlowCooldown: 0,
      rewindCooldown: 0,
      phaseCooldown: 0,
      signatureCooldown: 0,
    }));
    this.activeHeroIndex = 0;
    this.health = HERO_ROSTER[0].stats.maxHealth;
    this.energy = HERO_ROSTER[0].stats.maxEnergy;

    for (let i = 0; i < this.heroRigs.length; i++) {
      this.heroRigs[i].root.visible = i === 0;
      this.scene.add(this.heroRigs[i].root);
    }

    this.player = new PlayerController(
      this.heroRigs[0],
      HERO_ROSTER[0],
      WORLD_CONFIG.spawnX,
      WORLD_CONFIG.spawnZ,
    );
    this.player.setCitySystem(this.city);

    this.droneManager = new DroneManager();
    this.droneManager.spawnInitialGroups(0, 0);
    this.scene.add(this.droneManager.root);

    this.combat = new CombatSystem(this.textures.windParticle);
    this.scene.add(this.combat.root);

    this.rewind = new RewindSystem();
    this.scene.add(this.rewind.root);

    this.phaseRifts = new PhaseRiftManager();
    this.scene.add(this.phaseRifts.root);

    this.signaturePowers = new SignaturePowersSystem();
    this.scene.add(this.signaturePowers.root);

    this.missions = new MissionManager();
    this.scene.add(this.missions.root);
    this.missionCallbacks = {
      onBanner: (text) => {
        this.riftBannerText = text;
        this.riftBannerTimer = 3.2;
      },
      onAudioChime: (isComplete) => {
        this.sound.playMissionChime(isComplete);
      },
      onAutoSave: () => {
        this.saveGame(true);
      },
    };

    const windGeo = new THREE.BufferGeometry();
    this.windPositions = new Float32Array(WIND_PARTICLE_COUNT * 3);
    for (let i = 0; i < WIND_PARTICLE_COUNT; i++) {
      this.windPositions[i * 3] = (Math.random() - 0.5) * 70;
      this.windPositions[i * 3 + 1] = (Math.random() - 0.5) * 40;
      this.windPositions[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    windGeo.setAttribute('position', new THREE.BufferAttribute(this.windPositions, 3));
    this.windMaterial = new THREE.PointsMaterial({
      map: this.textures.windParticle,
      size: 1.55,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.windPoints = new THREE.Points(windGeo, this.windMaterial);
    this.windPoints.frustumCulled = false;
    this.scene.add(this.windPoints);

    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.cameraRig.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.2, 0.5, 0.9);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    } else {
      this.composer = null;
      this.bloomPass = null;
    }

    this.sound = new SoundEngine();

    this.updateSunPosition();
    this.cameraRig.updateTitlePan(1, 0, this.player.renderPos, 0, 0);
    this.sky.update(this.cameraRig.camera.position, 0);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.cameraRig.camera);
    }

    this.bindEvents();
    this.emitHud();

    this.lastTimeMs = performance.now();
    this.scheduleNextFrame();
  }

  public setPhase(phase: GamePhase): void {
    const prev = this.phase;
    this.phase = phase;
    this.physicsAccum = 0;
    if (phase === 'playing') {
      this.sound.unlock();
      if (prev === 'title') {
        this.cameraRig.yaw = this.player.currYaw;
        this.cameraRig.snapToPlayer(this.player.renderPos);
      }
      this.requestPointerLockSafe();
    } else {
      this.radialOpen = false;
      this.worldMapOpen = false;
      this.clearHeldKeys();
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    }
    this.emitHud();
  }

  public setWorldMapOpen(open: boolean): void {
    if (this.phase !== 'playing') return;
    if (this.worldMapOpen === open) return;
    this.worldMapOpen = open;
    if (open) {
      this.radialOpen = false;
      this.clearHeldKeys();
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    } else {
      this.requestPointerLockSafe();
    }
    this.emitHud();
  }

  public startMission(missionId: string): void {
    const spec = MISSIONS.find((m) => m.id === missionId);
    if (!spec) return;
    this.sound.unlock();
    this.worldMapOpen = false;
    this.radialOpen = false;

    // Position player right at the mission launch overlook if currently far away
    const currWX = this.chunkManager.originX + this.player.currPos.x;
    const currWZ = this.chunkManager.originZ + this.player.currPos.z;
    const dist = Math.hypot(currWX - spec.startX, currWZ - spec.startZ);
    if (dist > 90 || this.activeRealm !== 'normal') {
      this.teleportWorldSafe(spec.startX, spec.startY + 2, spec.startZ, 0, 'normal', true);
    }

    this.missions.startMission(
      spec.id,
      this.droneManager,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      this.missionCallbacks,
      0,
    );
    this.requestPointerLockSafe();
    this.emitHud();
  }

  public restartMission(): void {
    const active = this.missions.activeMission;
    if (!active) return;
    this.worldMapOpen = false;
    this.radialOpen = false;
    this.teleportWorldSafe(active.startX, active.startY + 2, active.startZ, 0, 'normal', true);
    this.missions.startMission(
      active.id,
      this.droneManager,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      this.missionCallbacks,
      0,
    );
    this.requestPointerLockSafe();
    this.emitHud();
  }

  public advanceDialogue(): void {
    this.missions.advanceDialogue();
    this.emitHud();
  }

  public skipDialogue(): void {
    this.missions.skipDialogue();
    this.emitHud();
  }

  private showSaveToast(text: string, isError = false): void {
    this.saveToast = { text, isError };
    this.saveToastTimer = isError ? 3.8 : 2.5;
  }

  private teleportWorldSafe(
    wx: number,
    wy: number,
    wz: number,
    yaw: number,
    realm: WorldRealm,
    isFlying: boolean,
  ): void {
    this.chunkManager.originX = 0;
    this.chunkManager.originZ = 0;
    this.chunkManager.preloadAround(wx, wz);

    const terrainFloor = Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(wx, wz, 'full'));
    const safeY = this.city.getSafeClearanceY(wx, Math.max(wy, terrainFloor + 0.5), wz);

    this.player.currPos.set(wx, safeY, wz);
    this.player.prevPos.copy(this.player.currPos);
    this.player.renderPos.copy(this.player.currPos);
    this.player.velocity.set(0, 0, 0);
    this.player.currYaw = yaw;
    this.player.prevYaw = yaw;
    this.player.renderYaw = yaw;
    this.player.isFlying = isFlying;
    this.player.isGrounded = !isFlying && safeY <= terrainFloor + 0.8;
    this.player.rig.root.position.copy(this.player.renderPos);
    this.player.rig.root.rotation.y = yaw;

    this.activeRealm = realm;
    this.phaseBlend = realm === 'phase' ? 1 : 0;
    this.droneManager.setActiveRealm(realm);
    this.applyRealmVisuals(this.phaseBlend);
    this.city.setPhaseBlend(this.phaseBlend);
    this.combat.clearProjectiles();
    this.rewind.clear();
    this.signaturePowers.clearAllActive();
    this.lockedDrone = null;
    this.activeAction = 'none';
    this.cameraRig.yaw = yaw;
    this.cameraRig.snapToPlayer(this.player.renderPos);
  }

  public saveGame(silent = false): boolean {
    this.saveCurrentHeroState();
    const res = writeSave({
      version: 1,
      savedAt: new Date().toISOString(),
      activeHeroIndex: this.activeHeroIndex,
      heroes: HERO_ROSTER.map((spec, idx) => ({
        id: spec.id,
        health: Math.round(this.heroStates[idx].health),
        energy: Math.round(this.heroStates[idx].energy),
      })),
      player: {
        worldX: this.chunkManager.originX + this.player.currPos.x,
        worldY: this.player.currPos.y,
        worldZ: this.chunkManager.originZ + this.player.currPos.z,
        yaw: this.player.currYaw,
        isFlying: this.player.isFlying,
      },
      realm: this.activeRealm,
      enemiesDefeated: this.enemiesDefeated,
      mission: {
        completedIds: [...this.missions.completedIds],
        activeMissionId: this.missions.activeMission?.id ?? null,
        stepIndex: this.missions.stepIndex,
        checkpointIndex: this.missions.checkpointIndex,
      },
    });
    if (!silent) {
      this.showSaveToast(res.ok ? 'Game saved to browser.' : res.error ?? 'Save failed.', !res.ok);
    } else if (res.ok) {
      this.showSaveToast('Checkpoint auto-saved.', false);
    }
    this.emitHud();
    return res.ok;
  }

  public loadGame(): boolean {
    const res = readSave();
    if (!res.ok || !res.data) {
      this.showSaveToast(res.error ?? 'Could not load save.', true);
      this.emitHud();
      return false;
    }

    const d = res.data;
    // Restore hero roster stats
    for (let i = 0; i < HERO_ROSTER.length; i++) {
      this.heroStates[i].health = d.heroes[i].health;
      this.heroStates[i].energy = d.heroes[i].energy;
      this.heroStates[i].blastCooldown = 0;
      this.heroStates[i].dodgeCooldown = 0;
      this.heroStates[i].timeSlowCooldown = 0;
      this.heroStates[i].rewindCooldown = 0;
      this.heroStates[i].phaseCooldown = 0;
      this.heroStates[i].signatureCooldown = 0;
    }

    // Swap active hero rig cleanly
    this.heroRigs[this.activeHeroIndex].root.visible = false;
    this.activeHeroIndex = d.activeHeroIndex;
    this.heroRigs[this.activeHeroIndex].root.visible = true;
    this.player.setHero(this.heroRigs[this.activeHeroIndex], HERO_ROSTER[this.activeHeroIndex]);
    this.loadHeroState(this.activeHeroIndex);

    this.enemiesDefeated = d.enemiesDefeated;
    this.respawnTimer = 0;
    this.hurtFlashTimer = 0;
    this.timeSlowRemaining = 0;
    this.timeSlowBlend = 0;
    this.worldMapOpen = false;
    this.radialOpen = false;

    this.teleportWorldSafe(
      d.player.worldX,
      d.player.worldY,
      d.player.worldZ,
      d.player.yaw,
      d.realm,
      d.player.isFlying,
    );

    // Restore story mission progress
    this.missions.clearActiveMissionEntities(this.droneManager);
    this.missions.completedIds = [...d.mission.completedIds];
    this.missions.activeMission = null;
    this.missions.stepIndex = 0;
    this.missions.checkpointIndex = 0;
    this.missions.lastCheckpoint = null;
    if (d.mission.activeMissionId) {
      this.missions.startMission(
        d.mission.activeMissionId,
        this.droneManager,
        this.chunkManager.originX,
        this.chunkManager.originZ,
        {
          onBanner: this.missionCallbacks.onBanner,
          onAudioChime: this.missionCallbacks.onAudioChime,
        },
        d.mission.stepIndex,
      );
    }

    this.showSaveToast('Save loaded.', false);
    this.emitHud();
    return true;
  }

  public setRadialOpen(open: boolean): void {
    if (this.phase !== 'playing' || this.respawnTimer > 0) return;
    if (this.radialOpen === open) return;
    this.radialOpen = open;
    if (open) {
      this.radialOpenedAtMs = performance.now();
      this.blastHeld = false;
      this.blastCharging = false;
      this.blastChargeRatio = 0;
      this.isDragging = false;
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    } else {
      this.requestPointerLockSafe();
    }
    this.emitHud();
  }

  public selectHeroFromWheel(index: number): void {
    this.radialOpen = false;
    this.switchToHero(index);
    this.requestPointerLockSafe();
  }

  private saveCurrentHeroState(): void {
    const s = this.heroStates[this.activeHeroIndex];
    s.health = this.health;
    s.energy = this.energy;
    s.energyRegenDelayTimer = this.energyRegenDelayTimer;
    s.comboStep = this.comboStep;
    s.blastCooldown = this.blastCooldown;
    s.dodgeCooldown = this.dodgeCooldown;
    s.timeSlowCooldown = this.timeSlowCooldown;
    s.rewindCooldown = this.rewindCooldown;
    s.phaseCooldown = this.phaseCooldown;
    s.signatureCooldown = this.signatureCooldown;
  }

  private loadHeroState(index: number): void {
    const s = this.heroStates[index];
    this.health = s.health;
    this.energy = s.energy;
    this.energyRegenDelayTimer = s.energyRegenDelayTimer;
    this.comboStep = s.comboStep;
    this.blastCooldown = s.blastCooldown;
    this.dodgeCooldown = s.dodgeCooldown;
    this.timeSlowCooldown = s.timeSlowCooldown;
    this.rewindCooldown = s.rewindCooldown;
    this.phaseCooldown = s.phaseCooldown;
    this.signatureCooldown = s.signatureCooldown;
  }

  /**
   * Switches active hero while enforcing state-safety rules:
   * - Rewind buffer is cleared on switch so it never restores the wrong hero or duplicates state.
   * - Phase Realm is shared across heroes, with safe terrain clearance for the incoming hero.
   * - Time Slow persists across switches so heroes can combo powers.
   * - Active signature effects (Echo/Gravity/Probability) clear cleanly when switching away.
   */
  public switchToHero(index: number): void {
    if (this.phase !== 'playing' || this.respawnTimer > 0) return;
    if (index < 0 || index >= HERO_ROSTER.length) return;
    if (index === this.activeHeroIndex) return;
    if (this.switchCooldown > 0) return;

    this.saveCurrentHeroState();

    // Enforce rewind & signature safety on hero swap
    this.rewind.clear();
    this.signaturePowers.clearAllActive();

    // Clear mid-swing or charging state cleanly
    this.activeAction = 'none';
    this.actionTimer = 0;
    this.actionDuration = 0;
    this.meleeQueued = false;
    this.blastHeld = false;
    this.blastCharging = false;
    this.blastHoldTime = 0;
    this.blastChargeRatio = 0;
    this.chargeSoundPlayed = false;
    this.lockedDrone = null;

    // Swap visible rig & controller spec
    this.heroRigs[this.activeHeroIndex].root.visible = false;
    this.activeHeroIndex = index;
    const nextSpec = HERO_ROSTER[index];
    const nextRig = this.heroRigs[index];
    nextRig.root.visible = true;
    this.player.setHero(nextRig, nextSpec);
    this.loadHeroState(index);

    // Guarantee safe terrain & building roof clearance in the shared Phase/Normal realm
    const wx = this.chunkManager.originX + this.player.currPos.x;
    const wz = this.chunkManager.originZ + this.player.currPos.z;
    const terrainFloor =
      Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(wx, wz, 'full')) +
      (this.player.isGrounded ? 0 : POWERS_CONFIG.phaseShift.safeFloorClearance);
    const minSafeY = this.city.getSafeClearanceY(
      wx,
      Math.max(this.player.currPos.y, terrainFloor),
      wz,
    );
    if (this.player.currPos.y < minSafeY) {
      this.player.currPos.y = minSafeY;
      this.player.prevPos.y = minSafeY;
      this.player.renderPos.y = minSafeY;
      this.player.velocity.y = Math.max(0, this.player.velocity.y);
    }

    this.switchCooldown = POWERS_CONFIG.switching.cooldownSec;
    this.switchFlashTimer = POWERS_CONFIG.switching.transitionSec;
    this.missions.onHeroSwitched(this.droneManager, this.missionCallbacks);
    this.sound.playHeroSwitch();
    this.combat.spawnShockwave(
      this.player.renderPos,
      nextSpec.colors.accentEmissive,
      8.5,
      this.cameraRig.camera.position,
      true,
    );
    this.combat.spawnBurst(this.player.renderPos, nextSpec.colors.accentEmissive, 20, 14, 0.45);
    this.cameraRig.addShake(0.2);
    this.emitHud();
  }

  public respawnNow(): void {
    this.resetToSpawn(true);
  }

  public resetToSpawn(fromRespawn = false): void {
    // During an active mission with a checkpoint, respawn safely at the checkpoint instead of spawn ridge!
    if (fromRespawn && this.missions.activeMission && this.missions.lastCheckpoint) {
      const cp = this.missions.loadFromCheckpoint(
        this.droneManager,
        this.chunkManager.originX,
        this.chunkManager.originZ,
        this.missionCallbacks,
      );
      if (cp) {
        this.respawnTimer = 0;
        this.hurtFlashTimer = 0;
        this.invulnTimer = 1.2;
        for (let i = 0; i < HERO_ROSTER.length; i++) {
          this.heroStates[i].health = HERO_ROSTER[i].stats.maxHealth;
          this.heroStates[i].energy = HERO_ROSTER[i].stats.maxEnergy;
        }
        this.loadHeroState(this.activeHeroIndex);
        this.teleportWorldSafe(cp.x, cp.y + 1, cp.z, this.player.currYaw, cp.realm, false);
        this.sound.playRespawn();
        this.showSaveToast(`Restored checkpoint: ${cp.label}`, false);
        this.emitHud();
        return;
      }
    }

    this.chunkManager.originX = 0;
    this.chunkManager.originZ = 0;
    this.physicsAccum = 0;
    this.hitstopTimer = 0;
    this.respawnTimer = 0;
    this.radialOpen = false;
    this.worldMapOpen = false;

    for (let i = 0; i < HERO_ROSTER.length; i++) {
      const spec = HERO_ROSTER[i];
      const s = this.heroStates[i];
      s.health = spec.stats.maxHealth;
      s.energy = spec.stats.maxEnergy;
      s.energyRegenDelayTimer = 0;
      s.comboStep = 0;
      s.blastCooldown = 0;
      s.dodgeCooldown = 0;
      s.timeSlowCooldown = 0;
      s.rewindCooldown = 0;
      s.phaseCooldown = 0;
      s.signatureCooldown = 0;
    }
    this.loadHeroState(this.activeHeroIndex);
    this.hurtFlashTimer = 0;
    this.invulnTimer = 0.8;
    this.activeAction = 'none';
    this.meleeQueued = false;
    this.blastHeld = false;
    this.blastCharging = false;
    this.blastHoldTime = 0;
    this.blastChargeRatio = 0;
    this.chargeSoundPlayed = false;
    this.comboStep = 0;
    this.lockedDrone = null;

    this.timeSlowRemaining = 0;
    this.timeSlowBlend = 0;
    this.activeRealm = 'normal';
    this.phaseBlend = 0;
    this.phaseFlashTimer = 0;
    this.switchCooldown = 0;
    this.switchFlashTimer = 0;
    this.riftBannerText = null;
    this.riftBannerTimer = 0;
    this.rewind.clear();
    this.signaturePowers.clearAllActive();
    this.signaturePowers.clearEchoHistory();
    this.droneManager.setActiveRealm('normal');
    this.applyRealmVisuals(0);

    this.player.resetToSpawn(0, 0);
    this.combat.clearProjectiles();
    this.droneManager.spawnInitialGroups(0, 0);
    this.chunkManager.preloadAround(WORLD_CONFIG.spawnX, WORLD_CONFIG.spawnZ);
    this.cameraRig.yaw = this.player.currYaw;
    this.cameraRig.pitch = 0.22;
    this.cameraRig.snapToPlayer(this.player.renderPos);
    if (fromRespawn) {
      this.sound.playRespawn();
      this.combat.spawnBurst(
        this.player.renderPos,
        this.activeHero.colors.accentEmissive,
        22,
        12,
        0.55,
      );
    }
    this.emitHud();
  }

  public setMuted(muted: boolean): void {
    this.sound.unlock();
    this.sound.setMuted(muted);
    this.emitHud();
  }

  public requestPointerLockSafe(): void {
    if (this.phase !== 'playing') return;
    try {
      const p = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {
        // Drag-to-look fallback remains active in sandboxed iframes
      });
    } catch {
      // Ignore pointer lock rejection gracefully
    }
  }

  private clearHeldKeys(): void {
    this.heldKeys.clear();
    this.pendingJump = false;
    this.pendingFlightToggle = false;
    this.pendingMelee = false;
    this.pendingDodge = false;
    this.pendingLockToggle = false;
    this.pendingSpawnDrones = false;
    this.pendingTimeSlow = false;
    this.pendingRewind = false;
    this.pendingPhaseShift = false;
    this.pendingSignature = false;
    this.blastHeld = false;
    this.blastCharging = false;
    this.blastHoldTime = 0;
    this.blastChargeRatio = 0;
    this.chargeSoundPlayed = false;
    this.isDragging = false;
    this.pointerDownButton = -1;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        e.preventDefault();
        this.callbacks.onStartFromKey();
      }
      return;
    }

    if (code === 'Escape') {
      e.preventDefault();
      if (this.worldMapOpen) {
        this.setWorldMapOpen(false);
        return;
      }
      if (this.radialOpen) {
        this.setRadialOpen(false);
        return;
      }
      this.callbacks.onPauseRequest();
      return;
    }

    if (this.phase !== 'playing') return;

    if (
      code === 'Space' ||
      code === 'Tab' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'F1' ||
      code === 'F2' ||
      code === 'F3' ||
      code === 'F5' ||
      code === 'F9' ||
      code === 'KeyM'
    ) {
      e.preventDefault();
    }

    if (!this.heldKeys.has(code)) {
      const b = this.keyBindings;
      if (code === b.worldMap) {
        e.preventDefault();
        this.setWorldMapOpen(!this.worldMapOpen);
      } else if (code === b.quickSave) {
        e.preventDefault();
        this.saveGame(false);
      } else if (code === b.quickLoad) {
        e.preventDefault();
        this.loadGame();
      } else if (this.missions.hasDialogue() && code === 'Enter') {
        e.preventDefault();
        this.advanceDialogue();
      } else if (this.missions.hasDialogue() && code === 'KeyX') {
        this.skipDialogue();
      } else if (this.worldMapOpen) {
        // Ignore movement/combat keys while inspecting World Map
      } else if (code === 'F1') {
        this.radialOpen = false;
        this.switchToHero(0);
      } else if (code === 'F2') {
        this.radialOpen = false;
        this.switchToHero(1);
      } else if (code === 'F3') {
        this.radialOpen = false;
        this.switchToHero(2);
      } else if (code === b.heroWheel) {
        this.setRadialOpen(!this.radialOpen);
      } else if (!this.radialOpen) {
        if (code === b.jump) this.pendingJump = true;
        if (code === b.flightToggle) this.pendingFlightToggle = true;
        if (code === b.walkToggle) {
          this.walkMode = !this.walkMode;
          this.emitHud();
        }
        if (code === b.melee) this.pendingMelee = true;
        if (code === b.blast || code === 'KeyK') this.beginBlastHold();
        if (code === b.dodge || code === 'AltLeft') this.pendingDodge = true;
        if (code === b.lockOn || code === 'KeyT') this.pendingLockToggle = true;
        if (code === 'KeyB') this.pendingSpawnDrones = true;
        if (code === b.timeSlow) this.pendingTimeSlow = true;
        if (code === b.rewind) this.pendingRewind = true;
        if (code === b.phaseShift) this.pendingPhaseShift = true;
        if (code === b.signature) this.pendingSignature = true;
      }
    }
    this.heldKeys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    this.heldKeys.delete(code);
    if (code === this.keyBindings.blast || code === 'KeyK') {
      this.releaseBlastHold();
    }
    // Hold-and-release hero wheel key closes smoothly; a quick tap leaves it open for clicking
    if (
      code === this.keyBindings.heroWheel &&
      this.radialOpen &&
      performance.now() - this.radialOpenedAtMs > 260
    ) {
      this.setRadialOpen(false);
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.phase !== 'playing' || this.radialOpen || this.worldMapOpen) return;
    this.sound.unlock();
    if (e.button === 1) {
      e.preventDefault();
      this.pendingLockToggle = true;
      return;
    }
    if (this.pointerLocked) {
      if (e.button === 0) this.pendingMelee = true;
      else if (e.button === 2) this.beginBlastHold();
    } else {
      this.isDragging = e.button === 0;
      this.pointerDownButton = e.button;
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (e.button === 2) {
        this.beginBlastHold();
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 2) {
      this.releaseBlastHold();
    }
    if (
      this.phase === 'playing' &&
      !this.radialOpen &&
      !this.pointerLocked &&
      this.pointerDownButton === 0
    ) {
      const moved = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
      if (moved < 10) {
        this.pendingMelee = true;
        this.requestPointerLockSafe();
      }
    }
    this.isDragging = false;
    this.pointerDownButton = -1;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.phase !== 'playing' || this.radialOpen || this.worldMapOpen) return;
    if (this.pointerLocked) {
      this.cameraRig.rotate(e.movementX, e.movementY);
    } else if (this.isDragging) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.cameraRig.rotate(dx, dy);
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.phase !== 'playing' || this.radialOpen || this.worldMapOpen) return;
    e.preventDefault();
    this.cameraRig.zoom(e.deltaY);
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud();
  };

  private handleBlur = (): void => {
    this.clearHeldKeys();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) this.clearHeldKeys();
  };

  private handleResize = (): void => {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.cameraRig.resize(width / height);
    this.renderer.setSize(width, height);
    this.composer?.setSize(width, height);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private bindEvents(): void {
    const canvas = this.renderer.domElement;
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointermove', this.handlePointerMove);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
  }

  private unbindEvents(): void {
    const canvas = this.renderer.domElement;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointermove', this.handlePointerMove);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('contextmenu', this.handleContextMenu);
    canvas.removeEventListener('wheel', this.handleWheel);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
  }

  private spendEnergy(cost: number): boolean {
    if (this.energy < cost) return false;
    this.energy = Math.max(0, this.energy - cost);
    this.energyRegenDelayTimer = COMBAT_CONFIG.player.energyRegenDelay;
    return true;
  }

  private acquireOrCycleLockOn(): void {
    const cfg = COMBAT_CONFIG.lockOn;
    this.cameraRig.camera.getWorldDirection(_camDir);

    const candidates: Array<{ drone: DroneEntity; score: number }> = [];
    for (let i = 0; i < this.droneManager.drones.length; i++) {
      const d = this.droneManager.drones[i];
      if (!d.alive || d.realm !== this.activeRealm) continue;
      _tmpVec.subVectors(d.localPos, this.player.renderPos);
      const dist = _tmpVec.length();
      if (dist > cfg.acquireRange || dist < 0.1) continue;
      _tmpVec.divideScalar(dist);
      const dot = _tmpVec.dot(_camDir);
      if (dot < cfg.minForwardDot && dist > 16) continue;
      candidates.push({ drone: d, score: dist - dot * 20 });
    }

    if (candidates.length === 0) {
      this.lockedDrone = null;
      return;
    }

    candidates.sort((a, b) => a.score - b.score);
    if (!this.lockedDrone) {
      this.lockedDrone = candidates[0].drone;
    } else {
      const idx = candidates.findIndex((c) => c.drone.id === this.lockedDrone!.id);
      if (idx >= 0 && candidates.length > 1) {
        this.lockedDrone = candidates[(idx + 1) % candidates.length].drone;
      } else {
        this.lockedDrone = null;
      }
    }
    this.emitHud();
  }

  private findSoftAimTarget(): DroneEntity | null {
    if (this.lockedDrone && this.lockedDrone.alive) {
      return this.lockedDrone;
    }
    const cfg = COMBAT_CONFIG.blast;
    this.cameraRig.camera.getWorldDirection(_camDir);
    let best: DroneEntity | null = null;
    let bestDot: number = cfg.homingAcquireDot;

    for (let i = 0; i < this.droneManager.drones.length; i++) {
      const d = this.droneManager.drones[i];
      if (!d.alive || d.realm !== this.activeRealm) continue;
      _tmpVec.subVectors(d.localPos, this.cameraRig.camera.position);
      const dist = _tmpVec.length();
      if (dist > cfg.homingMaxDist || dist < 1.0) continue;
      _tmpVec.divideScalar(dist);
      const dot = _tmpVec.dot(_camDir);
      if (dot > bestDot) {
        bestDot = dot;
        best = d;
      }
    }
    return best;
  }

  private getAimDirection(out: THREE.Vector3, targetOverride?: DroneEntity | null): THREE.Vector3 {
    const target = targetOverride ?? this.lockedDrone;
    if (target && target.alive) {
      out
        .set(
          target.localPos.x - this.player.renderPos.x,
          target.localPos.y - (this.player.renderPos.y + 1.35),
          target.localPos.z - this.player.renderPos.z,
        )
        .normalize();
      return out;
    }
    this.cameraRig.camera.getWorldDirection(_camDir);
    _tmpVec2
      .copy(this.cameraRig.camera.position)
      .addScaledVector(_camDir, COMBAT_CONFIG.lockOn.freeAimRange);
    out
      .set(
        _tmpVec2.x - this.player.renderPos.x,
        _tmpVec2.y - (this.player.renderPos.y + 1.35),
        _tmpVec2.z - this.player.renderPos.z,
      )
      .normalize();
    return out;
  }

  private startMeleeStep(stepIdx: number): void {
    const step = this.activeHero.meleeCombo[stepIdx];
    if (step.energyCost > 0 && !this.spendEnergy(step.energyCost)) {
      return;
    }

    this.activeAction = 'melee';
    this.comboStep = stepIdx;
    this.actionDuration = step.duration;
    this.actionTimer = step.duration;
    this.meleeHitExecuted = false;
    this.meleeQueued = false;
    this.comboResetTimer = COMBAT_CONFIG.melee.comboWindowSec;

    // Face soft lock-on target or camera heading cleanly & lunge forward
    const aimDir = this.getAimDirection(_tmpVec);
    const attackYaw = Math.atan2(-aimDir.x, -aimDir.z);
    this.player.currYaw = attackYaw;
    const baseLunge = this.player.isFlying
      ? COMBAT_CONFIG.melee.flightLungeSpeed
      : COMBAT_CONFIG.melee.groundLungeSpeed;
    const lunge = baseLunge * this.activeHero.movement.lungeScale;
    this.player.velocity.x = aimDir.x * lunge;
    this.player.velocity.z = aimDir.z * lunge;
    if (this.player.isFlying) {
      this.player.velocity.y = THREE.MathUtils.clamp(aimDir.y * lunge * 0.7, -28, 28);
    }

    const tiltZ = stepIdx === 0 ? 0.3 : stepIdx === 1 ? -0.32 : 0;
    this.combat.spawnMeleeSlash(
      this.player.renderPos,
      attackYaw,
      step.slashRadius,
      step.slashColor,
      tiltZ,
    );
    this.sound.playMeleeSwing(stepIdx);

    if (this.activeHero.id === 'meridian') {
      this.signaturePowers.recordEchoAttack(
        this.elapsedSec,
        this.chunkManager.originX + this.player.currPos.x,
        this.player.currPos.y,
        this.chunkManager.originZ + this.player.currPos.z,
        attackYaw,
        'melee',
        stepIdx,
        aimDir,
        0,
      );
    }
  }

  private executeMeleeHitCheck(): void {
    const step = this.activeHero.meleeCombo[this.comboStep];
    const radius = this.player.isFlying
      ? COMBAT_CONFIG.melee.hitRadiusFlight
      : COMBAT_CONFIG.melee.hitRadiusGround;

    _playerFwd.set(-Math.sin(this.player.currYaw), 0, -Math.cos(this.player.currYaw));
    let anyHit = false;
    let anyKill = false;

    for (let i = 0; i < this.droneManager.drones.length; i++) {
      const d = this.droneManager.drones[i];
      if (!d.alive || d.realm !== this.activeRealm) continue;
      _tmpVec.set(
        d.localPos.x - this.player.currPos.x,
        d.localPos.y - (this.player.currPos.y + 1.25),
        d.localPos.z - this.player.currPos.z,
      );
      const dist = _tmpVec.length();
      if (dist > radius) continue;

      const horizLen = Math.hypot(_tmpVec.x, _tmpVec.z) || 1;
      const dot = (_tmpVec.x * _playerFwd.x + _tmpVec.z * _playerFwd.z) / horizLen;
      if (dot < COMBAT_CONFIG.melee.minForwardDot && dist > 2.6) continue;

      _tmpVec.divideScalar(Math.max(0.01, dist));
      const killed = this.droneManager.damageDrone(d, step.damage, _tmpVec, step.knockback);
      anyHit = true;
      if (killed) {
        anyKill = true;
        this.enemiesDefeated++;
        if (this.lockedDrone?.id === d.id) this.lockedDrone = null;
      }

      this.combat.spawnBurst(
        d.localPos,
        killed ? 0xff7b2f : step.slashColor,
        killed ? 32 : 16,
        killed ? 24 : 14,
        killed ? 0.65 : 0.34,
      );
    }

    if (anyHit) {
      this.hitstopTimer = (anyKill ? COMBAT_CONFIG.drone.hitstopOnKillMs : step.hitstopMs) / 1000;
      this.cameraRig.addShake(anyKill ? COMBAT_CONFIG.drone.defeatShake : step.shake);
      this.sound.playMeleeHit(this.comboStep);
      if (anyKill) this.sound.playDroneExplode();
    }
  }

  private beginBlastHold(): void {
    if (this.phase !== 'playing' || this.respawnTimer > 0) return;
    if (this.blastHeld) return;
    this.blastHeld = true;
    this.blastHoldTime = 0;
    this.blastCharging = false;
    this.blastChargeRatio = 0;
    this.chargeSoundPlayed = false;
  }

  private releaseBlastHold(): void {
    if (!this.blastHeld) return;
    const ratio = this.blastCharging ? this.blastChargeRatio : 0;
    this.blastHeld = false;
    this.blastCharging = false;
    this.blastHoldTime = 0;
    this.blastChargeRatio = 0;
    this.chargeSoundPlayed = false;
    this.fireEnergyBlast(ratio);
  }

  private fireEnergyBlast(chargeRatio: number): void {
    const cfg = COMBAT_CONFIG.blast;
    if (this.blastCooldown > 0 || this.activeAction === 'dodge' || this.respawnTimer > 0) return;

    const clamped = THREE.MathUtils.clamp(chargeRatio, 0, 1);
    const energyCost = Math.round(
      THREE.MathUtils.lerp(cfg.quickEnergyCost, cfg.chargedEnergyCost, clamped),
    );
    if (!this.spendEnergy(energyCost)) return;

    this.blastCooldown = THREE.MathUtils.lerp(
      cfg.quickCooldownSec,
      cfg.chargedCooldownSec,
      clamped,
    );
    this.activeAction = 'blast';
    this.actionDuration = cfg.animDuration;
    this.actionTimer = cfg.animDuration;

    const homingTarget = this.findSoftAimTarget();
    const dir = this.getAimDirection(_tmpVec, homingTarget);
    this.player.currYaw = Math.atan2(-dir.x, -dir.z);
    const muzzle = _tmpVec2
      .copy(this.player.renderPos)
      .addScaledVector(dir, 1.35);
    muzzle.y += 1.32;

    this.combat.spawnProjectile('player', muzzle, dir, {
      chargeRatio: clamped,
      homingTarget,
    });
    const isCharged = clamped > 0.35;
    this.combat.spawnBurst(
      muzzle,
      isCharged ? cfg.chargedColor : this.activeHero.colors.accentEmissive,
      isCharged ? 16 : 8,
      isCharged ? 14 : 9,
      isCharged ? 0.32 : 0.2,
    );
    if (isCharged) {
      this.combat.spawnShockwave(
        muzzle,
        this.activeHero.colors.accentEmissive,
        2.2 + clamped * 2.2,
        this.cameraRig.camera.position,
      );
    }
    this.cameraRig.addShake(isCharged ? 0.22 : 0.08);
    this.sound.playEnergyBlast(clamped);

    if (this.activeHero.id === 'meridian') {
      this.signaturePowers.recordEchoAttack(
        this.elapsedSec,
        this.chunkManager.originX + this.player.currPos.x,
        this.player.currPos.y,
        this.chunkManager.originZ + this.player.currPos.z,
        this.player.currYaw,
        'blast',
        0,
        dir,
        clamped,
      );
    }
  }

  private tryDodge(): void {
    const cfg = COMBAT_CONFIG.dodge;
    if (this.dodgeCooldown > 0 || this.respawnTimer > 0) return;
    if (!this.spendEnergy(cfg.energyCost)) return;

    this.dodgeCooldown = cfg.cooldownSec;
    this.invulnTimer = Math.max(this.invulnTimer, cfg.invulnSec);
    this.activeAction = 'dodge';
    this.actionDuration = cfg.durationSec;
    this.actionTimer = cfg.durationSec;
    this.meleeQueued = false;

    // Dodge along movement input, or perpendicular evasive sidestep if neutral
    const h = this.heldKeys;
    _tmpVec.set(0, 0, 0);
    _camDir.set(-Math.sin(this.cameraRig.yaw), 0, -Math.cos(this.cameraRig.yaw));
    _playerFwd.set(Math.cos(this.cameraRig.yaw), 0, -Math.sin(this.cameraRig.yaw));
    if (h.has('KeyW') || h.has('ArrowUp')) _tmpVec.add(_camDir);
    if (h.has('KeyS') || h.has('ArrowDown')) _tmpVec.sub(_camDir);
    if (h.has('KeyD') || h.has('ArrowRight')) _tmpVec.add(_playerFwd);
    if (h.has('KeyA') || h.has('ArrowLeft')) _tmpVec.sub(_playerFwd);
    if (_tmpVec.lengthSq() < 0.01) {
      _tmpVec.copy(_playerFwd);
    } else {
      _tmpVec.normalize();
    }

    const speed = this.player.isFlying ? cfg.flightSpeed : cfg.groundSpeed;
    this.player.velocity.x = _tmpVec.x * speed;
    this.player.velocity.z = _tmpVec.z * speed;
    this.combat.spawnBurst(this.player.renderPos, 0x7ce8ff, 12, 10, 0.3);
    this.cameraRig.addShake(cfg.shake);
    this.sound.playDodge();
  }

  private tryActivateTimeSlow(): void {
    const cfg = POWERS_CONFIG.timeSlow;
    if (this.timeSlowCooldown > 0 || this.timeSlowRemaining > 0 || this.rewind.isRewinding) return;
    if (!this.spendEnergy(cfg.energyCost)) return;
    this.timeSlowRemaining = cfg.durationSec;
    this.timeSlowCooldown = cfg.cooldownSec;
    this.missions.onTimePowerUsed(this.droneManager, this.missionCallbacks);
    this.sound.playTimeSlow(true);
    this.combat.spawnShockwave(this.player.renderPos, 0x67e8f9, 10.5, this.cameraRig.camera.position, true);
    this.cameraRig.addShake(0.18);
    this.emitHud();
  }

  private tryActivateRewind(): void {
    const cfg = POWERS_CONFIG.rewind;
    if (this.rewindCooldown > 0 || !this.rewind.canRewind()) return;
    if (!this.spendEnergy(cfg.energyCost)) return;
    if (!this.rewind.startRewind()) return;
    this.rewindCooldown = cfg.cooldownSec;
    this.missions.onTimePowerUsed(this.droneManager, this.missionCallbacks);
    this.activeAction = 'none';
    this.meleeQueued = false;
    this.blastHeld = false;
    this.blastCharging = false;
    this.lockedDrone = null;
    this.sound.playRewind();
    this.combat.clearProjectiles();
    this.cameraRig.addShake(0.24);
    this.emitHud();
  }

  private tryActivatePhaseShift(): void {
    const cfg = POWERS_CONFIG.phaseShift;
    if (this.phaseCooldown > 0 || this.rewind.isRewinding) return;
    if (!this.spendEnergy(cfg.energyCost)) return;

    const nextRealm: WorldRealm = this.activeRealm === 'normal' ? 'phase' : 'normal';
    this.activeRealm = nextRealm;
    this.phaseCooldown = cfg.cooldownSec;
    this.phaseFlashTimer = cfg.transitionDurationSec;
    this.lockedDrone = null;
    this.combat.clearProjectiles();
    this.droneManager.setActiveRealm(nextRealm);

    // Guarantee safe terrain & building roof clearance when shifting realms
    const wx = this.chunkManager.originX + this.player.currPos.x;
    const wz = this.chunkManager.originZ + this.player.currPos.z;
    const terrainFloor =
      Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(wx, wz, 'full')) +
      (this.player.isGrounded ? 0 : cfg.safeFloorClearance);
    const minSafeY = this.city.getSafeClearanceY(wx, Math.max(this.player.currPos.y, terrainFloor), wz);
    if (this.player.currPos.y < minSafeY) {
      this.player.currPos.y = minSafeY;
      this.player.prevPos.y = minSafeY;
      this.player.renderPos.y = minSafeY;
      this.player.velocity.y = Math.max(0, this.player.velocity.y);
    }

    this.sound.playPhaseShift(nextRealm === 'phase');
    this.combat.spawnShockwave(
      this.player.renderPos,
      nextRealm === 'phase' ? 0xc084fc : 0x38bdf8,
      12,
      this.cameraRig.camera.position,
      true,
    );
    this.combat.spawnBurst(
      this.player.renderPos,
      nextRealm === 'phase' ? 0xc084fc : 0x7dd3fc,
      24,
      16,
      0.5,
    );
    this.cameraRig.addShake(0.26);
    this.emitHud();
  }

  private tryActivateSignature(): void {
    if (this.rewind.isRewinding || this.respawnTimer > 0) return;
    const hero = this.activeHero;

    if (hero.signatureDimension === 'echo') {
      const cfg = POWERS_CONFIG.echo;
      if (this.signatureCooldown > 0) return;
      if (!this.spendEnergy(cfg.energyCost)) return;
      this.signatureCooldown = cfg.cooldownSec;
      this.signaturePowers.triggerEcho(
        this.elapsedSec,
        this.chunkManager.originX + this.player.currPos.x,
        this.player.currPos.y,
        this.chunkManager.originZ + this.player.currPos.z,
        this.player.currYaw,
      );
      this.sound.playEchoSummon();
      this.combat.spawnShockwave(
        this.player.renderPos,
        cfg.color,
        9.5,
        this.cameraRig.camera.position,
        true,
      );
      this.cameraRig.addShake(0.18);
      this.emitHud();
      return;
    }

    if (hero.signatureDimension === 'gravity') {
      const cfg = POWERS_CONFIG.gravity;
      if (this.signatureCooldown > 0) return;
      if (!this.spendEnergy(cfg.energyCost)) return;
      const res = this.signaturePowers.triggerGravity(
        this.player.currPos,
        this.cameraRig.yaw,
        this.chunkManager.originX,
        this.chunkManager.originZ,
        this.droneManager,
        (localCenter, mode, hits, kills) => {
          const isSlam = mode === 'slam';
          const color =
            mode === 'pull' ? cfg.colorPull : mode === 'lift' ? cfg.colorLift : cfg.colorSlam;
          this.sound.playGravityPulse(isSlam);
          this.combat.spawnShockwave(
            localCenter,
            color,
            isSlam ? cfg.slamRadius * 0.65 : cfg.radius * 0.5,
            this.cameraRig.camera.position,
            true,
          );
          this.combat.spawnBurst(localCenter, color, isSlam ? 34 : 20, isSlam ? 26 : 16, 0.52);
          if (hits > 0) {
            this.enemiesDefeated += kills;
            if (this.lockedDrone && !this.lockedDrone.alive) this.lockedDrone = null;
            this.hitstopTimer = (isSlam ? 78 : 34) / 1000;
            if (kills > 0) this.sound.playDroneExplode();
          }
          this.cameraRig.addShake(isSlam ? 0.55 : 0.24);
        },
      );
      this.signatureCooldown = res.nextCooldown;
      this.emitHud();
      return;
    }

    if (hero.signatureDimension === 'probability') {
      const cfg = POWERS_CONFIG.probability;
      if (this.signaturePowers.probabilityActive) {
        const chosen = this.signaturePowers.collapseProbability();
        if (!chosen) return;
        this.signatureCooldown = cfg.cooldownSec;
        const lx = chosen.worldX - this.chunkManager.originX;
        const lz = chosen.worldZ - this.chunkManager.originZ;
        this.combat.spawnBurst(this.player.renderPos, cfg.color, 16, 12, 0.35);
        this.player.currPos.set(lx, chosen.worldY, lz);
        this.player.prevPos.copy(this.player.currPos);
        this.player.renderPos.copy(this.player.currPos);
        this.player.velocity.multiplyScalar(0.25);
        this.invulnTimer = Math.max(this.invulnTimer, 0.55);
        this.sound.playProbability(true);
        this.combat.spawnShockwave(
          this.player.renderPos,
          cfg.color,
          9.5,
          this.cameraRig.camera.position,
          true,
        );
        this.combat.spawnBurst(this.player.renderPos, cfg.selectedColor, 22, 16, 0.42);
        this.cameraRig.addShake(0.28);

        if (chosen.isStrike) {
          let kills = 0;
          let hits = 0;
          const knockDir = _tmpVec;
          for (let i = 0; i < this.droneManager.drones.length; i++) {
            const d = this.droneManager.drones[i];
            if (!d.alive || d.realm !== this.activeRealm) continue;
            if (d.localPos.distanceTo(this.player.currPos) <= cfg.strikeRadius) {
              knockDir.subVectors(d.localPos, this.player.currPos).normalize();
              const k = this.droneManager.damageDrone(d, cfg.strikeDamage, knockDir, 28);
              hits++;
              if (k) {
                kills++;
                if (this.lockedDrone?.id === d.id) this.lockedDrone = null;
              }
              this.combat.spawnBurst(d.localPos, cfg.color, 20, 18, 0.45);
            }
          }
          if (hits > 0) {
            this.enemiesDefeated += kills;
            this.hitstopTimer = (kills > 0 ? 75 : 44) / 1000;
            this.sound.playMeleeHit(2);
            if (kills > 0) this.sound.playDroneExplode();
          }
        }
        this.emitHud();
      } else {
        if (this.signatureCooldown > 0) return;
        if (!this.spendEnergy(cfg.energyCost)) return;
        this.signaturePowers.placeProbabilityMarkers(
          this.player.currPos,
          this.cameraRig.yaw,
          this.chunkManager.originX,
          this.chunkManager.originZ,
          this.droneManager,
          this.lockedDrone,
        );
        this.sound.playProbability(false);
        this.emitHud();
      }
    }
  }

  private applyRealmVisuals(blend: number): void {
    const pN = POWERS_CONFIG.phaseShift.normalPalette;
    const pP = POWERS_CONFIG.phaseShift.phasePalette;
    const lerpCol = (hexA: number, hexB: number) =>
      this._colOut.copy(this._colA.setHex(hexA)).lerp(this._colB.setHex(hexB), blend);

    const zCol = lerpCol(pN.zenith, pP.zenith).getHex();
    const hCol = lerpCol(pN.horizon, pP.horizon).getHex();
    const gCol = lerpCol(pN.ground, pP.ground).getHex();
    const sCol = lerpCol(pN.sun, pP.sun).getHex();
    this.sky.setPalette(zCol, hCol, gCol, sCol);
    this.sky.setPhaseBlend(blend);
    this.ocean.setPhaseBlend(blend);
    this.windMaterial.color.copy(lerpCol(0xffffff, 0xc4b5fd));

    const fogCol = lerpCol(pN.fogColor, pP.fogColor);
    (this.scene.background as THREE.Color).copy(fogCol);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(fogCol);
      this.scene.fog.density = THREE.MathUtils.lerp(pN.fogDensity, pP.fogDensity, blend);
    }
    this.hemiLight.color.copy(lerpCol(pN.hemiSky, pP.hemiSky));
    this.hemiLight.groundColor.copy(lerpCol(pN.hemiGround, pP.hemiGround));
    this.sunLight.color.copy(lerpCol(pN.sunLight, pP.sunLight));
    this.sunLight.intensity = THREE.MathUtils.lerp(pN.sunIntensity, pP.sunIntensity, blend);
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(pN.exposure, pP.exposure, blend);
  }

  public applySettings(settings: GameSettings): void {
    this.keyBindings = { ...settings.bindings };
    this.sound.setVolume(settings.volume);
    this.sound.setMuted(settings.muted);

    const cfg = GRAPHICS_PRESET_INFO[settings.graphicsPreset];
    this.windOpacityScale = cfg.windParticleOpacity;
    this.bloomEnabled = cfg.bloom && !this.isSoftwareGl;

    if (!this.isSoftwareGl) {
      const pr = Math.min(window.devicePixelRatio, cfg.maxPixelRatio);
      this.renderer.setPixelRatio(pr);
      this.composer?.setPixelRatio(pr);
      this.renderer.shadowMap.enabled = cfg.shadows;
      this.sunLight.castShadow = cfg.shadows;
      if (this.currentShadowSize !== cfg.shadowMapSize) {
        this.currentShadowSize = cfg.shadowMapSize;
        this.sunLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
      }
      if (this.bloomPass) {
        this.bloomPass.strength = cfg.bloomStrength;
        this.bloomPass.radius = cfg.bloomRadius;
        this.bloomPass.threshold = cfg.bloomThreshold;
      }
      this.ocean.setQuality(settings.graphicsPreset === 'high');
    }
    this.emitHud();
  }

  private handlePlayerDamaged(damage: number, knockDir: THREE.Vector3, knockSpeed: number): void {
    if (this.invulnTimer > 0 || this.respawnTimer > 0) return;
    this.health = Math.max(0, this.health - damage);
    this.invulnTimer = COMBAT_CONFIG.player.hurtInvulnSec;
    this.hurtFlashTimer = COMBAT_CONFIG.player.hurtFlashDuration;
    this.player.velocity.x += knockDir.x * knockSpeed;
    this.player.velocity.z += knockDir.z * knockSpeed;
    this.cameraRig.addShake(0.36);
    this.sound.playPlayerHit();

    if (this.health <= 0) {
      this.respawnTimer = COMBAT_CONFIG.player.respawnDelaySec;
      this.lockedDrone = null;
      this.activeAction = 'none';
      this.combat.spawnBurst(this.player.renderPos, 0xff5a2e, 24, 16, 0.5);
    }
    this.emitHud();
  }

  private updateCombatTimersAndActions(dt: number): void {
    const pCfg = COMBAT_CONFIG.player;

    if (this.respawnTimer > 0) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.resetToSpawn(true);
      }
      return;
    }

    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.hurtFlashTimer = Math.max(0, this.hurtFlashTimer - dt);
    this.blastCooldown = Math.max(0, this.blastCooldown - dt);
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    this.timeSlowCooldown = Math.max(0, this.timeSlowCooldown - dt);
    this.rewindCooldown = Math.max(0, this.rewindCooldown - dt);
    this.phaseCooldown = Math.max(0, this.phaseCooldown - dt);
    this.signatureCooldown = Math.max(0, this.signatureCooldown - dt);
    this.switchCooldown = Math.max(0, this.switchCooldown - dt);
    this.switchFlashTimer = Math.max(0, this.switchFlashTimer - dt);
    this.phaseFlashTimer = Math.max(0, this.phaseFlashTimer - dt);

    // Tick background cooldowns on inactive heroes so switching feels responsive
    for (let i = 0; i < this.heroStates.length; i++) {
      if (i === this.activeHeroIndex) continue;
      const s = this.heroStates[i];
      s.blastCooldown = Math.max(0, s.blastCooldown - dt);
      s.dodgeCooldown = Math.max(0, s.dodgeCooldown - dt);
      s.timeSlowCooldown = Math.max(0, s.timeSlowCooldown - dt);
      s.rewindCooldown = Math.max(0, s.rewindCooldown - dt);
      s.phaseCooldown = Math.max(0, s.phaseCooldown - dt);
      s.signatureCooldown = Math.max(0, s.signatureCooldown - dt);
    }

    if (this.riftBannerTimer > 0) {
      this.riftBannerTimer = Math.max(0, this.riftBannerTimer - dt);
      if (this.riftBannerTimer <= 0) this.riftBannerText = null;
    }

    if (this.timeSlowRemaining > 0) {
      this.timeSlowRemaining = Math.max(0, this.timeSlowRemaining - dt);
      if (this.timeSlowRemaining <= 0) {
        this.sound.playTimeSlow(false);
      }
    }

    if (this.pendingTimeSlow) {
      this.pendingTimeSlow = false;
      this.tryActivateTimeSlow();
    }
    if (this.pendingRewind) {
      this.pendingRewind = false;
      this.tryActivateRewind();
    }
    if (this.pendingPhaseShift) {
      this.pendingPhaseShift = false;
      this.tryActivatePhaseShift();
    }
    if (this.pendingSignature) {
      this.pendingSignature = false;
      this.tryActivateSignature();
    }

    if (this.energyRegenDelayTimer > 0) {
      this.energyRegenDelayTimer = Math.max(0, this.energyRegenDelayTimer - dt);
    } else {
      const hStats = this.activeHero.stats;
      this.energy = Math.min(hStats.maxEnergy, this.energy + hStats.energyRegenPerSec * dt);
    }

    if (this.pendingLockToggle) {
      this.pendingLockToggle = false;
      this.acquireOrCycleLockOn();
    }

    if (this.pendingSpawnDrones) {
      this.pendingSpawnDrones = false;
      const fwdX = -Math.sin(this.cameraRig.yaw);
      const fwdZ = -Math.cos(this.cameraRig.yaw);
      this.droneManager.spawnGroup(
        this.player.currPos.x + fwdX * 26,
        this.player.currPos.z + fwdZ * 26,
        COMBAT_CONFIG.drone.spawnGroupSize,
        this.chunkManager.originX,
        this.chunkManager.originZ,
      );
      this.emitHud();
    }

    // Break soft lock-on if target died, switched realm, or wandered far out of range
    if (this.lockedDrone) {
      if (
        !this.lockedDrone.alive ||
        this.lockedDrone.realm !== this.activeRealm ||
        this.lockedDrone.localPos.distanceTo(this.player.renderPos) > COMBAT_CONFIG.lockOn.breakRange
      ) {
        this.lockedDrone = null;
      }
    }

    if (this.pendingDodge) {
      this.pendingDodge = false;
      this.tryDodge();
    }

    // Track hold-to-charge Energy Blast timing
    if (this.blastHeld && this.respawnTimer <= 0 && this.activeAction !== 'dodge') {
      const cfgB = COMBAT_CONFIG.blast;
      this.blastHoldTime += dt;
      if (this.blastHoldTime >= cfgB.chargeStartDelaySec && this.energy >= cfgB.quickEnergyCost) {
        this.blastCharging = true;
        if (!this.chargeSoundPlayed) {
          this.chargeSoundPlayed = true;
          this.sound.playChargeStart();
        }
        const chargeElapsed = this.blastHoldTime - cfgB.chargeStartDelaySec;
        const rawRatio = Math.min(1, chargeElapsed / cfgB.chargeMaxSec);
        // Cap visual/power charge to affordable energy ratio
        const maxAffordable = THREE.MathUtils.clamp(
          (this.energy - cfgB.quickEnergyCost) / (cfgB.chargedEnergyCost - cfgB.quickEnergyCost),
          0,
          1,
        );
        this.blastChargeRatio = Math.min(rawRatio, maxAffordable);
      }
    }

    // Keep soft-aim indicator live for center reticle highlight
    this.aimHasTarget = this.findSoftAimTarget() !== null;

    if (this.pendingMelee) {
      this.pendingMelee = false;
      if (this.activeAction === 'none') {
        const nextStep =
          this.comboResetTimer > 0
            ? (this.comboStep + 1) % this.activeHero.meleeCombo.length
            : 0;
        this.startMeleeStep(nextStep);
      } else if (this.activeAction === 'melee') {
        this.meleeQueued = true;
      }
    }

    if (this.comboResetTimer > 0 && this.activeAction === 'none') {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer <= 0) this.comboStep = 0;
    }

    if (this.activeAction !== 'none') {
      this.actionTimer -= dt;
      if (this.activeAction === 'melee' && !this.meleeHitExecuted) {
        const step = this.activeHero.meleeCombo[this.comboStep];
        const elapsedAction = this.actionDuration - this.actionTimer;
        if (elapsedAction >= step.hitTime) {
          this.meleeHitExecuted = true;
          this.executeMeleeHitCheck();
        }
      }

      if (this.actionTimer <= 0) {
        if (this.activeAction === 'melee' && this.meleeQueued) {
          this.startMeleeStep((this.comboStep + 1) % this.activeHero.meleeCombo.length);
        } else {
          this.activeAction = 'none';
          this.meleeQueued = false;
        }
      }
    }
  }

  private updateInputSnapshot(): void {
    const h = this.heldKeys;
    const b = this.keyBindings;
    this.inputState.forward = h.has(b.forward) || h.has('ArrowUp');
    this.inputState.backward = h.has(b.backward) || h.has('ArrowDown');
    this.inputState.left = h.has(b.left) || h.has('ArrowLeft');
    this.inputState.right = h.has(b.right) || h.has('ArrowRight');
    this.inputState.jump = h.has(b.jump);
    this.inputState.descend = h.has(b.descend) || h.has('ControlLeft') || h.has('ControlRight');
    this.inputState.sprint = h.has(b.sprint) || h.has('ShiftRight');
    this.inputState.walkMode = this.walkMode;
    this.inputState.justJumped = this.pendingJump;
    this.inputState.justToggledFlight = this.pendingFlightToggle;
    this.pendingJump = false;
    this.pendingFlightToggle = false;
  }

  private checkFloatingOriginShift(): void {
    const px = this.player.currPos.x;
    const pz = this.player.currPos.z;
    if (Math.hypot(px, pz) > WORLD_CONFIG.originShiftThreshold) {
      const shiftX = Math.round(px / 512) * 512;
      const shiftZ = Math.round(pz / 512) * 512;
      if (shiftX !== 0 || shiftZ !== 0) {
        this.chunkManager.applyOriginShift(shiftX, shiftZ);
        this.city.applyOriginShift(shiftX, shiftZ);
        this.player.applyOriginShift(shiftX, shiftZ);
        this.cameraRig.applyOriginShift(shiftX, shiftZ);
        this.droneManager.applyOriginShift(shiftX, shiftZ);
        this.combat.applyOriginShift(shiftX, shiftZ);
        this.windPoints.position.x -= shiftX;
        this.windPoints.position.z -= shiftZ;
      }
    }
  }

  private updateSunPosition(): void {
    const texelWorld = (this.shadowSpan * 2) / Math.max(256, this.currentShadowSize);
    const snapX = Math.round(this.player.renderPos.x / texelWorld) * texelWorld;
    const snapZ = Math.round(this.player.renderPos.z / texelWorld) * texelWorld;
    this.sunLight.target.position.set(snapX, this.player.renderPos.y, snapZ);
    this.sunLight.position.set(
      snapX + this.sunDirection.x * 360,
      this.player.renderPos.y + this.sunDirection.y * 360,
      snapZ + this.sunDirection.z * 360,
    );
    this.sunLight.target.updateMatrixWorld();
  }

  private updateWindParticles(dt: number): void {
    const speed = this.telemetry.speedMs;
    const show = (this.player.isFlying && speed > 18) || (this.player.isDiving && speed > 15);
    const targetOpacity = show
      ? THREE.MathUtils.clamp((speed - 15) / 110, 0.16, this.windOpacityScale)
      : 0;
    this.windMaterial.opacity = THREE.MathUtils.damp(this.windMaterial.opacity, targetOpacity, 6, dt);
    this.windPoints.visible = this.windMaterial.opacity > 0.02;
    if (!this.windPoints.visible) return;

    this.windPoints.position.copy(this.player.renderPos);
    const attr = this.windPoints.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const vx = this.player.velocity.x * dt * 1.15;
    const vy = this.player.velocity.y * dt * 1.15;
    const vz = this.player.velocity.z * dt * 1.15;

    for (let i = 0; i < WIND_PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      let x = arr[i3] - vx;
      let y = arr[i3 + 1] - vy;
      let z = arr[i3 + 2] - vz;
      if (x > 45) x -= 90;
      else if (x < -45) x += 90;
      if (y > 26) y -= 52;
      else if (y < -26) y += 52;
      if (z > 45) z -= 90;
      else if (z < -45) z += 90;
      arr[i3] = x;
      arr[i3 + 1] = y;
      arr[i3 + 2] = z;
    }
    attr.needsUpdate = true;
  }

  private emitHud(): void {
    const wx = this.telemetry.worldX;
    const wz = this.telemetry.worldZ;
    const activeHero = this.activeHero;
    const accentHex = `#${activeHero.colors.accentEmissive.toString(16).padStart(6, '0')}`;

    this.saveCurrentHeroState();
    const roster: HeroRosterHudItem[] = HERO_ROSTER.map((spec, idx) => {
      const s = this.heroStates[idx];
      const sig = spec.powers.find((p) => p.dimension === spec.signatureDimension);
      return {
        id: spec.id,
        codename: spec.codename,
        role: spec.role,
        hotkey: spec.hotkey,
        accentHex: `#${spec.colors.accentEmissive.toString(16).padStart(6, '0')}`,
        health: Math.round(s.health),
        maxHealth: spec.stats.maxHealth,
        energy: Math.round(s.energy),
        maxEnergy: spec.stats.maxEnergy,
        signatureName: sig?.name ?? '',
        active: idx === this.activeHeroIndex,
      };
    });

    const powers: PowerHudState[] = activeHero.powers.map((spec) => {
      if (spec.dimension === 'time-slow') {
        return {
          id: spec.id,
          name: spec.name,
          icon: spec.icon,
          keyLabel: spec.keyLabel,
          energyCost: spec.energyCost,
          cooldownRemaining: this.timeSlowCooldown,
          cooldownMax: spec.cooldownSec,
          active: this.timeSlowRemaining > 0,
          ready:
            this.timeSlowCooldown <= 0 &&
            this.timeSlowRemaining <= 0 &&
            this.energy >= spec.energyCost,
          statusText:
            this.timeSlowRemaining > 0 ? `${this.timeSlowRemaining.toFixed(1)}s` : undefined,
        };
      }
      if (spec.dimension === 'time-rewind') {
        return {
          id: spec.id,
          name: spec.name,
          icon: spec.icon,
          keyLabel: spec.keyLabel,
          energyCost: spec.energyCost,
          cooldownRemaining: this.rewindCooldown,
          cooldownMax: spec.cooldownSec,
          active: this.rewind.isRewinding,
          ready:
            this.rewindCooldown <= 0 &&
            this.rewind.canRewind() &&
            this.energy >= spec.energyCost,
          statusText: this.rewind.isRewinding
            ? 'REW'
            : `${this.rewind.getBufferedSeconds().toFixed(0)}s`,
        };
      }
      if (spec.dimension === 'phase') {
        return {
          id: spec.id,
          name: spec.name,
          icon: spec.icon,
          keyLabel: spec.keyLabel,
          energyCost: spec.energyCost,
          cooldownRemaining: this.phaseCooldown,
          cooldownMax: spec.cooldownSec,
          active: this.activeRealm === 'phase',
          ready: this.phaseCooldown <= 0 && this.energy >= spec.energyCost,
          statusText: this.activeRealm === 'phase' ? 'ECHO' : undefined,
        };
      }
      if (spec.dimension === 'echo') {
        const echoOn = this.signaturePowers.getEchoActive();
        return {
          id: spec.id,
          name: spec.name,
          icon: spec.icon,
          keyLabel: spec.keyLabel,
          energyCost: spec.energyCost,
          cooldownRemaining: this.signatureCooldown,
          cooldownMax: spec.cooldownSec,
          active: echoOn,
          ready: this.signatureCooldown <= 0 && this.energy >= spec.energyCost,
          statusText: echoOn ? 'LIVE' : 'Echo',
        };
      }
      if (spec.dimension === 'gravity') {
        return {
          id: spec.id,
          name: spec.name,
          icon: spec.icon,
          keyLabel: spec.keyLabel,
          energyCost: spec.energyCost,
          cooldownRemaining: this.signatureCooldown,
          cooldownMax:
            this.signaturePowers.gravityMode === 'pull'
              ? POWERS_CONFIG.gravity.slamCooldownSec
              : POWERS_CONFIG.gravity.cooldownSec,
          active: false,
          ready: this.signatureCooldown <= 0 && this.energy >= spec.energyCost,
          statusText: this.signaturePowers.gravityMode.toUpperCase(),
        };
      }
      // Probability
      const probOn = this.signaturePowers.probabilityActive;
      return {
        id: spec.id,
        name: spec.name,
        icon: spec.icon,
        keyLabel: spec.keyLabel,
        energyCost: probOn ? 0 : spec.energyCost,
        cooldownRemaining: this.signatureCooldown,
        cooldownMax: spec.cooldownSec,
        active: probOn,
        ready: probOn || (this.signatureCooldown <= 0 && this.energy >= spec.energyCost),
        statusText: probOn ? 'BLINK' : 'Mark',
      };
    });

    this.callbacks.onHudUpdate({
      activeHeroId: activeHero.id,
      activeHeroIndex: this.activeHeroIndex,
      heroName: activeHero.codename,
      heroRole: activeHero.role,
      heroAccentHex: accentHex,
      switchCooldown: this.switchCooldown,
      switchFlash: Math.min(1, this.switchFlashTimer / POWERS_CONFIG.switching.transitionSec),
      radialOpen: this.radialOpen,
      roster,
      regionName: getRegionName(wx, wz, this.telemetry.groundY),
      mode: this.telemetry.mode,
      speedKmh: Math.round(this.telemetry.speedMs * 3.6),
      altitudeM: Math.round(this.telemetry.altitude),
      worldXKm: Number((wx / 1000).toFixed(1)),
      worldZKm: Number((wz / 1000).toFixed(1)),
      headingDeg: Math.round(this.telemetry.headingDeg),
      isFlying: this.telemetry.isFlying,
      isBoosting: this.telemetry.isBoosting,
      isDiving: this.telemetry.isDiving,
      walkMode: this.walkMode,
      pointerLocked: this.pointerLocked,
      muted: this.sound.isMuted(),
      health: Math.round(this.health),
      maxHealth: activeHero.stats.maxHealth,
      energy: Math.round(this.energy),
      maxEnergy: activeHero.stats.maxEnergy,
      comboStep: this.activeAction === 'melee' ? this.comboStep + 1 : 0,
      enemiesAlive: this.droneManager.getActiveCount(),
      enemiesDefeated: this.enemiesDefeated,
      hurtFlash: Math.min(1, this.hurtFlashTimer / COMBAT_CONFIG.player.hurtFlashDuration),
      blastCharge: this.blastCharging ? this.blastChargeRatio : 0,
      aimHasTarget: this.aimHasTarget,
      isRespawning: this.respawnTimer > 0,
      respawnSec: Number(Math.max(0, this.respawnTimer).toFixed(1)),
      inPhaseRealm: this.activeRealm === 'phase',
      timeSlowBlend: this.timeSlowBlend,
      isRewinding: this.rewind.isRewinding,
      phaseFlash: Math.min(1, this.phaseFlashTimer / POWERS_CONFIG.phaseShift.transitionDurationSec),
      riftBanner: this.riftBannerText,
      powers,
      lockedTarget:
        this.lockedDrone && this.lockedDrone.alive
          ? {
              name:
                this.lockedDrone.kind === 'boss'
                  ? 'Kaelen-Zero'
                  : this.lockedDrone.kind === 'wraith'
                    ? POWERS_CONFIG.wraith.name
                    : COMBAT_CONFIG.drone.name,
              hp: Math.round(this.lockedDrone.hp),
              maxHp: this.lockedDrone.maxHp,
              state: this.lockedDrone.state,
              distanceM: Math.round(this.lockedDrone.localPos.distanceTo(this.player.renderPos)),
            }
          : null,
      worldX: wx,
      worldZ: wz,
      worldMapOpen: this.worldMapOpen,
      hasSave: hasSavedGame(),
      saveToast: this.saveToast,
      enemyDots: this.droneManager.drones
        .filter((d) => d.alive && d.realm === this.activeRealm)
        .slice(0, 32)
        .map((d) => ({
          x: this.chunkManager.originX + d.localPos.x,
          z: this.chunkManager.originZ + d.localPos.z,
          kind: d.kind,
        })),
      mission: this.missions.getHudState(this.droneManager, this.activeRealm),
    });
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.timeoutId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.timeoutId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.timeoutId = window.setTimeout(cb, 80);
      }
    };
    this.timeoutId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTimeMs) / 1000;
    this.lastTimeMs = now;
    const frameDt = Math.min(Math.max(rawDt, 0.001), MOVEMENT_CONFIG.physics.maxFrameDt);

    // Hit-stop or World Map briefly freezes simulation; radial wheel slows world time
    let simDt = frameDt;
    if (this.phase === 'playing' && this.worldMapOpen) {
      simDt = 0;
    } else if (this.hitstopTimer > 0 && this.phase === 'playing') {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - frameDt);
      simDt = 0;
    } else if (this.radialOpen && this.phase === 'playing') {
      simDt = frameDt * POWERS_CONFIG.switching.wheelTimeScale;
    }

    if (this.saveToastTimer > 0) {
      this.saveToastTimer = Math.max(0, this.saveToastTimer - frameDt);
      if (this.saveToastTimer <= 0) this.saveToast = null;
    }

    if (this.phase !== 'paused' && !this.worldMapOpen) {
      this.elapsedSec += simDt;
    }

    if (this.phase === 'title') {
      this.cameraRig.updateTitlePan(
        frameDt,
        this.elapsedSec,
        this.player.renderPos,
        this.chunkManager.originX,
        this.chunkManager.originZ,
      );
      this.sky.update(this.cameraRig.camera.position, this.elapsedSec);
      this.city.update(
        frameDt,
        this.elapsedSec,
        this.chunkManager.originX + this.player.renderPos.x,
        this.chunkManager.originZ + this.player.renderPos.z,
      );
      this.ocean.update(
        this.player.renderPos.x,
        this.player.renderPos.z,
        this.chunkManager.originX + this.player.renderPos.x,
        this.chunkManager.originZ + this.player.renderPos.z,
        this.elapsedSec,
      );
      this.sound.updateWind(4, 15, false, false);
    } else if (this.phase === 'playing') {
      if (simDt > 0) {
        this.updateCombatTimersAndActions(simDt);

        // Smooth visual blends for Time Slow & parallel Phase Realm
        const targetSlow = this.timeSlowRemaining > 0 ? 1 : 0;
        this.timeSlowBlend = THREE.MathUtils.damp(
          this.timeSlowBlend,
          targetSlow,
          POWERS_CONFIG.timeSlow.blendLambda,
          simDt,
        );
        const targetPhase = this.activeRealm === 'phase' ? 1 : 0;
        const prevPhase = this.phaseBlend;
        this.phaseBlend = THREE.MathUtils.damp(this.phaseBlend, targetPhase, 5.8, simDt);
        if (Math.abs(this.phaseBlend - prevPhase) > 0.0005) {
          this.applyRealmVisuals(this.phaseBlend);
          this.city.setPhaseBlend(this.phaseBlend);
        }

        const playerDt =
          simDt *
          THREE.MathUtils.lerp(1, POWERS_CONFIG.timeSlow.playerTimeScale, this.timeSlowBlend);
        const enemyDt =
          simDt *
          THREE.MathUtils.lerp(1, POWERS_CONFIG.timeSlow.worldTimeScale, this.timeSlowBlend);

        if (this.rewind.isRewinding) {
          // Smoothly replay backwards along the 5-second ghost trail (energy spent is NOT refunded)
          this.rewind.updatePlayback(
            simDt,
            (wx, wy, wz, yaw) => {
              const lx = wx - this.chunkManager.originX;
              const lz = wz - this.chunkManager.originZ;
              this.player.currPos.set(lx, wy, lz);
              this.player.prevPos.copy(this.player.currPos);
              this.player.renderPos.copy(this.player.currPos);
              this.player.currYaw = yaw;
              this.player.prevYaw = yaw;
              this.player.renderYaw = yaw;
              this.player.rig.root.position.copy(this.player.renderPos);
              this.player.rig.root.rotation.y = yaw;
            },
            (snap) => {
              const terrainFloor =
                Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(snap.worldX, snap.worldZ, 'full')) +
                (snap.isGrounded ? 0 : POWERS_CONFIG.phaseShift.safeFloorClearance);
              const ly = this.city.getSafeClearanceY(
                snap.worldX,
                Math.max(snap.worldY, terrainFloor),
                snap.worldZ,
              );
              this.player.currPos.set(
                snap.worldX - this.chunkManager.originX,
                ly,
                snap.worldZ - this.chunkManager.originZ,
              );
              this.player.prevPos.copy(this.player.currPos);
              this.player.renderPos.copy(this.player.currPos);
              this.player.velocity.set(snap.vx, snap.vy, snap.vz);
              this.player.currYaw = snap.yaw;
              this.player.prevYaw = snap.yaw;
              this.player.renderYaw = snap.yaw;
              this.player.isFlying = snap.isFlying;
              this.player.isGrounded = snap.isGrounded;
              // Restore health & enemies — energy spent is explicitly NOT refunded
              this.health = Math.max(1, snap.health);
              this.droneManager.restoreStates(
                this.chunkManager.originX,
                this.chunkManager.originZ,
                snap.enemies,
                snap.enemyCount,
              );
              this.combat.spawnBurst(this.player.renderPos, 0x7dd3fc, 22, 14, 0.45);
              this.emitHud();
            },
          );
          this.rewind.updateVisualTrail(this.chunkManager.originX, this.chunkManager.originZ);
        } else {
          const fixedDt = MOVEMENT_CONFIG.physics.fixedDt;
          this.physicsAccum += playerDt;
          let steps = 0;
          while (this.physicsAccum >= fixedDt && steps < MOVEMENT_CONFIG.physics.maxSubsteps) {
            if (this.respawnTimer <= 0) {
              this.updateInputSnapshot();
              this.player.stepPhysics(
                fixedDt,
                this.inputState,
                this.cameraRig.yaw,
                this.chunkManager.originX,
                this.chunkManager.originZ,
              );
            }
            this.physicsAccum -= fixedDt;
            steps++;
          }
          if (steps === MOVEMENT_CONFIG.physics.maxSubsteps) {
            this.physicsAccum = 0;
          }

          if (this.player.didFootstep) {
            this.sound.playFootstep(this.player.mode === 'sprint');
            this.player.didFootstep = false;
          }
          if (this.player.didJump) {
            this.sound.playJump();
            this.player.didJump = false;
          }
          if (this.player.didLand) {
            const intensity = this.player.lastLandIntensity;
            this.sound.playLand(intensity);
            if (intensity > 0.52) {
              this.combat.spawnShockwave(
                this.player.renderPos,
                0x9be6ff,
                4.2 + intensity * 6.0,
                this.cameraRig.camera.position,
                true,
              );
              this.combat.spawnBurst(this.player.renderPos, 0xcbd5e1, 18, 12, 0.5);
              this.cameraRig.addShake(0.18 + intensity * 0.34);
            }
            this.player.didLand = false;
          }
          if (this.player.didToggleFlight) {
            this.sound.playFlightToggle(this.player.isFlying);
            this.player.didToggleFlight = false;
          }

          this.checkFloatingOriginShift();

          const alpha = this.physicsAccum / fixedDt;
          this.player.applyVisualState(
            alpha,
            playerDt,
            this.elapsedSec,
            this.chunkManager.originX,
            this.chunkManager.originZ,
            this.telemetry,
            this.walkMode,
          );

          const actionProgress =
            this.actionDuration > 0
              ? Math.min(1, Math.max(0, 1 - this.actionTimer / this.actionDuration))
              : 0;
          this.player.applyCombatPose(
            this.activeAction,
            this.comboStep,
            actionProgress,
            this.blastCharging ? this.blastChargeRatio : 0,
            this.elapsedSec,
            playerDt,
          );

          // Record state into the fixed-size 5-second ring buffer
          if (this.respawnTimer <= 0) {
            this.rewind.recordTick(
              simDt,
              this.chunkManager.originX + this.player.currPos.x,
              this.player.currPos.y,
              this.chunkManager.originZ + this.player.currPos.z,
              this.player.velocity.x,
              this.player.velocity.y,
              this.player.velocity.z,
              this.player.currYaw,
              this.health,
              this.player.isFlying,
              this.player.isGrounded,
              (outSlots, maxCount) =>
                this.droneManager.captureStates(
                  this.chunkManager.originX,
                  this.chunkManager.originZ,
                  outSlots,
                  maxCount,
                ),
            );
          }
          this.rewind.updateVisualTrail(this.chunkManager.originX, this.chunkManager.originZ);
        }

        const worldX = this.chunkManager.originX + this.player.renderPos.x;
        const worldZ = this.chunkManager.originZ + this.player.renderPos.z;
        this.chunkManager.update(worldX, worldZ);
        this.city.update(enemyDt, this.elapsedSec, worldX, worldZ);

        // Update floating shortcut rifts inside parallel Echo Realm
        this.phaseRifts.update(
          simDt,
          this.elapsedSec,
          this.phaseBlend,
          this.activeRealm === 'phase',
          this.player.renderPos,
          this.cameraRig.camera.position,
          this.chunkManager.originX,
          this.chunkManager.originZ,
          (destWX, destWY, destWZ, label, color) => {
            this.player.currPos.set(
              destWX - this.chunkManager.originX,
              destWY,
              destWZ - this.chunkManager.originZ,
            );
            this.player.prevPos.copy(this.player.currPos);
            this.player.renderPos.copy(this.player.currPos);
            this.player.isFlying = true;
            this.player.isGrounded = false;
            this.player.velocity.multiplyScalar(0.35);
            this.phaseFlashTimer = POWERS_CONFIG.phaseShift.transitionDurationSec;
            this.riftBannerText = `Rift Transit · ${label}`;
            this.riftBannerTimer = 2.2;
            this.sound.playRiftWarp();
            this.combat.spawnShockwave(this.player.renderPos, color, 11, this.cameraRig.camera.position);
            this.combat.spawnBurst(this.player.renderPos, color, 26, 18, 0.55);
            this.cameraRig.snapToPlayer(this.player.renderPos);
            this.cameraRig.addShake(0.3);
            this.emitHud();
          },
        );

        // Update hero-unique 5th-dimension signature power VFX & Echo attack replays
        this.cameraRig.camera.getWorldDirection(_camDir);
        this.signaturePowers.update(
          playerDt,
          this.elapsedSec,
          this.player.renderPos,
          this.cameraRig.camera.position,
          _camDir,
          this.chunkManager.originX,
          this.chunkManager.originZ,
          this.droneManager,
          (action, localOrigin) => {
            if (action.kind === 'melee') {
              const step = HERO_ROSTER[0].meleeCombo[action.comboStep % 3];
              this.combat.spawnMeleeSlash(
                localOrigin,
                action.yaw,
                step.slashRadius * 1.2,
                POWERS_CONFIG.echo.color,
                0,
              );
              this.sound.playMeleeSwing(action.comboStep % 3);
              let kills = 0;
              for (let i = 0; i < this.droneManager.drones.length; i++) {
                const d = this.droneManager.drones[i];
                if (!d.alive || d.realm !== this.activeRealm) continue;
                if (d.localPos.distanceTo(localOrigin) <= POWERS_CONFIG.echo.meleeRadius) {
                  _tmpVec.subVectors(d.localPos, localOrigin).normalize();
                  const k = this.droneManager.damageDrone(
                    d,
                    Math.round(step.damage * 0.85),
                    _tmpVec,
                    step.knockback * 0.7,
                  );
                  if (k) {
                    kills++;
                    if (this.lockedDrone?.id === d.id) this.lockedDrone = null;
                  }
                  this.combat.spawnBurst(d.localPos, POWERS_CONFIG.echo.color, 14, 12, 0.34);
                }
              }
              if (kills > 0) {
                this.enemiesDefeated += kills;
                this.sound.playDroneExplode();
              }
            } else {
              _tmpVec.set(action.aimDirX, action.aimDirY, action.aimDirZ).normalize();
              _tmpVec2.copy(localOrigin).addScaledVector(_tmpVec, 1.2);
              _tmpVec2.y += 1.3;
              this.combat.spawnProjectile('player', _tmpVec2, _tmpVec, {
                chargeRatio: action.chargeRatio * POWERS_CONFIG.echo.blastDamageScale,
                homingTarget: this.findSoftAimTarget(),
              });
              this.sound.playEnergyBlast(action.chargeRatio * 0.6);
            }
          },
        );

        // Update enemy AI & projectiles (slowed smoothly during Time Slow!)
        this.droneManager.update(
          enemyDt,
          this.elapsedSec,
          this.player.renderPos,
          this.cameraRig.camera.position,
          this.chunkManager.originX,
          this.chunkManager.originZ,
          (shot) => {
            this.combat.spawnProjectile('enemy', shot.origin, shot.direction, {
              isWraith: shot.kind === 'wraith',
            });
            this.sound.playEnemyFire();
          },
          () => {
            this.sound.playEnemyTelegraph();
          },
        );

        // Update story missions, beacons, rescues & boss phases (skip while downed)
        if (this.respawnTimer <= 0) {
          this.missions.update(
            simDt,
            this.elapsedSec,
            worldX,
            this.player.renderPos.y,
            worldZ,
            this.activeRealm,
            this.chunkManager.originX,
            this.chunkManager.originZ,
            this.droneManager,
            this.missionCallbacks,
          );
        }

        this.combat.update(
          playerDt,
          enemyDt,
          this.elapsedSec,
          this.player.renderPos,
          this.cameraRig.camera.position,
          this.chunkManager.originX,
          this.chunkManager.originZ,
          this.droneManager,
          this.lockedDrone,
          (damage, knockDir, knockSpeed) => this.handlePlayerDamaged(damage, knockDir, knockSpeed),
          (drone, killed, charged) => {
            if (killed) {
              this.enemiesDefeated++;
              if (this.lockedDrone?.id === drone.id) this.lockedDrone = null;
              this.hitstopTimer = COMBAT_CONFIG.drone.hitstopOnKillMs / 1000;
              this.cameraRig.addShake(COMBAT_CONFIG.drone.defeatShake);
              this.sound.playDroneExplode();
            } else {
              this.hitstopTimer = (charged
                ? COMBAT_CONFIG.blast.hitstopChargedMs
                : COMBAT_CONFIG.blast.hitstopQuickMs) / 1000;
              this.cameraRig.addShake(
                charged ? COMBAT_CONFIG.blast.shakeCharged : COMBAT_CONFIG.blast.shakeQuick,
              );
              this.sound.playMeleeHit(charged ? 2 : 0);
            }
          },
        );

        this.updateSunPosition();
        this.sky.update(this.cameraRig.camera.position, this.elapsedSec);
        this.ocean.update(this.player.renderPos.x, this.player.renderPos.z, worldX, worldZ, this.elapsedSec);
        this.updateWindParticles(playerDt);
        this.sound.updateWind(
          this.telemetry.speedMs,
          this.telemetry.altitude,
          this.telemetry.isBoosting || this.telemetry.isDiving,
          true,
        );
      }

      // Camera updates with real frameDt so hit-stop & camera shake always feel ultra crisp
      this.cameraRig.updateFollow(
        frameDt,
        this.player.renderPos,
        this.player.mode,
        this.telemetry.speedMs,
        this.telemetry.isFlying,
        this.telemetry.isDiving,
        this.chunkManager.originX,
        this.chunkManager.originZ,
      );

      this.hudEmitAccum += frameDt;
      if (this.hudEmitAccum >= 0.08) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
    } else {
      this.sound.updateWind(0, 0, false, false);
    }

    if (this.composer && this.bloomEnabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.cameraRig.camera);
    }

    this.scheduleNextFrame();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.timeoutId);
    this.unbindEvents();
    this.chunkManager.dispose();
    this.city.dispose();
    this.droneManager.dispose();
    this.combat.dispose();
    this.rewind.dispose();
    this.phaseRifts.dispose();
    this.signaturePowers.dispose();
    this.missions.dispose();
    this.sky.dispose();
    this.ocean.dispose();
    for (const rig of this.heroRigs) rig.dispose();
    this.windPoints.geometry.dispose();
    this.windMaterial.dispose();
    this.textures.dispose();
    this.sound.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
