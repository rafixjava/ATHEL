import * as THREE from 'three';
import type { HeroSpec } from '../../data/heroes';
import type { ProceduralTextures } from '../world/textures';

export interface ArmRig {
  shoulder: THREE.Group;
  elbow: THREE.Group;
  hand: THREE.Mesh;
}

export interface LegRig {
  hip: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
  thruster: THREE.Mesh;
}

export interface HeroRig {
  root: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftArm: ArmRig;
  rightArm: ArmRig;
  leftLeg: LegRig;
  rightLeg: LegRig;
  capeUpper: THREE.Group;
  capeMid: THREE.Group;
  capeLower: THREE.Group;
  chestGlow: THREE.Mesh;
  chargeOrb: THREE.Mesh;
  thrusterGlows: THREE.Mesh[];
  contactShadow: THREE.Mesh;
  /** Exact anatomical constants for sagittal 2-bone IK foot grounding. */
  metrics: {
    hipRestY: number;
    hipJointOffsetY: number;
    hipHalfWidth: number;
    thighLength: number;
    shinLength: number;
    ankleHeight: number;
  };
  dispose: () => void;
}

/**
 * Rebuilt articulated superhero skeleton with true anatomical hierarchy:
 * root -> hips -> spine -> chest -> neck -> head,
 * shoulders -> elbows -> hands,
 * hips -> knees -> ankles -> feet,
 * plus 3-segment dynamic cape and heel thruster vents.
 * Rest pose places both boot soles flush at y = 0.00.
 */
export function buildHeroModel(spec: HeroSpec, textures: ProceduralTextures): HeroRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const metrics = {
    hipRestY: 0.96,
    hipJointOffsetY: -0.04,
    hipHalfWidth: 0.135,
    thighLength: 0.42,
    shinLength: 0.42,
    ankleHeight: 0.08,
  };

  const suitMat = track(
    new THREE.MeshStandardMaterial({
      color: spec.colors.suitPrimary,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );
  const suitAccentMat = track(
    new THREE.MeshStandardMaterial({
      color: spec.colors.suitSecondary,
      roughness: 0.62,
      metalness: 0.22,
    }),
  );
  const armorMat = track(
    new THREE.MeshStandardMaterial({
      color: spec.colors.armorMetal,
      roughness: 0.22,
      metalness: 0.88,
    }),
  );
  const jointMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x101824,
      roughness: 0.55,
      metalness: 0.4,
    }),
  );
  const capeMat = track(
    new THREE.MeshStandardMaterial({
      color: spec.colors.cape,
      roughness: 0.84,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const glowMat = track(
    new THREE.MeshStandardMaterial({
      color: spec.colors.accentEmissive,
      emissive: spec.colors.accentEmissive,
      emissiveIntensity: 1.9,
      roughness: 0.2,
      metalness: 0.1,
    }),
  );

  const p = spec.proportions;
  const root = new THREE.Group();
  root.name = `Hero_${spec.id}`;
  root.scale.setScalar(p.overallScale);

  // Contact shadow remains anchored independently to ground height
  const shadowGeo = track(new THREE.PlaneGeometry(2.1, 2.1));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.52,
    }),
  );
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, 0.04, 0);
  root.add(contactShadow);

  // HIPS (pelvis root)
  const hips = new THREE.Group();
  hips.name = 'Hips';
  hips.position.set(0, metrics.hipRestY, 0);
  root.add(hips);

  const pelvisGeo = track(new THREE.CylinderGeometry(0.195 * p.torsoWidth, 0.17 * p.torsoWidth, 0.18, 10));
  pelvisGeo.scale(1.12, 1, 0.78);
  const pelvis = new THREE.Mesh(pelvisGeo, suitAccentMat);
  pelvis.position.set(0, 0.02, 0);
  pelvis.castShadow = true;
  pelvis.receiveShadow = true;
  hips.add(pelvis);

  const beltGeo = track(new THREE.BoxGeometry(0.44 * p.torsoWidth, 0.065, 0.30 * Math.max(1, p.torsoWidth * 0.92)));
  const belt = new THREE.Mesh(beltGeo, armorMat);
  belt.position.set(0, 0.09, 0);
  belt.castShadow = true;
  hips.add(belt);

  const beltBuckleGeo = track(new THREE.BoxGeometry(0.10, 0.075, 0.05));
  const beltBuckle = new THREE.Mesh(beltBuckleGeo, glowMat);
  beltBuckle.position.set(0, 0.09, -0.155 * Math.max(1, p.torsoWidth * 0.92));
  hips.add(beltBuckle);

  // SPINE (lumbar / abdomen)
  const spine = new THREE.Group();
  spine.name = 'Spine';
  spine.position.set(0, 0.11, 0);
  hips.add(spine);

  const abdomenGeo = track(new THREE.CylinderGeometry(0.20 * p.torsoWidth, 0.175 * p.torsoWidth, 0.25, 10));
  abdomenGeo.scale(1.1, 1, 0.78);
  const abdomen = new THREE.Mesh(abdomenGeo, suitMat);
  abdomen.position.set(0, 0.125, 0);
  abdomen.castShadow = true;
  abdomen.receiveShadow = true;
  spine.add(abdomen);

  // CHEST (ribcage + sculpted armor plate + emblem + collar)
  const chest = new THREE.Group();
  chest.name = 'Chest';
  chest.position.set(0, 0.24, 0);
  spine.add(chest);

  const torsoGeo = track(new THREE.CylinderGeometry(0.265 * p.torsoWidth, 0.205 * p.torsoWidth, 0.36, 10));
  torsoGeo.scale(1.18, 1, 0.78);
  const torso = new THREE.Mesh(torsoGeo, suitMat);
  torso.position.set(0, 0.18, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  chest.add(torso);

  const chestShape = new THREE.Shape();
  chestShape.moveTo(-0.26, 0.16);
  chestShape.lineTo(0.26, 0.16);
  chestShape.lineTo(0.17, -0.12);
  chestShape.lineTo(0, -0.19);
  chestShape.lineTo(-0.17, -0.12);
  chestShape.closePath();
  const chestPlateGeo = track(
    new THREE.ExtrudeGeometry(chestShape, {
      depth: 0.065,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.016,
      bevelSegments: 2,
    }),
  );
  const chestPlate = new THREE.Mesh(chestPlateGeo, armorMat);
  chestPlate.position.set(0, 0.20, -0.19);
  chestPlate.castShadow = true;
  chest.add(chestPlate);

  const emblemGeo = track(new THREE.OctahedronGeometry(0.068, 0));
  emblemGeo.scale(0.95, 1.25, 0.55);
  const chestGlow = new THREE.Mesh(emblemGeo, glowMat);
  chestGlow.position.set(0, 0.23, -0.215);
  chest.add(chestGlow);

  // Back pack mount for cape & dorsal stability fin
  const backMountGeo = track(new THREE.BoxGeometry(0.32, 0.18, 0.09));
  const backMount = new THREE.Mesh(backMountGeo, armorMat);
  backMount.position.set(0, 0.26, 0.17);
  backMount.castShadow = true;
  chest.add(backMount);

  // NECK & HEAD
  const neck = new THREE.Group();
  neck.name = 'Neck';
  neck.position.set(0, 0.36, 0);
  chest.add(neck);

  const neckGeo = track(new THREE.CylinderGeometry(0.068, 0.082, 0.10, 8));
  const neckMesh = new THREE.Mesh(neckGeo, jointMat);
  neckMesh.position.set(0, 0.04, 0);
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, 0.10, 0);
  neck.add(head);

  const craniumGeo = track(new THREE.SphereGeometry(0.145, 16, 12));
  craniumGeo.scale(0.9, 1.06, 0.98);
  const cranium = new THREE.Mesh(craniumGeo, suitMat);
  cranium.position.set(0, 0.10, 0);
  cranium.castShadow = true;
  head.add(cranium);

  const jawGeo = track(new THREE.BoxGeometry(0.16, 0.09, 0.14));
  const jaw = new THREE.Mesh(jawGeo, suitAccentMat);
  jaw.position.set(0, 0.03, -0.05);
  jaw.castShadow = true;
  head.add(jaw);

  if (p.helmetStyle === 'juggernaut') {
    const browGeo = track(new THREE.BoxGeometry(0.32, 0.12, 0.28));
    const brow = new THREE.Mesh(browGeo, armorMat);
    brow.position.set(0, 0.18, -0.02);
    brow.castShadow = true;
    head.add(brow);
  } else if (p.helmetStyle === 'assassin') {
    const cowlGeo = track(new THREE.ConeGeometry(0.11, 0.28, 4));
    cowlGeo.rotateX(Math.PI * 0.42);
    const cowl = new THREE.Mesh(cowlGeo, suitAccentMat);
    cowl.position.set(0, 0.19, 0.08);
    head.add(cowl);
  } else {
    const crestGeo = track(new THREE.BoxGeometry(0.048, 0.11, 0.24));
    const crest = new THREE.Mesh(crestGeo, armorMat);
    crest.position.set(0, 0.22, 0.01);
    crest.rotation.x = -0.18;
    crest.castShadow = true;
    head.add(crest);
  }

  const visorGeo = track(new THREE.BoxGeometry(p.helmetStyle === 'juggernaut' ? 0.25 : 0.20, 0.048, 0.08));
  const visor = new THREE.Mesh(visorGeo, glowMat);
  visor.position.set(0, 0.12, -0.11);
  head.add(visor);

  // ARMS (shoulder -> upperArm -> elbow -> forearm -> hand)
  const pauldronGeo = track(new THREE.SphereGeometry(0.12 * p.limbThickness * (p.helmetStyle === 'juggernaut' ? 1.25 : 1), 12, 10));
  pauldronGeo.scale(1.18, 0.72, 1.05);
  const upperArmGeo = track(new THREE.CapsuleGeometry(0.062 * p.limbThickness, 0.20, 4, 8));
  const elbowJointGeo = track(new THREE.SphereGeometry(0.058 * p.limbThickness, 10, 8));
  const forearmGeo = track(new THREE.CylinderGeometry(0.056 * p.limbThickness, 0.046 * p.limbThickness, 0.27, 8));
  const handGeo = track(new THREE.BoxGeometry(0.078 * p.limbThickness, 0.095 * p.limbThickness, 0.095 * p.limbThickness));

  const buildArm = (side: -1 | 1): ArmRig => {
    const shoulder = new THREE.Group();
    shoulder.name = side < 0 ? 'LeftShoulder' : 'RightShoulder';
    shoulder.position.set(side * 0.34 * p.shoulderWidth, 0.30, 0);
    chest.add(shoulder);

    const pauldron = new THREE.Mesh(pauldronGeo, armorMat);
    pauldron.position.set(side * 0.02, 0.02, 0);
    pauldron.rotation.z = side * -0.25;
    pauldron.castShadow = true;
    shoulder.add(pauldron);

    const upperArm = new THREE.Mesh(upperArmGeo, suitMat);
    upperArm.position.set(0, -0.16, 0);
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.name = side < 0 ? 'LeftElbow' : 'RightElbow';
    elbow.position.set(0, -0.30, 0);
    shoulder.add(elbow);

    const elbowBall = new THREE.Mesh(elbowJointGeo, jointMat);
    elbow.add(elbowBall);

    const forearm = new THREE.Mesh(forearmGeo, armorMat);
    forearm.position.set(0, -0.145, 0);
    forearm.castShadow = true;
    elbow.add(forearm);

    const hand = new THREE.Mesh(handGeo, suitAccentMat);
    hand.position.set(0, -0.30, -0.005);
    hand.castShadow = true;
    elbow.add(hand);

    return { shoulder, elbow, hand };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Right-hand palm charge orb for hold-to-charge Energy Blast
  const chargeOrbGeo = track(new THREE.SphereGeometry(0.24, 14, 12));
  const chargeOrbMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xaef4ff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const chargeOrb = new THREE.Mesh(chargeOrbGeo, chargeOrbMat);
  chargeOrb.position.set(0, -0.06, -0.04);
  chargeOrb.scale.setScalar(0.01);
  chargeOrb.visible = false;
  rightArm.hand.add(chargeOrb);

  // LEGS (hip -> thigh -> knee -> shin -> ankle -> foot + thruster)
  const thighGeo = track(new THREE.CapsuleGeometry(0.088, 0.28, 4, 8));
  const kneeCapGeo = track(new THREE.SphereGeometry(0.072, 10, 8));
  const shinGeo = track(new THREE.CylinderGeometry(0.078, 0.06, 0.36, 8));
  const footMainGeo = track(new THREE.BoxGeometry(0.125, 0.072, 0.26));
  const footToeGeo = track(new THREE.BoxGeometry(0.118, 0.048, 0.09));
  const thrusterGeo = track(new THREE.CylinderGeometry(0.036, 0.056, 0.07, 8));
  const thrusterGlows: THREE.Mesh[] = [];

  const buildLeg = (side: -1 | 1): LegRig => {
    const hip = new THREE.Group();
    hip.name = side < 0 ? 'LeftHip' : 'RightHip';
    hip.position.set(side * metrics.hipHalfWidth, metrics.hipJointOffsetY, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(thighGeo, suitMat);
    thigh.position.set(0, -metrics.thighLength * 0.5, 0);
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.name = side < 0 ? 'LeftKnee' : 'RightKnee';
    knee.position.set(0, -metrics.thighLength, 0);
    hip.add(knee);

    const kneeCap = new THREE.Mesh(kneeCapGeo, armorMat);
    kneeCap.position.set(0, 0, -0.025);
    kneeCap.castShadow = true;
    knee.add(kneeCap);

    const shin = new THREE.Mesh(shinGeo, armorMat);
    shin.position.set(0, -metrics.shinLength * 0.5, 0);
    shin.castShadow = true;
    knee.add(shin);

    const ankle = new THREE.Group();
    ankle.name = side < 0 ? 'LeftAnkle' : 'RightAnkle';
    ankle.position.set(0, -metrics.shinLength, 0);
    knee.add(ankle);

    // Boot sole rests strictly at y = -metrics.ankleHeight (-0.08) -> ground y = 0.00
    const footMain = new THREE.Mesh(footMainGeo, suitAccentMat);
    footMain.position.set(0, -0.044, -0.045);
    footMain.castShadow = true;
    ankle.add(footMain);

    const footToe = new THREE.Mesh(footToeGeo, armorMat);
    footToe.position.set(0, -0.056, -0.17);
    footToe.castShadow = true;
    ankle.add(footToe);

    const thruster = new THREE.Mesh(thrusterGeo, glowMat);
    thruster.position.set(0, -0.072, 0.04);
    ankle.add(thruster);
    thrusterGlows.push(thruster);

    return { hip, knee, ankle, thruster };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // 3-SEGMENT ARTICULATED BACK RIG (broad cape / twin reactor thrusters / split assassin scarf)
  const capeUpper = new THREE.Group();
  capeUpper.position.set(0, 0.31, 0.195);
  chest.add(capeUpper);

  const capeMid = new THREE.Group();
  capeMid.position.set(0, -0.44, 0);
  capeUpper.add(capeMid);

  const capeLower = new THREE.Group();
  capeLower.position.set(0, -0.46, 0);
  capeMid.add(capeLower);

  if (p.backStyle === 'cape') {
    const upperShape = new THREE.Shape();
    upperShape.moveTo(-0.24, 0);
    upperShape.lineTo(0.24, 0);
    upperShape.lineTo(0.32, -0.44);
    upperShape.lineTo(-0.32, -0.44);
    upperShape.closePath();
    const upperCapeMesh = new THREE.Mesh(track(new THREE.ShapeGeometry(upperShape)), capeMat);
    upperCapeMesh.castShadow = true;
    capeUpper.add(upperCapeMesh);

    const midShape = new THREE.Shape();
    midShape.moveTo(-0.32, 0);
    midShape.lineTo(0.32, 0);
    midShape.lineTo(0.41, -0.46);
    midShape.lineTo(-0.41, -0.46);
    midShape.closePath();
    const midCapeMesh = new THREE.Mesh(track(new THREE.ShapeGeometry(midShape)), capeMat);
    midCapeMesh.castShadow = true;
    capeMid.add(midCapeMesh);

    const lowerShape = new THREE.Shape();
    lowerShape.moveTo(-0.41, 0);
    lowerShape.lineTo(0.41, 0);
    lowerShape.lineTo(0.47, -0.44);
    lowerShape.lineTo(0, -0.56);
    lowerShape.lineTo(-0.47, -0.44);
    lowerShape.closePath();
    const lowerCapeMesh = new THREE.Mesh(track(new THREE.ShapeGeometry(lowerShape)), capeMat);
    lowerCapeMesh.castShadow = true;
    capeLower.add(lowerCapeMesh);
  } else if (p.backStyle === 'scarf') {
    // Sleek twin split-tail assassin scarf
    const scarfSegGeo = track(new THREE.BoxGeometry(0.11, 0.44, 0.025));
    for (const side of [-1, 1] as const) {
      const s1 = new THREE.Mesh(scarfSegGeo, capeMat);
      s1.position.set(side * 0.14, -0.22, 0);
      s1.castShadow = true;
      capeUpper.add(s1);

      const s2 = new THREE.Mesh(scarfSegGeo, capeMat);
      s2.position.set(side * 0.19, -0.22, 0);
      s2.castShadow = true;
      capeMid.add(s2);

      const s3 = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.36, 0.02)), glowMat);
      s3.position.set(side * 0.22, -0.18, 0);
      capeLower.add(s3);
    }
  } else {
    // Bastion heavy twin dorsal gravity-reactor thrusters (mounted directly to chest)
    const podGeo = track(new THREE.BoxGeometry(0.22, 0.48, 0.22));
    const coreGeo = track(new THREE.CylinderGeometry(0.065, 0.095, 0.14, 8));
    for (const side of [-1, 1] as const) {
      const pod = new THREE.Mesh(podGeo, armorMat);
      pod.position.set(side * 0.22, 0.22, 0.26);
      pod.rotation.x = 0.1;
      pod.castShadow = true;
      chest.add(pod);

      const core = new THREE.Mesh(coreGeo, glowMat);
      core.position.set(side * 0.22, -0.02, 0.26);
      chest.add(core);
    }
  }

  return {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    capeUpper,
    capeMid,
    capeLower,
    chestGlow,
    chargeOrb,
    thrusterGlows,
    contactShadow,
    metrics,
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
