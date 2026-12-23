import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Pause, Volume2, VolumeX } from 'lucide-react';
import type { HudSnapshot } from '../game/core/engine';

interface HudOverlayProps {
  hud: HudSnapshot;
  onPause: () => void;
  onToggleMute: () => void;
  onRespawnNow: () => void;
}

const MODE_LABELS: Record<HudSnapshot['mode'], string> = {
  idle: 'Grounded',
  walk: 'Walking',
  jog: 'Jogging',
  sprint: 'Sprinting',
  jump_anticipation: 'Jumping',
  jump_rise: 'Rising',
  falling: 'Falling',
  landing: 'Landing',
  takeoff: 'Takeoff',
  hover: 'Hover',
  cruise: 'Cruise',
  boost: 'Boost',
  braking: 'Braking',
  flight_landing: 'Touchdown',
};

const TARGET_STATE_LABELS: Record<string, string> = {
  patrol: 'Patrolling',
  chase: 'Engaged',
  telegraph: 'Charging Shot',
  retreat: 'Retreating',
};

function cardinalFromDeg(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return dirs[idx];
}

export function HudOverlay({ hud, onPause, onToggleMute, onRespawnNow }: HudOverlayProps) {
  const [controlsExpanded, setControlsExpanded] = useState(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyH') setControlsExpanded((prev) => !prev);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const hpPct = Math.max(0, Math.min(100, (hud.health / Math.max(1, hud.maxHealth)) * 100));
  const enPct = Math.max(0, Math.min(100, (hud.energy / Math.max(1, hud.maxEnergy)) * 100));

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-4 md:p-6">
      {/* Subtle damage vignette flash on impact */}
      {hud.hurtFlash > 0.02 && (
        <div
          className="pointer-events-none fixed inset-0"
          style={{
            opacity: hud.hurtFlash * 0.55,
            background:
              'radial-gradient(circle at center, rgba(220,38,38,0) 48%, rgba(220,38,38,0.85) 100%)',
          }}
        />
      )}

      {/* Top perimeter row */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-left: Region, mode, and Health / Energy bars */}
        <div
          className="min-w-[230px] rounded-lg border border-white/12 px-4 py-3 text-slate-100"
          style={{ backgroundColor: 'rgba(8, 14, 24, 0.74)' }}
        >
          <div className="font-display text-sm font-semibold tracking-wide text-white">
            {hud.regionName}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-300">
            <span>{hud.heroName}</span>
            <span aria-hidden="true">&middot;</span>
            <span className={hud.isBoosting ? 'font-semibold text-sky-300' : hud.isFlying ? 'text-sky-200' : 'text-slate-200'}>
              {MODE_LABELS[hud.mode]}
            </span>
          </div>

          <div className="mt-2.5 space-y-2">
            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span className="text-slate-300">Health</span>
                <span className="font-mono-data text-white">{hud.health} / {hud.maxHealth}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-sm bg-white/10">
                <div
                  className="h-full transition-transform duration-100"
                  style={{
                    width: '100%',
                    transformOrigin: 'left center',
                    transform: `scaleX(${hpPct / 100})`,
                    backgroundColor: hpPct < 30 ? '#f43f5e' : '#34d399',
                  }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span className="text-slate-300">Energy</span>
                <span className="font-mono-data text-white">{hud.energy} / {hud.maxEnergy}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-sm bg-white/10">
                <div
                  className="h-full transition-transform duration-100"
                  style={{
                    width: '100%',
                    transformOrigin: 'left center',
                    transform: `scaleX(${enPct / 100})`,
                    backgroundColor: '#38bdf8',
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Top-center: Compass / Coords + Locked Target info */}
        <div className="hidden flex-col items-center gap-2 sm:flex">
          <div
            className="flex items-center gap-4 rounded-lg border border-white/12 px-4 py-2 text-xs text-slate-200"
            style={{ backgroundColor: 'rgba(8, 14, 24, 0.72)' }}
          >
            <span className="font-mono-data font-semibold text-sky-300">
              {cardinalFromDeg(hud.headingDeg)} {String(hud.headingDeg).padStart(3, '0')}&deg;
            </span>
            <span aria-hidden="true" className="text-white/25">|</span>
            <span className="font-mono-data text-slate-200">
              X {hud.worldXKm.toFixed(1)} km &middot; Z {hud.worldZKm.toFixed(1)} km
            </span>
            <span aria-hidden="true" className="text-white/25">|</span>
            <span className="font-mono-data text-slate-300">
              Drones {hud.enemiesAlive} &middot; KO {hud.enemiesDefeated}
            </span>
          </div>

          {hud.lockedTarget && (
            <div
              className="min-w-[220px] rounded-lg border border-sky-300/35 px-3.5 py-2 text-xs"
              style={{ backgroundColor: 'rgba(8, 14, 24, 0.78)' }}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-white">{hud.lockedTarget.name}</span>
                <span className="font-mono-data text-sky-200">{hud.lockedTarget.distanceM} m</span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-sm bg-white/15">
                <div
                  className="h-full"
                  style={{
                    width: '100%',
                    transformOrigin: 'left center',
                    transform: `scaleX(${Math.max(0, hud.lockedTarget.hp / hud.lockedTarget.maxHp)})`,
                    backgroundColor:
                      hud.lockedTarget.state === 'telegraph'
                        ? '#ff5a28'
                        : hud.lockedTarget.state === 'retreat'
                          ? '#a78bfa'
                          : '#f87171',
                  }}
                />
              </div>
              <div
                className={`mt-1 text-[11px] ${
                  hud.lockedTarget.state === 'telegraph' ? 'font-semibold text-amber-300' : 'text-slate-300'
                }`}
              >
                {TARGET_STATE_LABELS[hud.lockedTarget.state] ?? hud.lockedTarget.state}
              </div>
            </div>
          )}
        </div>

        {/* Top-right: Audio & Pause buttons */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-white/12 text-slate-100 transition-colors hover:bg-slate-800/90 focus-visible:outline-2 focus-visible:outline-sky-300"
            style={{ backgroundColor: 'rgba(8, 14, 24, 0.72)' }}
          >
            {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onPause}
            aria-label="Pause game"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-white/12 text-slate-100 transition-colors hover:bg-slate-800/90 focus-visible:outline-2 focus-visible:outline-sky-300"
            style={{ backgroundColor: 'rgba(8, 14, 24, 0.72)' }}
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Center respawn overlay if defeated */}
      {hud.isRespawning && (
        <div className="pointer-events-auto flex items-center justify-center">
          <div
            className="rounded-xl border border-rose-400/35 px-8 py-6 text-center text-slate-100 shadow-2xl"
            style={{ backgroundColor: 'rgba(12, 16, 26, 0.9)' }}
          >
            <div className="font-display text-2xl font-bold text-white">Downed</div>
            <div className="mt-1 text-sm text-slate-300">
              Respawning at Vance Overlook in <span className="font-mono-data text-sky-300">{hud.respawnSec.toFixed(1)}s</span>
            </div>
            <button
              type="button"
              onClick={onRespawnNow}
              className="mt-4 cursor-pointer rounded-md bg-sky-400 px-5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300"
            >
              Respawn Now
            </button>
          </div>
        </div>
      )}

      {/* Bottom row: Flight readout left + Collapsible controls dock center */}
      <div className="flex items-end justify-between gap-4">
        <div
          className="rounded-lg border border-white/12 px-4 py-2.5"
          style={{ backgroundColor: 'rgba(8, 14, 24, 0.72)' }}
        >
          <div className="flex items-baseline gap-4">
            <div>
              <div className="text-[11px] text-slate-400">Speed</div>
              <div className="font-mono-data text-lg font-semibold leading-tight text-white">
                {hud.speedKmh} <span className="text-xs font-normal text-slate-300">km/h</span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Altitude</div>
              <div className="font-mono-data text-lg font-semibold leading-tight text-white">
                {hud.altitudeM} <span className="text-xs font-normal text-slate-300">m</span>
              </div>
            </div>
            {hud.comboStep > 0 && (
              <div>
                <div className="text-[11px] text-sky-300">Combo</div>
                <div className="font-mono-data text-lg font-semibold leading-tight text-sky-300">
                  {hud.comboStep}/3
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Collapsible bottom-center controls dock */}
        <div className="pointer-events-auto flex flex-col items-center">
          <button
            type="button"
            onClick={() => setControlsExpanded((prev) => !prev)}
            className="flex cursor-pointer items-center gap-1.5 rounded-t-md border border-b-0 border-white/12 px-3 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:text-white"
            style={{ backgroundColor: 'rgba(8, 14, 24, 0.76)' }}
          >
            <span>{controlsExpanded ? 'Hide Controls' : 'Show Controls'}</span>
            {controlsExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </button>

          {controlsExpanded && (
            <div
              className="hidden flex-wrap items-center justify-center gap-x-3.5 gap-y-1 rounded-lg rounded-t-none border border-white/12 px-4 py-2 text-xs text-slate-200 md:flex"
              style={{ backgroundColor: 'rgba(8, 14, 24, 0.76)' }}
            >
              <span><strong className="font-semibold text-white">LMB / J</strong> Melee Combo</span>
              <span><strong className="font-semibold text-white">RMB / K</strong> Energy Blast</span>
              <span><strong className="font-semibold text-white">R</strong> Dodge</span>
              <span><strong className="font-semibold text-white">Tab</strong> Lock-On</span>
              <span><strong className="font-semibold text-white">G</strong> Spawn Drones</span>
              <span><strong className="font-semibold text-white">F</strong> Flight</span>
              <span><strong className="font-semibold text-white">X</strong> {hud.walkMode ? 'Walk: On' : 'Walk'}</span>
            </div>
          )}
        </div>

        <div className="hidden w-[160px] md:block" />
      </div>
    </div>
  );
}
