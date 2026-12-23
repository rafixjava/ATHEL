import * as THREE from 'three';

export interface CityTextures {
  facadeAlbedo: THREE.CanvasTexture;
  facadeEmissive: THREE.CanvasTexture;
  roadSurface: THREE.CanvasTexture;
  sidewalkSurface: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates crisp zero-404 procedural PBR textures for modern curtain-wall glass towers,
 * asphalt boulevards with lane stripes, and paved concrete sidewalks.
 */
export function createCityTextures(maxAnisotropy: number): CityTextures {
  const rand = seededRand(5052026);

  // 1. Building facade albedo + matching emissive window grid
  const fw = 256;
  const fh = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = fw;
  albedoCanvas.height = fh;
  const aCtx = albedoCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = fw;
  emCanvas.height = fh;
  const eCtx = emCanvas.getContext('2d')!;

  // Base architectural concrete / brushed mullion frame
  aCtx.fillStyle = '#c8d0da';
  aCtx.fillRect(0, 0, fw, fh);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, fw, fh);

  const cols = 8;
  const rows = 20;
  const cellW = fw / cols;
  const cellH = fh / rows;

  for (let r = 0; r < rows; r++) {
    // Structural spandrel slab every floor
    aCtx.fillStyle = r % 4 === 0 ? '#aeb8c6' : '#bbc4d0';
    aCtx.fillRect(0, r * cellH, fw, 5);

    for (let c = 0; c < cols; c++) {
      const x = c * cellW + 4;
      const y = r * cellH + 6;
      const w = cellW - 8;
      const h = cellH - 8;
      const tone = rand();

      // Varied sky/interior reflection tones inside glass panes
      const skyMix = 0.25 + (1 - r / rows) * 0.45;
      const blue = Math.round(92 + skyMix * 75 + tone * 28);
      const green = Math.round(78 + skyMix * 56 + tone * 22);
      const red = Math.round(58 + skyMix * 38 + tone * 20);
      aCtx.fillStyle = `rgb(${red},${green},${blue})`;
      aCtx.fillRect(x, y, w, h);

      // Crisp specular streak across upper pane
      aCtx.fillStyle = 'rgba(220,240,255,0.22)';
      aCtx.fillRect(x, y, w, Math.max(2, Math.floor(h * 0.24)));

      // Emissive window map (used subtly in daytime, strongly in mirrored Phase Realm)
      const litRoll = rand();
      if (litRoll > 0.42) {
        const lum = Math.round(130 + rand() * 125);
        const warm = rand() > 0.35;
        eCtx.fillStyle = warm
          ? `rgb(${lum},${Math.round(lum * 0.92)},${Math.round(lum * 0.78)})`
          : `rgb(${Math.round(lum * 0.65)},${Math.round(lum * 0.9)},${lum})`;
        eCtx.fillRect(x + 1, y + 1, w - 2, h - 2);
      }
    }
  }

  const facadeAlbedo = new THREE.CanvasTexture(albedoCanvas);
  facadeAlbedo.colorSpace = THREE.SRGBColorSpace;
  facadeAlbedo.wrapS = THREE.RepeatWrapping;
  facadeAlbedo.wrapT = THREE.RepeatWrapping;
  facadeAlbedo.anisotropy = maxAnisotropy;

  const facadeEmissive = new THREE.CanvasTexture(emCanvas);
  facadeEmissive.colorSpace = THREE.SRGBColorSpace;
  facadeEmissive.wrapS = THREE.RepeatWrapping;
  facadeEmissive.wrapT = THREE.RepeatWrapping;
  facadeEmissive.anisotropy = maxAnisotropy;

  // 2. Road asphalt texture with lane stripes
  const rs = 256;
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = rs;
  roadCanvas.height = rs;
  const rCtx = roadCanvas.getContext('2d')!;
  rCtx.fillStyle = '#383e47';
  rCtx.fillRect(0, 0, rs, rs);

  // Subtle asphalt grain
  for (let i = 0; i < 4200; i++) {
    const px = Math.floor(rand() * rs);
    const py = Math.floor(rand() * rs);
    const v = Math.round(44 + rand() * 28);
    rCtx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    rCtx.fillRect(px, py, 2, 2);
  }

  // Double amber center line
  rCtx.fillStyle = '#e5b84b';
  rCtx.fillRect(rs * 0.5 - 5, 0, 3, rs);
  rCtx.fillRect(rs * 0.5 + 2, 0, 3, rs);

  // Outer white shoulder lines
  rCtx.fillStyle = 'rgba(225,232,240,0.68)';
  rCtx.fillRect(14, 0, 3, rs);
  rCtx.fillRect(rs - 17, 0, 3, rs);

  const roadSurface = new THREE.CanvasTexture(roadCanvas);
  roadSurface.colorSpace = THREE.SRGBColorSpace;
  roadSurface.wrapS = THREE.RepeatWrapping;
  roadSurface.wrapT = THREE.RepeatWrapping;
  roadSurface.anisotropy = maxAnisotropy;

  // 3. Paved sidewalk slab texture
  const ss = 128;
  const swCanvas = document.createElement('canvas');
  swCanvas.width = ss;
  swCanvas.height = ss;
  const sCtx = swCanvas.getContext('2d')!;
  sCtx.fillStyle = '#b4bcc6';
  sCtx.fillRect(0, 0, ss, ss);
  sCtx.strokeStyle = 'rgba(72,82,96,0.38)';
  sCtx.lineWidth = 2;
  for (let p = 0; p <= ss; p += 32) {
    sCtx.beginPath();
    sCtx.moveTo(p, 0);
    sCtx.lineTo(p, ss);
    sCtx.stroke();
    sCtx.beginPath();
    sCtx.moveTo(0, p);
    sCtx.lineTo(ss, p);
    sCtx.stroke();
  }
  for (let i = 0; i < 650; i++) {
    const shade = Math.round(162 + rand() * 34);
    sCtx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    sCtx.fillRect(Math.floor(rand() * ss), Math.floor(rand() * ss), 2, 2);
  }

  const sidewalkSurface = new THREE.CanvasTexture(swCanvas);
  sidewalkSurface.colorSpace = THREE.SRGBColorSpace;
  sidewalkSurface.wrapS = THREE.RepeatWrapping;
  sidewalkSurface.wrapT = THREE.RepeatWrapping;
  sidewalkSurface.repeat.set(4, 4);
  sidewalkSurface.anisotropy = maxAnisotropy;

  return {
    facadeAlbedo,
    facadeEmissive,
    roadSurface,
    sidewalkSurface,
    dispose: () => {
      facadeAlbedo.dispose();
      facadeEmissive.dispose();
      roadSurface.dispose();
      sidewalkSurface.dispose();
    },
  };
}
