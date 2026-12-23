import * as THREE from 'three';
import type { DroneRig } from './droneModel';

/**
 * Original procedural "Echo Wraith" parallel-realm enemy.
 * Angular crystalline silhouette with orbiting obsidian shards and glowing violet-cyan core,
 * sharing the exact DroneRig contract so DroneManager drives both realms cleanly.
 */
export function buildPhaseEnemyModel(): DroneRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const armorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1b1530,
      roughness: 0.24,
      metalness: 0.85,
      emissive: 0x3b1f66,
      emissiveIntensity: 0.35,
    }),
  );
  const shardMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x45306e,
      roughness: 0.18,
      metalness: 0.9,
    }),
  );
  const eyeMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0xc084fc,
      emissive: 0xc084fc,
      emissiveIntensity: 2.4,
      roughness: 0.1,
      metalness: 0.1,
    }),
  );
  const thrusterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.9,
      roughness: 0.2,
    }),
  );

  const root = new THREE.Group();
  root.name = 'EchoWraith';

  const body = new THREE.Group();
  root.add(body);

  // Tall crystalline diamond core
  const coreGeo = track(new THREE.OctahedronGeometry(0.76, 0));
  coreGeo.scale(0.86, 1.48, 0.86);
  const core = new THREE.Mesh(coreGeo, armorMat);
  core.castShadow = true;
  body.add(core);

  // Glowing inner spectral eye
  const eyeGeo = track(new THREE.OctahedronGeometry(0.28, 0));
  eyeGeo.scale(1.1, 0.9, 0.7);
  const eyeCore = new THREE.Mesh(eyeGeo, eyeMaterial);
  eyeCore.position.set(0, 0.08, -0.58);
  body.add(eyeCore);

  // Orbiting geometric ring of 3 crystalline shards (spun via gyroRing)
  const ringPivot = new THREE.Mesh(
    track(new THREE.TorusGeometry(1.12, 0.032, 6, 6)),
    shardMat,
  );
  ringPivot.rotation.x = Math.PI / 2;
  body.add(ringPivot);

  const shardGeo = track(new THREE.ConeGeometry(0.22, 0.88, 4));
  const thrusters: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const shard = new THREE.Mesh(shardGeo, i === 0 ? thrusterMat : shardMat);
    shard.position.set(Math.cos(a) * 1.15, Math.sin(a) * 1.15, 0);
    shard.rotation.z = a - Math.PI / 2;
    ringPivot.add(shard);
    if (i < 2) thrusters.push(shard);
  }

  // Lower spectral anchor tail
  const tailGeo = track(new THREE.ConeGeometry(0.32, 0.95, 5));
  tailGeo.rotateX(Math.PI);
  const tail = new THREE.Mesh(tailGeo, thrusterMat);
  tail.position.set(0, -1.18, 0);
  body.add(tail);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.0, -0.95);
  body.add(muzzlePoint);

  // Telegraph warning ring (magenta-white pulse before firing)
  const warnGeo = track(new THREE.RingGeometry(0.32, 0.52, 6));
  const warningRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const warningRing = new THREE.Mesh(warnGeo, warningRingMat);
  warningRing.position.set(0, 0, -1.0);
  warningRing.visible = false;
  body.add(warningRing);

  // Telegraph aim beam
  const beamGeo = track(new THREE.CylinderGeometry(0.025, 0.045, 1, 6));
  beamGeo.rotateX(Math.PI / 2);
  beamGeo.translate(0, 0, -0.5);
  const aimBeamMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  const aimBeam = new THREE.Mesh(beamGeo, aimBeamMat);
  aimBeam.position.set(0, 0, -0.95);
  aimBeam.visible = false;
  body.add(aimBeam);

  // Floating health bar
  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 1.65, 0);
  hpBarGroup.visible = false;
  root.add(hpBarGroup);

  const hpBgGeo = track(new THREE.PlaneGeometry(1.6, 0.16));
  const hpBgMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x100820,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    }),
  );
  hpBarGroup.add(new THREE.Mesh(hpBgGeo, hpBgMat));

  const hpFillGeo = track(new THREE.PlaneGeometry(1.52, 0.10));
  hpFillGeo.translate(0.76, 0, 0);
  const hpFillMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xd946ef,
      depthWrite: false,
    }),
  );
  const hpFill = new THREE.Mesh(hpFillGeo, hpFillMat);
  hpFill.position.set(-0.76, 0, 0.01);
  hpBarGroup.add(hpFill);

  return {
    root,
    body,
    gyroRing: ringPivot,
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
    thrusters,
    muzzlePoint,
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
