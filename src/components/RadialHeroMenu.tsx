import { useState } from 'react';
import type { HeroRosterHudItem } from '../game/core/engine';

interface RadialHeroMenuProps {
  roster: HeroRosterHudItem[];
  switchCooldown: number;
  onSelectHero: (index: number) => void;
  onClose: () => void;
}

const SLICE_RADIUS_OUTER = 188;
const SLICE_RADIUS_INNER = 78;
const CENTER = 220;

// 3 equal 120° wedges starting from top (-150° to -30° for index 0)
function wedgePath(index: number, expanded: boolean): string {
  const outer = expanded ? SLICE_RADIUS_OUTER + 10 : SLICE_RADIUS_OUTER;
  const inner = SLICE_RADIUS_INNER;
  const gapDeg = 3.2;
  const startDeg = -150 + index * 120 + gapDeg;
  const endDeg = -30 + index * 120 - gapDeg;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const sx1 = CENTER + Math.cos(toRad(startDeg)) * outer;
  const sy1 = CENTER + Math.sin(toRad(startDeg)) * outer;
  const ex1 = CENTER + Math.cos(toRad(endDeg)) * outer;
  const ey1 = CENTER + Math.sin(toRad(endDeg)) * outer;
  const ex2 = CENTER + Math.cos(toRad(endDeg)) * inner;
  const ey2 = CENTER + Math.sin(toRad(endDeg)) * inner;
  const sx2 = CENTER + Math.cos(toRad(startDeg)) * inner;
  const sy2 = CENTER + Math.sin(toRad(startDeg)) * inner;

  return [
    `M ${sx1.toFixed(2)} ${sy1.toFixed(2)}`,
    `A ${outer} ${outer} 0 0 1 ${ex1.toFixed(2)} ${ey1.toFixed(2)}`,
    `L ${ex2.toFixed(2)} ${ey2.toFixed(2)}`,
    `A ${inner} ${inner} 0 0 0 ${sx2.toFixed(2)} ${sy2.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function labelPos(index: number): { x: number; y: number } {
  const midDeg = -90 + index * 120;
  const midRad = (midDeg * Math.PI) / 180;
  const r = (SLICE_RADIUS_INNER + SLICE_RADIUS_OUTER) * 0.5;
  return {
    x: CENTER + Math.cos(midRad) * r,
    y: CENTER + Math.sin(midRad) * r,
  };
}

export function RadialHeroMenu({
  roster,
  switchCooldown,
  onSelectHero,
  onClose,
}: RadialHeroMenuProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const focused = hoveredIdx !== null ? roster[hoveredIdx] : roster.find((h) => h.active) ?? roster[0];

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center"
      style={{ backgroundColor: 'rgba(4, 8, 16, 0.48)' }}
      onClick={onClose}
    >
      <div
        className="relative h-[440px] w-[440px] select-none"
        onClick={(e) => e.stopPropagation()}
      >
        <svg viewBox="0 0 440 440" className="h-full w-full">
          {/* Outer subtle ring */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={SLICE_RADIUS_OUTER + 16}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="1"
          />

          {roster.map((hero, idx) => {
            const isHovered = hoveredIdx === idx;
            const isActive = hero.active;
            const lockedOut = !isActive && switchCooldown > 0;
            const fill = isHovered
              ? 'rgba(22, 34, 54, 0.94)'
              : isActive
                ? 'rgba(16, 28, 46, 0.92)'
                : 'rgba(8, 14, 24, 0.86)';
            const stroke = isHovered || isActive ? hero.accentHex : 'rgba(255,255,255,0.16)';

            return (
              <path
                key={hero.id}
                d={wedgePath(idx, isHovered)}
                fill={fill}
                stroke={stroke}
                strokeWidth={isHovered ? 2.8 : isActive ? 2 : 1.2}
                className={lockedOut ? 'cursor-not-allowed' : 'cursor-pointer'}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => {
                  if (!lockedOut) onSelectHero(idx);
                }}
              />
            );
          })}
        </svg>

        {/* Slice labels overlaid at exact polar midpoints */}
        {roster.map((hero, idx) => {
          const pos = labelPos(idx);
          const hpPct = Math.max(0, Math.min(100, (hero.health / Math.max(1, hero.maxHealth)) * 100));
          const enPct = Math.max(0, Math.min(100, (hero.energy / Math.max(1, hero.maxEnergy)) * 100));

          return (
            <div
              key={hero.id}
              className="pointer-events-none absolute flex w-[132px] -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center"
              style={{ left: pos.x, top: pos.y }}
            >
              <span
                className="font-mono-data text-[10px] font-semibold tracking-wider"
                style={{ color: hero.accentHex }}
              >
                {hero.hotkey} {hero.active ? '· ACTIVE' : ''}
              </span>
              <span className="font-display mt-0.5 text-base font-bold leading-tight text-white">
                {hero.codename}
              </span>
              <span className="text-[10px] text-slate-300">{hero.signatureName}</span>

              <div className="mt-1.5 w-[88px] space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-sm bg-white/15">
                  <div
                    className="h-full"
                    style={{
                      width: `${hpPct}%`,
                      backgroundColor: hpPct < 30 ? '#f43f5e' : '#34d399',
                    }}
                  />
                </div>
                <div className="h-1 w-full overflow-hidden rounded-sm bg-white/12">
                  <div
                    className="h-full"
                    style={{
                      width: `${enPct}%`,
                      backgroundColor: hero.accentHex,
                    }}
                  />
                </div>
              </div>
              <span className="font-mono-data mt-1 text-[9px] text-slate-300">
                {hero.health}/{hero.maxHealth} HP
              </span>
            </div>
          );
        })}

        {/* Center hub readout */}
        <div
          className="absolute top-1/2 left-1/2 flex h-[132px] w-[132px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border border-white/15 text-center"
          style={{ backgroundColor: 'rgba(6, 11, 20, 0.92)' }}
        >
          {focused && (
            <>
              <div
                className="text-[10px] font-semibold tracking-wider"
                style={{ color: focused.accentHex }}
              >
                {focused.role}
              </div>
              <div className="font-display mt-0.5 text-sm font-bold text-white">
                {focused.codename}
              </div>
              <div className="mt-1 text-[10px] text-slate-400">
                {switchCooldown > 0.05
                  ? `Cooldown ${switchCooldown.toFixed(1)}s`
                  : 'Click or F1–F3'}
              </div>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            className="mt-2 cursor-pointer text-[10px] font-medium text-slate-300 underline decoration-white/25 hover:text-white"
          >
            Close (R / Esc)
          </button>
        </div>
      </div>
    </div>
  );
}
