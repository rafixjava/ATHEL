import * as THREE from 'three';
import type { DroneRig } from './droneModel';

export interface BossRig extends DroneRig {
  shieldMesh: THREE.Mesh;
  shieldMat: THREE.MeshBasicMaterial;
}

/**
 * Builds Kaelen-Zero, the Chronos Sovereign — an imposing winged obsidian-and-gold
 * temporal colossus implementing the exact DroneRig interface so lock-on, melee,
 * blasts, Gravity, Echo, and Probability powers all target him seamlessly.
 */
export function buildBossModel(): BossRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  root.name = 'ChronosSovereign';
  const body = new THREE.Group();
  root.add(body);

  const armorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x161b26,
      roughness: 0.3,
      metalness: 0.84,
      emissive: 0x3b2408,
      emissiveIntensity: 0.25,
    }),
  );
  const goldMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf5b342,
      roughness: 0.24,
      metalness: 0.9,
    }),
  );
  const eyeMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xfbbf24,
      emissiveIntensity: 1.6,
      roughness: 0.2,
    }),
  );
  const ringMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.88,
    }),
  );
  const shieldMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.32,
      wireframe: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  // Armored core, pauldrons, helm, golden wings, spinning temporal halo
  const torsoGeo = track(new THREE.OctahedronGeometry(2.05, 1));
  torsoGeo.scale(1.15, 1.35, 0.88);
  const torso = new THREE.Mesh(torsoGeo, armorMat);
  torso.castShadow = true;

  const pauldronGeo = track(new THREE.BoxGeometry(1.9, 1.3, 2.1));
  const leftPauldron = new THREE.Mesh(pauldronGeo, goldMat);
  leftPauldron.position.set(-2.4, 1.25, 0);
  leftPauldron.rotation.z = 0.28;
  const rightPauldron = new THREE.Mesh(pauldronGeo, goldMat);
  rightPauldron.position.set(2.4, 1.25, 0);
  rightPauldron.rotation.z = -0.28;

  const helmGeo = track(new THREE.ConeGeometry(0.95, 2.0, 6));
  const helm = new THREE.Mesh(helmGeo, armorMat);
  helm.position.set(0, 3.05, 0.1);

  const gyroGeo = track(new THREE.TorusGeometry(4.3, 0.18, 10, 36));
  const gyroRing = new THREE.Mesh(gyroGeo, ringMat);
  gyroRing.position.set(0, 0.8, -0.7);

  const wingGeo = track(new THREE.BoxGeometry(4.6, 0.45, 1.5));
  const wingLeft = new THREE.Mesh(wingGeo, goldMat);
  wingLeft.position.set(-4.2, 1.4, -0.9);
  wingLeft.rotation.set(0.1, -0.28, 0.35);
  const wingRight = new THREE.Mesh(wingGeo, goldMat);
  wingRight.position.set(4.2, 1.4, -0.9);
  wingRight.rotation.set(0.1, 0.28, -0.35);

  const eyeGeo = track(new THREE.SphereGeometry(0.65, 10, 8));
  const eyeCore = new THREE.Mesh(eyeGeo, eyeMaterial);
  eyeCore.position.set(0, 0.3, 1.72);

  const thrGeo = track(new THREE.ConeGeometry(0.55, 1.8, 6));
  thrGeo.rotateX(Math.PI);
  const thrMat = track(
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.78 }),
  );
  const thrL = new THREE.Mesh(thrGeo, thrMat);
  thrL.position.set(-1.1, -2.5, 0);
  const thrR = new THREE.Mesh(thrGeo, thrMat);
  thrR.position.set(1.1, -2.5, 0);

  const shieldGeo = track(new THREE.IcosahedronGeometry(5.1, 1));
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  shieldMesh.visible = false;

  // Telegraph ring + aim beam
  const warnGeo = track(new THREE.RingGeometry(1.7, 2.25, 24));
  const warningRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffaa00,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const warningRing = new THREE.Mesh(warnGeo, warningRingMat);
  warningRing.position.set(0, 0.3, 2.5);
  warningRing.visible = false;

  const beamGeo = track(new THREE.CylinderGeometry(0.08, 0.08, 1, 6));
  beamGeo.rotateX(Math.PI / 2);
  beamGeo.translate(0, 0, 0.5);
  const aimBeamMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const aimBeam = new THREE.Mesh(beamGeo, aimBeamMat);
  aimBeam.position.set(0, 0.3, 2.2);
  aimBeam.visible = false;

  // World-space floating HP bar (wider for boss presence)
  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 5.2, 0);
  const bgGeo = track(new THREE.PlaneGeometry(5.6, 0.48));
  const bgMat = track(new THREE.MeshBasicMaterial({ color: 0x050912, transparent: true, opacity: 0.78 }));
  const bgMesh = new THREE.Mesh(bgGeo, bgMat);
  const fillGeo = track(new THREE.PlaneGeometry(5.4, 0.32));
  fillGeo.translate(2.7, 0, 0);
  const hpFillMat = track(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  const hpFill = new THREE.Mesh(fillGeo, hpFillMat);
  hpFill.position.set(-2.7, 0, 0.02);
  hpBarGroup.add(bgMesh, hpFill);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.3, 2.45);

  body.add(
    torso,
    leftPauldron,
    rightPauldron,
    helm,
    gyroRing,
    wingLeft,
    wingRight,
    eyeCore,
    thrL,
    thrR,
    shieldMesh,
    warningRing,
    muzzlePoint,
  );
  root.add(aimBeam, hpBarGroup);

  return {
    root,
    body,
    gyroRing,
    eyeCore,
    eyeMaterial,
    armorMat,
    warningRing,
    warningRingMat,
    aimBeam,
    aimBeamMat,
    hpBarGroup,
    hpFill,
    hpFillMat,
    thrusters: [thrL, thrR],
    muzzlePoint,
    shieldMesh,
    shieldMat,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
