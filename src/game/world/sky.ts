import * as THREE from 'three';

/**
 * Procedural atmospheric sky dome with solar halo, warm horizon scattering band,
 * multi-layer drifting cirrus clouds, and subtle twinkling starlight in the Echo Realm.
 */
export class SkyDome {
  public readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor(sunDirection: THREE.Vector3) {
    const geo = new THREE.SphereGeometry(28_000, 32, 20);
    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSunDir: { value: sunDirection.clone().normalize() },
        uZenithColor: { value: new THREE.Color(0x235b9e) },
        uHorizonColor: { value: new THREE.Color(0xd2e5f0) },
        uGroundColor: { value: new THREE.Color(0x647a8e) },
        uSunColor: { value: new THREE.Color(0xfff0cc) },
        uPhaseBlend: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uGroundColor;
        uniform vec3 uSunColor;
        uniform float uPhaseBlend;
        uniform float uTime;
        varying vec3 vWorldDir;

        float hash2(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
            mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;
          vec3 sunNorm = normalize(uSunDir);

          // Atmospheric zenith-to-horizon scattering gradient
          vec3 sky = h >= 0.0
            ? mix(uHorizonColor, uZenithColor, pow(clamp(h, 0.0, 1.0), 0.52))
            : mix(uHorizonColor, uGroundColor, pow(clamp(-h, 0.0, 1.0), 0.62));

          // Warm Mie scattering band hugs the horizon smoothly
          float horizonBand = exp(-abs(h) * 8.5);
          sky = mix(sky, mix(uSunColor, uHorizonColor, 0.42), horizonBand * 0.34);

          // Solar forward scatter halo + soft crisp disc
          float sunDot = max(dot(dir, sunNorm), 0.0);
          sky += uSunColor * pow(sunDot, 7.0) * 0.28;
          sky += uSunColor * pow(sunDot, 96.0) * 0.62;
          sky += vec3(1.0, 0.98, 0.92) * smoothstep(0.9990, 0.9997, sunDot) * 1.45;

          // Subtle twinkling starlight inside the parallel Echo Realm
          if (uPhaseBlend > 0.01 && h > 0.04) {
            vec2 starCell = floor(dir.xz / (h + 0.35) * 95.0);
            float seed = hash2(starCell);
            if (seed > 0.985) {
              float twinkle = 0.55 + 0.45 * sin(uTime * 2.4 + seed * 120.0);
              sky += vec3(0.82, 0.78, 1.0) * twinkle * smoothstep(0.04, 0.28, h) * uPhaseBlend * 0.9;
            }
          }

          // Layered drifting high cirrus + soft sunlit cumulus bands
          if (h > 0.025) {
            vec2 baseUv = dir.xz / (h + 0.17);
            vec2 uvA = baseUv * 1.9 + vec2(uTime * 0.0045, uTime * 0.0018);
            vec2 uvB = baseUv * 3.8 + vec2(-uTime * 0.0022, uTime * 0.003);
            float c1 = vnoise(uvA) * 0.58 + vnoise(uvA * 2.1 + 4.3) * 0.28 + vnoise(uvA * 4.4) * 0.14;
            float c2 = vnoise(uvB + 9.2);
            float cloudAlpha = smoothstep(0.54, 0.82, c1 * 0.78 + c2 * 0.22) * smoothstep(0.025, 0.2, h) * 0.46;
            vec3 shadeCol = mix(vec3(0.76, 0.82, 0.9), vec3(0.28, 0.2, 0.48), uPhaseBlend);
            vec3 litCol = mix(vec3(0.98, 0.97, 0.95), uSunColor, 0.38 + pow(sunDot, 4.0) * 0.42);
            vec3 cloudCol = mix(shadeCol, litCol, smoothstep(0.45, 0.88, c1) * 0.75 + pow(sunDot, 3.0) * 0.25);
            sky = mix(sky, cloudCol, cloudAlpha);
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'SkyDome';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  public setPalette(
    zenith: THREE.ColorRepresentation,
    horizon: THREE.ColorRepresentation,
    ground: THREE.ColorRepresentation,
    sun: THREE.ColorRepresentation,
  ): void {
    (this.material.uniforms.uZenithColor.value as THREE.Color).set(zenith);
    (this.material.uniforms.uHorizonColor.value as THREE.Color).set(horizon);
    (this.material.uniforms.uGroundColor.value as THREE.Color).set(ground);
    (this.material.uniforms.uSunColor.value as THREE.Color).set(sun);
  }

  public setPhaseBlend(blend: number): void {
    this.material.uniforms.uPhaseBlend.value = blend;
  }

  public update(cameraPos: THREE.Vector3, elapsed: number): void {
    this.mesh.position.copy(cameraPos);
    this.material.uniforms.uTime.value = elapsed;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
