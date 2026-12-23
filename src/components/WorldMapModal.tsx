import React, { useState } from 'react';
import { Check, Compass, Play, RotateCcw, X } from 'lucide-react';
import { CITY_CONFIG } from '../data/cityConfig';
import { MISSIONS } from '../data/missions';
import { REGION_SITES, WORLD_CONFIG } from '../data/worldConfig';
import type { MissionHudState } from '../game/missions/missionManager';
import type { MinimapEnemyDot } from './Minimap';

interface WorldMapModalProps {
  worldX: number;
  worldZ: number;
  headingDeg: number;
  realm: 'normal' | 'phase';
  mission: MissionHudState;
  enemies: MinimapEnemyDot[];
  onClose: () => void;
  onStartMission: (missionId: string) => void;
  onRestartMission: () => void;
}

const WORLD_SPAN = 110_000; // macro regional window around origin (meters)
const CITY_SPAN = 960; // zoomed Solis Prime inset window (meters)

function landmarkPos(col: number, row: number): { x: number; z: number } {
  const half = (CITY_CONFIG.gridCols - 1) * 0.5;
  return {
    x: CITY_CONFIG.centerX + (col - half) * CITY_CONFIG.cellPitch,
    z: CITY_CONFIG.centerZ + (row - half) * CITY_CONFIG.cellPitch,
  };
}

const CITY_LANDMARKS = [
  { name: 'Aethel Spire', ...landmarkPos(CITY_CONFIG.landmarks.spire.col, CITY_CONFIG.landmarks.spire.row), color: '#38bdf8' },
  { name: 'Solaris Gate', ...landmarkPos(CITY_CONFIG.landmarks.arch.col, CITY_CONFIG.landmarks.arch.row), color: '#f59e0b' },
  { name: 'Council Rotunda', ...landmarkPos(CITY_CONFIG.landmarks.rotunda.col, CITY_CONFIG.landmarks.rotunda.row), color: '#c084fc' },
  { name: 'Observatory', ...landmarkPos(CITY_CONFIG.landmarks.observatory.col, CITY_CONFIG.landmarks.observatory.row), color: '#fbbf24' },
];

export const WorldMapModal: React.FC<WorldMapModalProps> = ({
  worldX,
  worldZ,
  headingDeg,
  realm,
  mission,
  enemies,
  onClose,
  onStartMission,
  onRestartMission,
}) => {
  const [view, setView] = useState<'city' | 'world'>('city');
  const isPhase = realm === 'phase';

  const mapSize = 440;
  const cx = mapSize / 2;
  const cy = mapSize / 2;

  const centerX = view === 'city' ? CITY_CONFIG.centerX : 0;
  const centerZ = view === 'city' ? CITY_CONFIG.centerZ : -10_000;
  const span = view === 'city' ? CITY_SPAN : WORLD_SPAN;
  const scale = mapSize / span;

  const toSvg = (wx: number, wz: number) => ({
    x: cx + (wx - centerX) * scale,
    y: cy + (wz - centerZ) * scale,
  });

  const playerPt = toSvg(worldX, worldZ);

  // Solis Prime road lines when in zoomed city view
  const cityHalf = CITY_CONFIG.halfSpan;
  const cityRectTL = toSvg(CITY_CONFIG.centerX - cityHalf, CITY_CONFIG.centerZ - cityHalf);
  const cityRectPx = cityHalf * 2 * scale;

  const roadLines: React.ReactElement[] = [];
  if (view === 'city') {
    for (let i = 0; i <= CITY_CONFIG.gridCols; i++) {
      const offset = -cityHalf + CITY_CONFIG.roadWidth * 0.5 + i * CITY_CONFIG.cellPitch;
      const vx = cx + (CITY_CONFIG.centerX + offset - centerX) * scale;
      const hz = cy + (CITY_CONFIG.centerZ + offset - centerZ) * scale;
      roadLines.push(
        <line
          key={`rv-${i}`}
          x1={vx}
          y1={cityRectTL.y}
          x2={vx}
          y2={cityRectTL.y + cityRectPx}
          stroke="rgba(148,163,184,0.22)"
          strokeWidth={1.5}
        />,
        <line
          key={`rh-${i}`}
          x1={cityRectTL.x}
          y1={hz}
          x2={cityRectTL.x + cityRectPx}
          y2={hz}
          stroke="rgba(148,163,184,0.22)"
          strokeWidth={1.5}
        />,
      );
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(5, 8, 14, 0.82)' }}
    >
      <div
        className="flex w-full max-w-4xl flex-col overflow-hidden rounded-xl border shadow-2xl"
        style={{
          backgroundColor: 'rgba(11, 15, 24, 0.96)',
          borderColor: isPhase ? 'rgba(192,132,252,0.38)' : 'rgba(148,163,184,0.24)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-700/60 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <Compass className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="text-base font-bold tracking-wide text-slate-100">
                {view === 'city' ? 'Solis Prime — Tactical Map' : 'Aethel — Regional Atlas (500 × 500 km)'}
              </h2>
              <p className="text-[11px] text-slate-400">
                Position: {Math.round(worldX)}m E, {Math.round(-worldZ)}m N · Completed:{' '}
                {mission.completedIds.length}/{MISSIONS.length} Missions · Realm:{' '}
                <span className={isPhase ? 'text-purple-300' : 'text-sky-300'}>
                  {isPhase ? 'Echo Realm' : 'Normal World'}
                </span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setView('city')}
              className={`rounded-md border px-3 py-1 text-xs font-semibold transition-colors ${
                view === 'city'
                  ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                  : 'border-slate-700 bg-slate-900/60 text-slate-400 hover:text-slate-200'
              }`}
            >
              Capital City
            </button>
            <button
              type="button"
              onClick={() => setView('world')}
              className={`rounded-md border px-3 py-1 text-xs font-semibold transition-colors ${
                view === 'world'
                  ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                  : 'border-slate-700 bg-slate-900/60 text-slate-400 hover:text-slate-200'
              }`}
            >
              Continent
            </button>
            <button
              type="button"
              onClick={onClose}
              className="ml-2 rounded-md border border-slate-700 bg-slate-900/70 p-1.5 text-slate-300 hover:border-slate-500 hover:text-white"
              aria-label="Close world map"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-[440px_1fr]">
          {/* SVG Map Canvas */}
          <div
            className="relative overflow-hidden rounded-lg border border-slate-700/70"
            style={{
              width: mapSize,
              height: mapSize,
              maxWidth: '100%',
              backgroundColor: isPhase ? '#120a24' : '#0b1220',
            }}
          >
            <svg width="100%" height="100%" viewBox={`0 0 ${mapSize} ${mapSize}`}>
              {/* Subtle coordinate grid */}
              {[1, 2, 3].map((k) => {
                const pos = (mapSize / 4) * k;
                return (
                  <g key={`grid-${k}`}>
                    <line x1={pos} y1={0} x2={pos} y2={mapSize} stroke="rgba(148,163,184,0.08)" strokeWidth={1} />
                    <line x1={0} y1={pos} x2={mapSize} y2={pos} stroke="rgba(148,163,184,0.08)" strokeWidth={1} />
                  </g>
                );
              })}

              {/* Capital footprint */}
              <rect
                x={cityRectTL.x}
                y={cityRectTL.y}
                width={Math.max(8, cityRectPx)}
                height={Math.max(8, cityRectPx)}
                fill={isPhase ? 'rgba(126, 34, 206, 0.28)' : 'rgba(51, 65, 85, 0.36)'}
                stroke={isPhase ? 'rgba(192, 132, 252, 0.65)' : 'rgba(56, 189, 248, 0.45)'}
                strokeWidth={1.2}
              />
              {roadLines}

              {/* City landmarks or Regional sites */}
              {view === 'city'
                ? CITY_LANDMARKS.map((lm) => {
                    const pt = toSvg(lm.x, lm.z);
                    return (
                      <g key={lm.name}>
                        <rect x={pt.x - 4} y={pt.y - 4} width={8} height={8} rx={1.5} fill={lm.color} opacity={0.9} />
                        <text x={pt.x} y={pt.y - 8} textAnchor="middle" fontSize={10} fontWeight={600} fill="#cbd5e1">
                          {lm.name}
                        </text>
                      </g>
                    );
                  })
                : REGION_SITES.map((site) => {
                    const pt = toSvg(site.x, site.z);
                    const dotColor =
                      site.kind === 'capital'
                        ? '#38bdf8'
                        : site.kind === 'mountains'
                          ? '#94a3b8'
                          : site.kind === 'forest'
                            ? '#34d399'
                            : site.kind === 'coast'
                              ? '#22d3ee'
                              : '#f59e0b';
                    return (
                      <g key={site.id}>
                        <circle cx={pt.x} cy={pt.y} r={site.kind === 'capital' ? 6 : 4} fill={dotColor} />
                        <text x={pt.x} y={pt.y - 9} textAnchor="middle" fontSize={10} fontWeight={600} fill="#e2e8f0">
                          {site.name}
                        </text>
                      </g>
                    );
                  })}

              {/* Enemies */}
              {view === 'city' &&
                enemies.map((e, i) => {
                  const pt = toSvg(e.x, e.z);
                  return (
                    <circle
                      key={`map-en-${i}`}
                      cx={pt.x}
                      cy={pt.y}
                      r={e.kind === 'boss' ? 6 : 3.2}
                      fill={e.kind === 'boss' ? '#fbbf24' : e.kind === 'wraith' ? '#d946ef' : '#fb7185'}
                    />
                  );
                })}

              {/* Mission start / objective markers */}
              {mission.markers.map((m) => {
                const pt = toSvg(m.x, m.z);
                return (
                  <g key={`mk-${m.id}`}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={m.kind === 'rescue' ? 6.5 : 10}
                      fill={m.completed ? 'rgba(74,222,128,0.22)' : 'rgba(15,23,42,0.88)'}
                      stroke={m.color}
                      strokeWidth={2}
                    />
                    <text
                      x={pt.x}
                      y={pt.y + 3.5}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={700}
                      fill={m.color}
                    >
                      {m.completed ? '✓' : m.kind === 'rescue' ? '!' : m.number}
                    </text>
                  </g>
                );
              })}

              {/* Spawn point reference */}
              {view === 'world' && (() => {
                const sp = toSvg(WORLD_CONFIG.spawnX, WORLD_CONFIG.spawnZ);
                return <circle cx={sp.x} cy={sp.y} r={3} fill="#94a3b8" />;
              })()}

              {/* Player arrow */}
              <g transform={`translate(${playerPt.x}, ${playerPt.y}) rotate(${headingDeg})`}>
                <polygon points="0,-9 6.5,7 0,3.5 -6.5,7" fill="#f8fafc" stroke="#0f172a" strokeWidth={1.5} />
              </g>
            </svg>
            <span className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 text-[10px] font-bold tracking-widest text-slate-400">
              N
            </span>
          </div>

          {/* Story Mission Selector */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold tracking-[0.16em] text-slate-300 uppercase">Story Missions</h3>
              {mission.activeMissionId && (
                <button
                  type="button"
                  onClick={() => {
                    onRestartMission();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 rounded border border-amber-400/40 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                >
                  <RotateCcw className="h-3 w-3" /> Restart Active
                </button>
              )}
            </div>

            {MISSIONS.map((m) => {
              const isCompleted = mission.completedIds.includes(m.id);
              const isActive = mission.activeMissionId === m.id;
              return (
                <div
                  key={m.id}
                  className="flex flex-col gap-2 rounded-lg border p-3.5 transition-colors"
                  style={{
                    backgroundColor: isActive ? 'rgba(30, 41, 59, 0.72)' : 'rgba(15, 23, 42, 0.72)',
                    borderColor: isActive
                      ? m.accentHex
                      : isCompleted
                        ? 'rgba(74, 222, 128, 0.4)'
                        : 'rgba(148, 163, 184, 0.2)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold text-slate-950"
                          style={{ backgroundColor: isCompleted ? '#4ade80' : m.accentHex }}
                        >
                          {isCompleted ? <Check className="h-3.5 w-3.5" /> : m.number}
                        </span>
                        <span className="text-sm font-bold text-slate-100">{m.title}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {m.subtitle} · {m.locationName}
                      </p>
                    </div>
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider uppercase"
                      style={{
                        color: isActive ? m.accentHex : isCompleted ? '#86efac' : '#94a3b8',
                        backgroundColor: 'rgba(2, 6, 23, 0.55)',
                      }}
                    >
                      {isActive ? 'Active' : isCompleted ? 'Done' : 'Open'}
                    </span>
                  </div>

                  {isActive && mission.objectiveText && (
                    <p className="text-[11px] text-slate-200">
                      Objective ({mission.stepIndex + 1}/{mission.stepCount}): {mission.objectiveText}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        onStartMission(m.id);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-semibold transition-colors"
                      style={{
                        borderColor: m.accentHex,
                        backgroundColor: `${m.accentHex}22`,
                        color: '#f8fafc',
                      }}
                    >
                      <Play className="h-3 w-3" />
                      {isActive ? 'Restart Mission' : isCompleted ? 'Replay Mission' : 'Start Mission'}
                    </button>
                  </div>
                </div>
              );
            })}

            <div className="mt-auto rounded-md border border-slate-700/60 bg-slate-950/60 px-3 py-2 text-[11px] text-slate-400">
              Fly into any glowing beacon column in Solis Prime, or click <strong className="text-slate-200">Start Mission</strong> here to launch immediately. Press <strong className="text-slate-200">M</strong> or <strong className="text-slate-200">Esc</strong> to return.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
