import * as THREE from 'three';
import { WORLD_CONFIG } from '../../data/worldConfig';
import type { ProceduralTextures } from './textures';

const _waterColA = new THREE.Color(0x0d5075);
const _waterColB = new THREE.Color(0x281748);
const _emissiveA = new THREE.Color(0x000000);
const _emissiveB = new THREE.Color(0x4c1d95);

/**
 * Infinite-feeling PBR ocean & river water plane anchored to player XZ.
 * Normal map offset is derived from TRUE world coordinates so waves never jump
 * when the floating origin shifts.
 */
export class OceanSurface {
  public readonly mesh: THREE.Mesh;
  private readonly normalMap: THREE.CanvasTexture;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly planeSize = 54_000;

  constructor(textures: ProceduralTextures) {
    this.normalMap = textures.waterNormal;
    this.normalMap.repeat.set(this.planeSize / 170, this.planeSize / 170);

    const geo = new THREE.PlaneGeometry(this.planeSize, this.planeSize, 1, 1);
    geo.rotateX(-Math.PI / 2);

    this.material = new THREE.MeshStandardMaterial({
      color: 0x0d5075,
      roughness: 0.11,
      metalness: 0.36,
      normalMap: this.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      transparent: true,
      opacity: 0.9,
      envMapIntensity: 1.38,
      emissive: 0x000000,
      emissiveIntensity: 0.0,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'OceanSurface';
    this.mesh.position.y = WORLD_CONFIG.seaLevel;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
  }

  public setPhaseBlend(blend: number): void {
    this.material.color.copy(_waterColA).lerp(_waterColB, blend);
    this.material.emissive.copy(_emissiveA).lerp(_emissiveB, blend);
    this.material.emissiveIntensity = blend * 0.22;
  }

  public setQuality(highQuality: boolean): void {
    this.material.envMapIntensity = highQuality ? 1.55 : 1.15;
    this.material.roughness = highQuality ? 0.09 : 0.18;
  }

  public update(localX: number, localZ: number, worldX: number, worldZ: number, elapsed: number): void {
    this.mesh.position.x = localX;
    this.mesh.position.z = localZ;
    this.mesh.position.y = WORLD_CONFIG.seaLevel;

    // Keep scrolling wave UV locked to true world position (zero snap on origin shift)
    const tileMeters = 170;
    const u = (worldX / tileMeters + elapsed * 0.016) % 1;
    const v = (-worldZ / tileMeters + elapsed * 0.011 + Math.sin(elapsed * 0.35) * 0.008) % 1;
    this.normalMap.offset.set(u, v);
    const shimmer = 0.5 + Math.sin(elapsed * 0.9) * 0.08;
    this.material.normalScale.set(shimmer, shimmer * 0.92);
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
