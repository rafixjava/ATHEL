import * as THREE from 'three';

/**
 * Procedural atmospheric sky dome with solar halo, warm horizon scattering,
 * and subtle drifting cloud streaks. Built to accept dynamic sun direction
 * so the Day/Night cycle can plug directly into its uniforms in later stages.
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
        uZenithColor: { value: new THREE.Color(0x2d68a8) },
        uHorizonColor: { value: new THREE.Color(0xcde0ec) },
        uGroundColor: { value: new THREE.Color(0x6e8496) },
        uSunColor: { value: new THREE.Color(0xfff1d2) },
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

          // Smooth sky zenith to horizon atmospheric scattering
          vec3 sky = h >= 0.0
            ? mix(uHorizonColor, uZenithColor, pow(clamp(h, 0.0, 1.0), 0.56))
            : mix(uHorizonColor, uGroundColor, pow(clamp(-h, 0.0, 1.0), 0.6));

          // Solar forward scatter halo + crisp disc
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          sky += uSunColor * pow(sunDot, 10.0) * 0.24;
          sky += uSunColor * pow(sunDot, 128.0) * 0.55;
          sky += vec3(1.0, 0.98, 0.92) * smoothstep(0.9992, 0.9997, sunDot) * 1.4;

          // High wispy cirrus clouds above horizon
          if (h > 0.03) {
            vec2 cloudUv = dir.xz / (h + 0.16) * 2.2 + vec2(uTime * 0.004, uTime * 0.0018);
            float c = vnoise(cloudUv) * 0.6 + vnoise(cloudUv * 2.1 + 4.3) * 0.3 + vnoise(cloudUv * 4.5) * 0.1;
            float cloudAlpha = smoothstep(0.56, 0.84, c) * smoothstep(0.03, 0.22, h) * 0.42;
            vec3 cloudCol = mix(vec3(0.95, 0.96, 0.98), uSunColor, pow(sunDot, 4.0) * 0.45);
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

  public update(cameraPos: THREE.Vector3, elapsed: number): void {
    this.mesh.position.copy(cameraPos);
    this.material.uniforms.uTime.value = elapsed;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
