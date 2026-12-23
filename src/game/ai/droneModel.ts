import * as THREE from 'three';

export interface DroneRig {
  root: THREE.Group;
  body: THREE.Group;
  gyroRing: THREE.Mesh;
  eyeCore: THREE.Mesh;
  eyeMaterial: THREE.MeshStandardMaterial;
  armorMat: THREE.MeshStandardMaterial;
  warningRing: THREE.Mesh;
  warningRingMat: THREE.MeshBasicMaterial;
  aimBeam: THREE.Mesh;
  aimBeamMat: THREE.MeshBasicMaterial;
  hpBarGroup: THREE.Group;
  hpFill: THREE.Mesh;
  hpFillMat: THREE.MeshBasicMaterial;
  thrusters: THREE.Mesh[];
  muzzlePoint: THREE.Object3D;
  dispose: () => void;
}

/**
 * Original 10-part procedural "Aegis Striker" hovering drone enemy.
 * Features distinct silhouette, matte/metallic PBR contrast, gyro ring,
 * state-tinted sensor eye, expanding attack warning ring, aiming beam,
 * and a crisp world-space floating health bar.
 */
export function buildDroneModel(): DroneRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const armorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x262d38,
      roughness: 0.36,
      metalness: 0.78,
      emissive: 0x000000,
      emissiveIntensity: 0,
    }),
  );
  const darkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x11151d,
      roughness: 0.74,
      metalness: 0.25,
    }),
  );
  const trimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x9aa6b8,
      roughness: 0.22,
      metalness: 0.9,
    }),
  );
  const eyeMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0x3ad6b4,
      emissive: 0x3ad6b4,
      emissiveIntensity: 2.1,
      roughness: 0.15,
      metalness: 0.1,
    }),
  );
  const thrusterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x61baff,
      emissive: 0x39a2ff,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    }),
  );

  const root = new THREE.Group();
  root.name = 'AegisStriker';

  const body = new THREE.Group();
  root.add(body);

  // 1. Armored hexagonal core hull
  const hullGeo = track(new THREE.CylinderGeometry(0.72, 0.56, 0.58, 6));
  hullGeo.scale(1.0, 1.0, 1.24);
  const hull = new THREE.Mesh(hullGeo, armorMat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  body.add(hull);

  // 2. Top sensor canopy dome
  const domeGeo = track(new THREE.SphereGeometry(0.54, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55));
  const dome = new THREE.Mesh(domeGeo, darkMat);
  dome.position.set(0, 0.25, 0);
  dome.castShadow = true;
  body.add(dome);

  // 3. Forward beveled mandible collar + sensor eye aperture
  const visorFrameGeo = track(new THREE.BoxGeometry(0.66, 0.30, 0.32));
  const visorFrame = new THREE.Mesh(visorFrameGeo, trimMat);
  visorFrame.position.set(0, 0.02, -0.78);
  body.add(visorFrame);

  const eyeGeo = track(new THREE.SphereGeometry(0.18, 12, 10));
  eyeGeo.scale(1.15, 0.72, 0.7);
  const eyeCore = new THREE.Mesh(eyeGeo, eyeMaterial);
  eyeCore.position.set(0, 0.02, -0.92);
  body.add(eyeCore);

  // 4. Spinning gyro stabilizer ring
  const ringGeo = track(new THREE.TorusGeometry(0.95, 0.05, 8, 24));
  ringGeo.rotateX(Math.PI / 2);
  const gyroRing = new THREE.Mesh(ringGeo, trimMat);
  gyroRing.position.set(0, 0.05, 0);
  body.add(gyroRing);

  // 5-6. Twin articulated wing pods with thruster nozzles
  const wingGeo = track(new THREE.BoxGeometry(0.68, 0.16, 0.56));
  const thrusterGeo = track(new THREE.CylinderGeometry(0.13, 0.18, 0.24, 8));
  const thrusters: THREE.Mesh[] = [];
  for (const side of [-1, 1] as const) {
    const wing = new THREE.Mesh(wingGeo, armorMat);
    wing.position.set(side * 1.05, 0.08, 0.06);
    wing.rotation.z = side * -0.18;
    wing.castShadow = true;
    body.add(wing);

    const thruster = new THREE.Mesh(thrusterGeo, thrusterMat);
    thruster.position.set(side * 1.24, -0.12, 0.10);
    body.add(thruster);
    thrusters.push(thruster);
  }

  // 7. Rear stabilizer fin
  const finGeo = track(new THREE.BoxGeometry(0.10, 0.42, 0.52));
  const fin = new THREE.Mesh(finGeo, darkMat);
  fin.position.set(0, 0.36, 0.65);
  fin.rotation.x = 0.28;
  body.add(fin);

  // 8. Underslung plasma barrel & muzzle anchor
  const barrelGeo = track(new THREE.CylinderGeometry(0.08, 0.11, 0.62, 8));
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, trimMat);
  barrel.position.set(0, -0.28, -0.68);
  body.add(barrel);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, -0.28, -1.08);
  body.add(muzzlePoint);

  // 9. Telegraph warning ring (expands & glows bright amber-red right before firing)
  const warnGeo = track(new THREE.RingGeometry(0.28, 0.46, 24));
  const warningRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff6b2b,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const warningRing = new THREE.Mesh(warnGeo, warningRingMat);
  warningRing.position.set(0, -0.28, -1.12);
  warningRing.visible = false;
  body.add(warningRing);

  // 10. Faint telegraph aiming laser line (extends along -Z toward player during windup)
  const beamGeo = track(new THREE.CylinderGeometry(0.025, 0.045, 1, 6));
  beamGeo.rotateX(Math.PI / 2);
  beamGeo.translate(0, 0, -0.5);
  const aimBeamMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff5a2e,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  const aimBeam = new THREE.Mesh(beamGeo, aimBeamMat);
  aimBeam.position.set(0, -0.28, -1.08);
  aimBeam.visible = false;
  body.add(aimBeam);

  // World-space floating health bar (always billboarded to camera)
  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 1.38, 0);
  hpBarGroup.visible = false;
  root.add(hpBarGroup);

  const hpBgGeo = track(new THREE.PlaneGeometry(1.6, 0.16));
  const hpBgMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x090f18,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    }),
  );
  const hpBg = new THREE.Mesh(hpBgGeo, hpBgMat);
  hpBarGroup.add(hpBg);

  const hpFillGeo = track(new THREE.PlaneGeometry(1.52, 0.10));
  hpFillGeo.translate(0.76, 0, 0); // scale X from left edge
  const hpFillMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff5d47,
      depthWrite: false,
    }),
  );
  const hpFill = new THREE.Mesh(hpFillGeo, hpFillMat);
  hpFill.position.set(-0.76, 0, 0.01);
  hpBarGroup.add(hpFill);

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
    thrusters,
    muzzlePoint,
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
