import * as THREE from 'three';
import { WORLD_CONFIG } from '../../data/worldConfig';
import type { ProceduralTextures } from './textures';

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
    this.normalMap.repeat.set(this.planeSize / 190, this.planeSize / 190);

    const geo = new THREE.PlaneGeometry(this.planeSize, this.planeSize, 1, 1);
    geo.rotateX(-Math.PI / 2);

    this.material = new THREE.MeshStandardMaterial({
      color: 0x134c6b,
      roughness: 0.14,
      metalness: 0.28,
      normalMap: this.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      transparent: true,
      opacity: 0.88,
      envMapIntensity: 1.15,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'OceanSurface';
    this.mesh.position.y = WORLD_CONFIG.seaLevel;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
  }

  public update(localX: number, localZ: number, worldX: number, worldZ: number, elapsed: number): void {
    this.mesh.position.x = localX;
    this.mesh.position.z = localZ;
    this.mesh.position.y = WORLD_CONFIG.seaLevel;

    // Keep scrolling wave UV locked to true world position (zero snap on origin shift)
    const tileMeters = 190;
    const u = (worldX / tileMeters + elapsed * 0.014) % 1;
    const v = (-worldZ / tileMeters + elapsed * 0.009) % 1;
    this.normalMap.offset.set(u, v);
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
