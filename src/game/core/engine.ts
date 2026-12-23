import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { COMBAT_CONFIG } from '../../data/combatConfig';
import { ACTIVE_STAGE_HERO } from '../../data/heroes';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { DroneManager, type DroneEntity } from '../ai/droneManager';
import { CombatSystem } from '../combat/combatSystem';
import { buildHeroModel } from '../player/heroModel';
import {
  type InputState,
  PlayerController,
  type PlayerTelemetry,
} from '../player/playerController';
import { ChunkManager } from '../world/chunkManager';
import { OceanSurface } from '../world/ocean';
import { SkyDome } from '../world/sky';
import { getRegionName } from '../world/terrainMath';
import { createProceduralTextures, type ProceduralTextures } from '../world/textures';
import { SoundEngine } from './audio';
import { CameraRig } from './cameraRig';

export type GamePhase = 'title' | 'playing' | 'paused';

export interface HudSnapshot {
  heroName: string;
  regionName: string;
  mode: PlayerTelemetry['mode'];
  speedKmh: number;
  altitudeM: number;
  worldXKm: number;
  worldZKm: number;
  headingDeg: number;
  isFlying: boolean;
  isBoosting: boolean;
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
  isRespawning: boolean;
  respawnSec: number;
  lockedTarget: {
    name: string;
    hp: number;
    maxHp: number;
    state: DroneEntity['state'];
    distanceM: number;
  } | null;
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
  private readonly textures: ProceduralTextures;
  private readonly chunkManager: ChunkManager;
  private readonly sky: SkyDome;
  private readonly ocean: OceanSurface;
  private readonly player: PlayerController;
  private readonly droneManager: DroneManager;
  private readonly combat: CombatSystem;
  private readonly sound: SoundEngine;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly sunDirection = new THREE.Vector3(0.58, 0.44, -0.68).normalize();
  private readonly shadowSpan = 160;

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
  private pendingBlast = false;
  private pendingDodge = false;
  private pendingLockToggle = false;
  private pendingSpawnDrones = false;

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

    this.ocean = new OceanSurface(this.textures);
    this.scene.add(this.ocean.mesh);

    const heroRig = buildHeroModel(ACTIVE_STAGE_HERO, this.textures);
    this.player = new PlayerController(
      heroRig,
      ACTIVE_STAGE_HERO,
      WORLD_CONFIG.spawnX,
      WORLD_CONFIG.spawnZ,
    );
    this.scene.add(this.player.rig.root);

    this.droneManager = new DroneManager();
    this.droneManager.spawnInitialGroups(0, 0);
    this.scene.add(this.droneManager.root);

    this.combat = new CombatSystem(this.textures.windParticle);
    this.scene.add(this.combat.root);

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
      size: 1.4,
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
      const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.24, 0.55, 0.9);
      this.composer.addPass(bloom);
      this.composer.addPass(new OutputPass());
    } else {
      this.composer = null;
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
      this.clearHeldKeys();
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    }
    this.emitHud();
  }

  public respawnNow(): void {
    this.resetToSpawn(true);
  }

  public resetToSpawn(fromRespawn = false): void {
    this.chunkManager.originX = 0;
    this.chunkManager.originZ = 0;
    this.physicsAccum = 0;
    this.hitstopTimer = 0;
    this.respawnTimer = 0;
    this.health = COMBAT_CONFIG.player.maxHealth;
    this.energy = COMBAT_CONFIG.player.maxEnergy;
    this.hurtFlashTimer = 0;
    this.invulnTimer = 0.8;
    this.activeAction = 'none';
    this.meleeQueued = false;
    this.comboStep = 0;
    this.lockedDrone = null;

    this.player.resetToSpawn(0, 0);
    this.combat.clearProjectiles();
    this.droneManager.spawnInitialGroups(0, 0);
    this.chunkManager.preloadAround(WORLD_CONFIG.spawnX, WORLD_CONFIG.spawnZ);
    this.cameraRig.yaw = this.player.currYaw;
    this.cameraRig.pitch = 0.22;
    this.cameraRig.snapToPlayer(this.player.renderPos);
    if (fromRespawn) {
      this.sound.playRespawn();
      this.combat.spawnBurst(this.player.renderPos, 0x4fd2ff, 22, 12, 0.55);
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
    this.pendingBlast = false;
    this.pendingDodge = false;
    this.pendingLockToggle = false;
    this.pendingSpawnDrones = false;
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
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (!this.heldKeys.has(code)) {
      if (code === 'Space') this.pendingJump = true;
      if (code === 'KeyF') this.pendingFlightToggle = true;
      if (code === 'KeyX') {
        this.walkMode = !this.walkMode;
        this.emitHud();
      }
      if (code === 'KeyJ') this.pendingMelee = true;
      if (code === 'KeyK') this.pendingBlast = true;
      if (code === 'KeyR' || code === 'AltLeft') this.pendingDodge = true;
      if (code === 'Tab') this.pendingLockToggle = true;
      if (code === 'KeyG') this.pendingSpawnDrones = true;
    }
    this.heldKeys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    if (this.pointerLocked) {
      if (e.button === 0) this.pendingMelee = true;
      else if (e.button === 2) this.pendingBlast = true;
    } else {
      this.isDragging = e.button === 0;
      this.pointerDownButton = e.button;
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (e.button === 2) {
        this.pendingBlast = true;
      } else {
        this.requestPointerLockSafe();
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.phase === 'playing' && !this.pointerLocked && this.pointerDownButton === 0) {
      const moved = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
      if (moved < 8) {
        this.pendingMelee = true;
      }
    }
    this.isDragging = false;
    this.pointerDownButton = -1;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.phase !== 'playing') return;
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
    if (this.phase !== 'playing') return;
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
      if (!d.alive) continue;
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

  private getAimDirection(out: THREE.Vector3): THREE.Vector3 {
    if (this.lockedDrone && this.lockedDrone.alive) {
      out
        .set(
          this.lockedDrone.localPos.x - this.player.renderPos.x,
          this.lockedDrone.localPos.y - (this.player.renderPos.y + 1.35),
          this.lockedDrone.localPos.z - this.player.renderPos.z,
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
    const step = COMBAT_CONFIG.melee.steps[stepIdx];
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
    const lunge = this.player.isFlying
      ? COMBAT_CONFIG.melee.flightLungeSpeed
      : COMBAT_CONFIG.melee.groundLungeSpeed;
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
  }

  private executeMeleeHitCheck(): void {
    const step = COMBAT_CONFIG.melee.steps[this.comboStep];
    const radius = this.player.isFlying
      ? COMBAT_CONFIG.melee.hitRadiusFlight
      : COMBAT_CONFIG.melee.hitRadiusGround;

    _playerFwd.set(-Math.sin(this.player.currYaw), 0, -Math.cos(this.player.currYaw));
    let anyHit = false;
    let anyKill = false;

    for (let i = 0; i < this.droneManager.drones.length; i++) {
      const d = this.droneManager.drones[i];
      if (!d.alive) continue;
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

  private tryFireBlast(): void {
    const cfg = COMBAT_CONFIG.blast;
    if (this.blastCooldown > 0 || this.activeAction === 'dodge') return;
    if (!this.spendEnergy(cfg.energyCost)) return;

    this.blastCooldown = cfg.cooldownSec;
    this.activeAction = 'blast';
    this.actionDuration = cfg.animDuration;
    this.actionTimer = cfg.animDuration;

    const dir = this.getAimDirection(_tmpVec);
    this.player.currYaw = Math.atan2(-dir.x, -dir.z);
    const muzzle = _tmpVec2
      .copy(this.player.renderPos)
      .addScaledVector(dir, 1.35);
    muzzle.y += 1.32;

    this.combat.spawnProjectile('player', muzzle, dir);
    this.combat.spawnBurst(muzzle, cfg.color, 7, 8, 0.2);
    this.cameraRig.addShake(0.08);
    this.sound.playEnergyBlast();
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

    if (this.energyRegenDelayTimer > 0) {
      this.energyRegenDelayTimer = Math.max(0, this.energyRegenDelayTimer - dt);
    } else {
      this.energy = Math.min(pCfg.maxEnergy, this.energy + pCfg.energyRegenPerSec * dt);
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

    // Break soft lock-on if target died or wandered far out of range
    if (this.lockedDrone) {
      if (
        !this.lockedDrone.alive ||
        this.lockedDrone.localPos.distanceTo(this.player.renderPos) > COMBAT_CONFIG.lockOn.breakRange
      ) {
        this.lockedDrone = null;
      }
    }

    if (this.pendingDodge) {
      this.pendingDodge = false;
      this.tryDodge();
    }

    if (this.pendingBlast) {
      this.pendingBlast = false;
      this.tryFireBlast();
    }

    if (this.pendingMelee) {
      this.pendingMelee = false;
      if (this.activeAction === 'none') {
        const nextStep = this.comboResetTimer > 0 ? (this.comboStep + 1) % 3 : 0;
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
        const step = COMBAT_CONFIG.melee.steps[this.comboStep];
        const elapsedAction = this.actionDuration - this.actionTimer;
        if (elapsedAction >= step.hitTime) {
          this.meleeHitExecuted = true;
          this.executeMeleeHitCheck();
        }
      }

      if (this.actionTimer <= 0) {
        if (this.activeAction === 'melee' && this.meleeQueued) {
          this.startMeleeStep((this.comboStep + 1) % 3);
        } else {
          this.activeAction = 'none';
          this.meleeQueued = false;
        }
      }
    }
  }

  private updateInputSnapshot(): void {
    const h = this.heldKeys;
    this.inputState.forward = h.has('KeyW') || h.has('ArrowUp');
    this.inputState.backward = h.has('KeyS') || h.has('ArrowDown');
    this.inputState.left = h.has('KeyA') || h.has('ArrowLeft');
    this.inputState.right = h.has('KeyD') || h.has('ArrowRight');
    this.inputState.jump = h.has('Space') || h.has('KeyE');
    this.inputState.descend = h.has('KeyC') || h.has('KeyQ') || h.has('ControlLeft') || h.has('ControlRight');
    this.inputState.sprint = h.has('ShiftLeft') || h.has('ShiftRight');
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
    const texelWorld = (this.shadowSpan * 2) / 2048;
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
    const show = this.player.isFlying && speed > 18;
    const targetOpacity = show
      ? THREE.MathUtils.clamp((speed - 18) / 140, 0.12, 0.65)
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
    this.callbacks.onHudUpdate({
      heroName: ACTIVE_STAGE_HERO.codename,
      regionName: getRegionName(wx, wz, this.telemetry.groundY),
      mode: this.telemetry.mode,
      speedKmh: Math.round(this.telemetry.speedMs * 3.6),
      altitudeM: Math.round(this.telemetry.altitude),
      worldXKm: Number((wx / 1000).toFixed(1)),
      worldZKm: Number((wz / 1000).toFixed(1)),
      headingDeg: Math.round(this.telemetry.headingDeg),
      isFlying: this.telemetry.isFlying,
      isBoosting: this.telemetry.isBoosting,
      walkMode: this.walkMode,
      pointerLocked: this.pointerLocked,
      muted: this.sound.isMuted(),
      health: Math.round(this.health),
      maxHealth: COMBAT_CONFIG.player.maxHealth,
      energy: Math.round(this.energy),
      maxEnergy: COMBAT_CONFIG.player.maxEnergy,
      comboStep: this.activeAction === 'melee' ? this.comboStep + 1 : 0,
      enemiesAlive: this.droneManager.drones.length,
      enemiesDefeated: this.enemiesDefeated,
      hurtFlash: Math.min(1, this.hurtFlashTimer / COMBAT_CONFIG.player.hurtFlashDuration),
      isRespawning: this.respawnTimer > 0,
      respawnSec: Number(Math.max(0, this.respawnTimer).toFixed(1)),
      lockedTarget:
        this.lockedDrone && this.lockedDrone.alive
          ? {
              name: COMBAT_CONFIG.drone.name,
              hp: Math.round(this.lockedDrone.hp),
              maxHp: this.lockedDrone.maxHp,
              state: this.lockedDrone.state,
              distanceM: Math.round(this.lockedDrone.localPos.distanceTo(this.player.renderPos)),
            }
          : null,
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

    // Hit-stop briefly freezes simulation while keeping camera shake/rendering crisp
    let simDt = frameDt;
    if (this.hitstopTimer > 0 && this.phase === 'playing') {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - frameDt);
      simDt = 0;
    }

    if (this.phase !== 'paused') {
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

        const fixedDt = MOVEMENT_CONFIG.physics.fixedDt;
        this.physicsAccum += simDt;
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
          this.sound.playLand(this.player.lastLandIntensity);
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
          simDt,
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
        this.player.applyCombatPose(this.activeAction, this.comboStep, actionProgress, simDt);

        const worldX = this.chunkManager.originX + this.player.renderPos.x;
        const worldZ = this.chunkManager.originZ + this.player.renderPos.z;
        this.chunkManager.update(worldX, worldZ);

        // Update drone AI & combat VFX/projectiles
        this.droneManager.update(
          simDt,
          this.elapsedSec,
          this.player.renderPos,
          this.cameraRig.camera.position,
          this.chunkManager.originX,
          this.chunkManager.originZ,
          (shot) => {
            this.combat.spawnProjectile('enemy', shot.origin, shot.direction);
            this.sound.playEnemyFire();
          },
          () => {
            this.sound.playEnemyTelegraph();
          },
        );

        this.combat.update(
          simDt,
          this.elapsedSec,
          this.player.renderPos,
          this.cameraRig.camera.position,
          this.chunkManager.originX,
          this.chunkManager.originZ,
          this.droneManager,
          this.lockedDrone,
          (damage, knockDir, knockSpeed) => this.handlePlayerDamaged(damage, knockDir, knockSpeed),
          (drone, killed) => {
            if (killed) {
              this.enemiesDefeated++;
              if (this.lockedDrone?.id === drone.id) this.lockedDrone = null;
              this.hitstopTimer = COMBAT_CONFIG.drone.hitstopOnKillMs / 1000;
              this.cameraRig.addShake(COMBAT_CONFIG.drone.defeatShake);
              this.sound.playDroneExplode();
            } else {
              this.hitstopTimer = COMBAT_CONFIG.blast.hitstopMs / 1000;
              this.cameraRig.addShake(COMBAT_CONFIG.blast.shake);
              this.sound.playMeleeHit(0);
            }
          },
        );

        this.updateSunPosition();
        this.sky.update(this.cameraRig.camera.position, this.elapsedSec);
        this.ocean.update(this.player.renderPos.x, this.player.renderPos.z, worldX, worldZ, this.elapsedSec);
        this.updateWindParticles(simDt);
        this.sound.updateWind(this.telemetry.speedMs, this.telemetry.altitude, this.telemetry.isBoosting, true);
      }

      // Camera updates with real frameDt so hit-stop & camera shake always feel ultra crisp
      this.cameraRig.updateFollow(
        frameDt,
        this.player.renderPos,
        this.player.mode,
        this.telemetry.speedMs,
        this.telemetry.isFlying,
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

    if (this.composer) {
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
    this.droneManager.dispose();
    this.combat.dispose();
    this.sky.dispose();
    this.ocean.dispose();
    this.player.rig.dispose();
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
