import React from 'react';
import { CITY_CONFIG } from '../data/cityConfig';
import type { MissionMarkerHud } from '../game/missions/missionManager';

export interface MinimapEnemyDot {
  x: number;
  z: number;
  kind: 'drone' | 'wraith' | 'boss';
}

interface MinimapProps {
  worldX: number;
  worldZ: number;
  headingDeg: number;
  realm: 'normal' | 'phase';
  markers: MissionMarkerHud[];
  enemies: MinimapEnemyDot[];
  onOpenWorldMap: () => void;
}

const RADAR_RADIUS_M = 580; // visible radius in world meters
const SIZE = 148;
const CENTER = SIZE / 2;
const PX_PER_M = (CENTER - 8) / RADAR_RADIUS_M;

// Precompute city landmark world coordinates from grid pitch
function landmarkWorldPos(col: number, row: number): { x: number; z: number } {
  const half = (CITY_CONFIG.gridCols - 1) * 0.5;
  return {
    x: CITY_CONFIG.centerX + (col - half) * CITY_CONFIG.cellPitch,
    z: CITY_CONFIG.centerZ + (row - half) * CITY_CONFIG.cellPitch,
  };
}

const LANDMARK_POINTS = [
  { key: 'spire', ...landmarkWorldPos(CITY_CONFIG.landmarks.spire.col, CITY_CONFIG.landmarks.spire.row), color: '#38bdf8' },
  { key: 'arch', ...landmarkWorldPos(CITY_CONFIG.landmarks.arch.col, CITY_CONFIG.landmarks.arch.row), color: '#f59e0b' },
  { key: 'rotunda', ...landmarkWorldPos(CITY_CONFIG.landmarks.rotunda.col, CITY_CONFIG.landmarks.rotunda.row), color: '#c084fc' },
  { key: 'obs', ...landmarkWorldPos(CITY_CONFIG.landmarks.observatory.col, CITY_CONFIG.landmarks.observatory.row), color: '#fbbf24' },
];

export const Minimap: React.FC<MinimapProps> = ({
  worldX,
  worldZ,
  headingDeg,
  realm,
  markers,
  enemies,
  onOpenWorldMap,
}) => {
  const isPhase = realm === 'phase';

  // City footprint rectangle relative to player
  const cityHalf = CITY_CONFIG.halfSpan;
  const cityLeft = CENTER + (CITY_CONFIG.centerX - cityHalf - worldX) * PX_PER_M;
  const cityTop = CENTER + (CITY_CONFIG.centerZ - cityHalf - worldZ) * PX_PER_M;
  const citySpanPx = cityHalf * 2 * PX_PER_M;

  // Grid road lines inside Solis Prime
  const roadLines: React.ReactElement[] = [];
  for (let i = 0; i <= CITY_CONFIG.gridCols; i++) {
    const offset = -cityHalf + CITY_CONFIG.roadWidth * 0.5 + i * CITY_CONFIG.cellPitch;
    const vx = CENTER + (CITY_CONFIG.centerX + offset - worldX) * PX_PER_M;
    const hz = CENTER + (CITY_CONFIG.centerZ + offset - worldZ) * PX_PER_M;
    roadLines.push(
      <line
        key={`v-${i}`}
        x1={vx}
        y1={cityTop}
        x2={vx}
        y2={cityTop + citySpanPx}
        stroke={isPhase ? 'rgba(167,139,250,0.22)' : 'rgba(148,163,184,0.22)'}
        strokeWidth={1}
      />,
      <line
        key={`h-${i}`}
        x1={cityLeft}
        y1={hz}
        x2={cityLeft + citySpanPx}
        y2={hz}
        stroke={isPhase ? 'rgba(167,139,250,0.22)' : 'rgba(148,163,184,0.22)'}
        strokeWidth={1}
      />,
    );
  }

  return (
    <button
      type="button"
      onClick={onOpenWorldMap}
      title="Open World Map (M)"
      className="group pointer-events-auto relative flex flex-col items-center focus:outline-none"
    >
      <div
        className="relative overflow-hidden rounded-full border shadow-lg transition-colors"
        style={{
          width: SIZE,
          height: SIZE,
          backgroundColor: isPhase ? 'rgba(19, 10, 36, 0.88)' : 'rgba(9, 13, 21, 0.86)',
          borderColor: isPhase ? 'rgba(192, 132, 252, 0.45)' : 'rgba(148, 163, 184, 0.28)',
        }}
      >
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
          <defs>
            <clipPath id="minimap-clip">
              <circle cx={CENTER} cy={CENTER} r={CENTER - 2} />
            </clipPath>
          </defs>

          <g clipPath="url(#minimap-clip)">
            {/* Subtle radar range rings */}
            <circle cx={CENTER} cy={CENTER} r={CENTER * 0.36} fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth={1} />
            <circle cx={CENTER} cy={CENTER} r={CENTER * 0.7} fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth={1} />

            {/* Solis Prime urban footprint & road grid */}
            <rect
              x={cityLeft}
              y={cityTop}
              width={citySpanPx}
              height={citySpanPx}
              fill={isPhase ? 'rgba(88, 28, 135, 0.25)' : 'rgba(51, 65, 85, 0.28)'}
              stroke={isPhase ? 'rgba(192, 132, 252, 0.4)' : 'rgba(148, 163, 184, 0.32)'}
              strokeWidth={1}
            />
            {roadLines}

            {/* Capital landmarks */}
            {LANDMARK_POINTS.map((lm) => {
              const sx = CENTER + (lm.x - worldX) * PX_PER_M;
              const sy = CENTER + (lm.z - worldZ) * PX_PER_M;
              return (
                <rect
                  key={lm.key}
                  x={sx - 2.5}
                  y={sy - 2.5}
                  width={5}
                  height={5}
                  fill={lm.color}
                  opacity={0.78}
                />
              );
            })}

            {/* Active enemies */}
            {enemies.map((e, i) => {
              const dx = e.x - worldX;
              const dz = e.z - worldZ;
              const dist = Math.hypot(dx, dz);
              if (dist > RADAR_RADIUS_M * 1.1) return null;
              const sx = CENTER + dx * PX_PER_M;
              const sy = CENTER + dz * PX_PER_M;
              const r = e.kind === 'boss' ? 4.8 : 2.6;
              const fill = e.kind === 'boss' ? '#fbbf24' : e.kind === 'wraith' ? '#d946ef' : '#fb7185';
              return <circle key={`en-${i}`} cx={sx} cy={sy} r={r} fill={fill} />;
            })}

            {/* Mission markers (clamped to radar edge if far away) */}
            {markers.map((m) => {
              const dx = m.x - worldX;
              const dz = m.z - worldZ;
              const dist = Math.hypot(dx, dz);
              const maxPx = CENTER - 11;
              let sx = CENTER + dx * PX_PER_M;
              let sy = CENTER + dz * PX_PER_M;
              let clamped = false;
              if (dist * PX_PER_M > maxPx && dist > 0.01) {
                sx = CENTER + (dx / dist) * maxPx;
                sy = CENTER + (dz / dist) * maxPx;
                clamped = true;
              }
              return (
                <g key={m.id}>
                  <circle
                    cx={sx}
                    cy={sy}
                    r={m.kind === 'rescue' ? 4.2 : 5.5}
                    fill={m.completed ? 'rgba(74,222,128,0.28)' : m.color}
                    stroke="#090d15"
                    strokeWidth={1.2}
                    opacity={clamped ? 0.92 : 1}
                  />
                  {m.kind !== 'rescue' && (
                    <text
                      x={sx}
                      y={sy + 2.6}
                      textAnchor="middle"
                      fontSize={7.2}
                      fontWeight={700}
                      fill="#090d15"
                    >
                      {m.completed ? '✓' : m.number}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Player heading chevron */}
            <g transform={`translate(${CENTER}, ${CENTER}) rotate(${headingDeg})`}>
              <polygon
                points="0,-6 4.5,5 0,2.5 -4.5,5"
                fill="#f8fafc"
                stroke="#0f172a"
                strokeWidth={1}
              />
            </g>
          </g>
        </svg>

        {/* North label */}
        <span className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 text-[9px] font-bold tracking-wider text-slate-300/80">
          N
        </span>
      </div>

      <span className="mt-1 rounded border border-slate-400/20 bg-slate-950/80 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-slate-200 uppercase transition-colors group-hover:border-sky-400/50 group-hover:text-sky-200">
        Map · M
      </span>
    </button>
  );
};
