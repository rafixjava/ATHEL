import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  GitBranch,
  Orbit,
  Pause,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { HudSnapshot, PowerHudState } from '../game/core/engine';
import { TOTAL_MISSIONS } from '../data/missions';
import { DialogueBox } from './DialogueBox';
import { Minimap } from './Minimap';

interface HudOverlayProps {
  hud: HudSnapshot;
  onPause: () => void;
  onToggleMute: () => void;
  onRespawnNow: () => void;
  onOpenRadial: () => void;
  onSwitchHero: (index: number) => void;
  onOpenWorldMap: () => void;
  onRestartMission: () => void;
  onAdvanceDialogue: () => void;
  onSkipDialogue: () => void;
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

export function HudOverlay({
  hud,
  onPause,
  onToggleMute,
  onRespawnNow,
  onOpenRadial,
  onSwitchHero,
  onOpenWorldMap,
  onRestartMission,
  onAdvanceDialogue,
  onSkipDialogue,
}: HudOverlayProps) {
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

      {/* Subtle Time Slow edge vignette */}
      {hud.timeSlowBlend > 0.02 && (
        <div
          className="pointer-events-none fixed inset-0"
          style={{
            opacity: hud.timeSlowBlend * 0.55,
            background:
              'radial-gradient(circle at center, rgba(56,189,248,0) 46%, rgba(14,116,144,0.72) 100%)',
          }}
        />
      )}

      {/* Brief Rewind pulse overlay */}
      {hud.isRewinding && (
        <div
          className="pointer-events-none fixed inset-0"
          style={{
            background:
              'radial-gradient(circle at center, rgba(167,139,250,0.08) 28%, rgba(56,189,248,0.42) 100%)',
          }}
        />
      )}

      {/* Smooth Phase Shift / Rift warp flash */}
      {hud.phaseFlash > 0.02 && (
        <div
          className="pointer-events-none fixed inset-0"
          style={{
            opacity: hud.phaseFlash * 0.65,
            background: hud.inPhaseRealm
              ? 'radial-gradient(circle at center, rgba(192,132,252,0.22) 0%, rgba(76,29,149,0.88) 100%)'
              : 'radial-gradient(circle at center, rgba(125,211,252,0.28) 0%, rgba(14,116,144,0.82) 100%)',
          }}
        />
      )}

      {/* Brief hero-switch accent ring flash */}
      {hud.switchFlash > 0.02 && (
        <div
          className="pointer-events-none fixed inset-0"
          style={{
            opacity: hud.switchFlash * 0.55,
            background: `radial-gradient(circle at center, rgba(255,255,255,0) 44%, ${hud.heroAccentHex} 100%)`,
          }}
        />
      )}

      {/* Minimalist center aim reticle + soft-homing lock cue + charge ring */}
      {!hud.isRespawning && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
          <div className="relative flex h-12 w-12 items-center justify-center">
            {hud.blastCharge > 0.01 && (
              <svg className="absolute inset-0 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
                <circle
                  cx="24"
                  cy="24"
                  r="19"
                  fill="none"
                  stroke="rgba(255,255,255,0.18)"
                  strokeWidth="2.5"
                />
                <circle
                  cx="24"
                  cy="24"
                  r="19"
                  fill="none"
                  stroke={hud.blastCharge > 0.85 ? '#ffffff' : '#4fd2ff'}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeDasharray={119.38}
                  strokeDashoffset={119.38 * (1 - hud.blastCharge)}
                />
              </svg>
            )}
            <div
              className="rounded-full transition-transform duration-75"
              style={{
                width: hud.aimHasTarget ? 6 : 4,
                height: hud.aimHasTarget ? 6 : 4,
                backgroundColor: hud.blastCharge > 0.85 ? '#ffffff' : hud.aimHasTarget ? '#4fd2ff' : 'rgba(255,255,255,0.72)',
                boxShadow: hud.aimHasTarget ? '0 0 8px rgba(79,210,255,0.9)' : '0 0 4px rgba(0,0,0,0.6)',
              }}
            />
            {hud.aimHasTarget && (
              <div
                className="absolute h-5 w-5 rotate-45 border border-sky-300/80"
                style={{ opacity: 0.85 }}
              />
            )}
          </div>
        </div>
      )}

      {/* Top perimeter row */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-left stack: Hero Panel + Mission Objective Tracker */}
        <div className="flex flex-col gap-2">
        <div
          className="min-w-[230px] rounded-lg border border-white/12 px-4 py-3 text-slate-100"
          style={{ backgroundColor: 'rgba(8, 14, 24, 0.74)' }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="font-display text-sm font-semibold tracking-wide text-white">
              {hud.regionName}
            </div>
            {hud.inPhaseRealm && (
              <span className="text-[11px] font-semibold tracking-wide text-violet-300">
                Echo Realm
              </span>
            )}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-300">
            <span className="font-semibold" style={{ color: hud.heroAccentHex }}>
              {hud.heroName}
            </span>
            <span aria-hidden="true">&middot;</span>
            <span className={hud.isBoosting || hud.isDiving ? 'font-semibold text-sky-300' : hud.isFlying ? 'text-sky-200' : 'text-slate-200'}>
              {hud.isDiving ? 'Diving' : MODE_LABELS[hud.mode]}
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
                    backgroundColor: hud.heroAccentHex,
                  }}
                />
              </div>
            </div>
          </div>

          {/* Compact Hero Roster Quick Strip */}
          {hud.roster.length > 0 && (
            <div className="pointer-events-auto mt-3 flex items-center gap-1.5 border-t border-white/10 pt-2.5">
              {hud.roster.map((item, idx) => {
                const itemHpPct = Math.max(
                  0,
                  Math.min(100, (item.health / Math.max(1, item.maxHealth)) * 100),
                );
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSwitchHero(idx)}
                    title={`${item.codename} (${item.hotkey}) · ${item.signatureName}`}
                    className="flex flex-1 cursor-pointer flex-col rounded border px-1.5 py-1 text-left transition-colors hover:bg-white/10"
                    style={{
                      backgroundColor: item.active ? 'rgba(255,255,255,0.09)' : 'rgba(2,6,23,0.45)',
                      borderColor: item.active ? item.accentHex : 'rgba(255,255,255,0.12)',
                    }}
                  >
                    <div className="flex items-center justify-between text-[9px]">
                      <span className="font-mono-data font-semibold" style={{ color: item.accentHex }}>
                        {item.hotkey}
                      </span>
                      <span className="truncate text-slate-200">{item.codename.slice(0, 4)}</span>
                    </div>
                    <div className="mt-1 h-1 w-full overflow-hidden rounded-sm bg-white/12">
                      <div
                        className="h-full"
                        style={{
                          width: `${itemHpPct}%`,
                          backgroundColor: itemHpPct < 30 ? '#f43f5e' : '#34d399',
                        }}
                      />
                    </div>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={onOpenRadial}
                title="Hero Switch Wheel (R)"
                className="flex h-[34px] w-7 cursor-pointer items-center justify-center rounded border border-white/15 text-[10px] font-semibold text-slate-200 hover:bg-white/10"
                style={{ backgroundColor: 'rgba(2,6,23,0.45)' }}
              >
                R
              </button>
            </div>
          )}
        </div>

        {/* Compact Objective Tracker / Free Roam Mission Progress */}
        <div
          className="pointer-events-auto max-w-[270px] rounded-lg border border-white/12 px-3.5 py-2.5 text-slate-100"
          style={{ backgroundColor: 'rgba(8, 14, 24, 0.76)' }}
        >
          {hud.mission.activeMissionId ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold tracking-[0.14em] text-sky-300 uppercase">
                  Mission {hud.mission.activeMissionNumber} · Step {hud.mission.stepIndex + 1}/{hud.mission.stepCount}
                </span>
                <button
                  type="button"
                  onClick={onRestartMission}
                  title="Restart Mission"
                  className="cursor-pointer rounded border border-amber-400/35 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200 uppercase hover:bg-amber-500/25"
                >
                  Restart
                </button>
              </div>
              <div className="mt-0.5 text-xs font-semibold text-white">
                {hud.mission.activeMissionTitle}
              </div>
              {hud.mission.objectiveText && (
                <div className="mt-1 text-[11px] leading-snug text-slate-200">
                  {hud.mission.objectiveText}
                </div>
              )}
              {hud.mission.hintText && (
                <div className="mt-1 text-[10px] leading-snug text-slate-400">
                  {hud.mission.hintText}
                </div>
              )}
              {hud.mission.wrongRealmWarning && (
                <div className="mt-1.5 rounded border border-purple-400/50 bg-purple-950/65 px-2 py-1 text-[10px] font-semibold leading-snug text-purple-200">
                  {hud.mission.wrongRealmWarning}
                </div>
              )}
              {hud.mission.hasCheckpoint && hud.mission.checkpointLabel && (
                <div className="mt-1.5 text-[10px] font-medium text-emerald-300/90">
                  Checkpoint: {hud.mission.checkpointLabel}
                </div>
              )}
            </>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-bold tracking-[0.14em] text-slate-400 uppercase">
                  Story Progress
                </div>
                <div className="mt-0.5 text-xs font-semibold text-white">
                  {hud.mission.completedIds.length} / {TOTAL_MISSIONS} Missions Complete
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenWorldMap}
                className="cursor-pointer rounded border border-sky-400/45 bg-sky-500/15 px-2.5 py-1 text-[10px] font-semibold text-sky-200 uppercase hover:bg-sky-500/25"
              >
                Missions (M)
              </button>
            </div>
          )}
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
              {hud.inPhaseRealm ? 'Wraiths' : 'Drones'} {hud.enemiesAlive} &middot; KO {hud.enemiesDefeated}
            </span>
          </div>

          {hud.saveToast && (
            <div
              className={`rounded-md border px-3.5 py-1 text-xs font-medium ${
                hud.saveToast.isError
                  ? 'border-rose-400/50 text-rose-100'
                  : 'border-emerald-400/45 text-emerald-100'
              }`}
              style={{
                backgroundColor: hud.saveToast.isError
                  ? 'rgba(56, 14, 24, 0.9)'
                  : 'rgba(10, 32, 24, 0.88)',
              }}
            >
              {hud.saveToast.text}
            </div>
          )}

          {hud.riftBanner && (
            <div
              className="rounded-md border border-violet-300/40 px-3.5 py-1 text-xs font-medium text-violet-100"
              style={{ backgroundColor: 'rgba(28, 16, 48, 0.86)' }}
            >
              {hud.riftBanner}
            </div>
          )}

          {hud.mission.bossStatus && (
            <div
              className="min-w-[320px] rounded-lg border px-4 py-2.5 text-xs shadow-xl"
              style={{
                backgroundColor: 'rgba(16, 12, 22, 0.88)',
                borderColor: hud.mission.bossStatus.shielded
                  ? '#fbbf24'
                  : hud.mission.bossStatus.resonanceActive
                    ? '#38bdf8'
                    : 'rgba(245, 158, 11, 0.45)',
              }}
            >
              <div className="flex items-center justify-between gap-4">
                <span className="font-display font-bold tracking-wide text-amber-200">
                  {hud.mission.bossStatus.name}
                </span>
                <span className="font-mono-data text-[11px] text-slate-200">
                  Phase {hud.mission.bossStatus.phase}/3 · {hud.mission.bossStatus.hp}/{hud.mission.bossStatus.maxHp}
                </span>
              </div>
              <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-sm bg-white/15">
                <div
                  className="h-full transition-transform duration-100"
                  style={{
                    width: '100%',
                    transformOrigin: 'left center',
                    transform: `scaleX(${Math.max(0, hud.mission.bossStatus.hp / Math.max(1, hud.mission.bossStatus.maxHp))})`,
                    backgroundColor: hud.mission.bossStatus.shielded ? '#fbbf24' : '#f97316',
                  }}
                />
              </div>
              {hud.mission.bossStatus.shielded && (
                <div className="mt-1 text-[10px] font-bold tracking-wider text-amber-300 uppercase">
                  Temporal Aegis Active — Use Slow Time (1) or Rewind (2)!
                </div>
              )}
              {!hud.mission.bossStatus.shielded && hud.mission.bossStatus.resonanceActive && (
                <div className="mt-1 text-[10px] font-bold tracking-wider text-sky-300 uppercase">
                  Hero Resonance Active — +50% Damage!
                </div>
              )}
              {!hud.mission.bossStatus.shielded &&
                !hud.mission.bossStatus.resonanceActive &&
                hud.mission.bossStatus.phase === 3 && (
                  <div className="mt-1 text-[10px] font-bold tracking-wider text-cyan-200 uppercase">
                    Switch Heroes (F1–F3 / R) for Resonance Burst!
                  </div>
                )}
            </div>
          )}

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

        {/* Top-right: Audio, Pause, and Circular Minimap */}
        <div className="pointer-events-auto flex flex-col items-end gap-2.5">
          <div className="flex items-center gap-2">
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

          <div className="hidden sm:block">
            <Minimap
              worldX={hud.worldX}
              worldZ={hud.worldZ}
              headingDeg={hud.headingDeg}
              realm={hud.inPhaseRealm ? 'phase' : 'normal'}
              markers={hud.mission.markers}
              enemies={hud.enemyDots}
              onOpenWorldMap={onOpenWorldMap}
            />
          </div>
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
              <span><strong className="font-semibold text-white">1</strong> Slow</span>
              <span><strong className="font-semibold text-white">2</strong> Rewind</span>
              <span><strong className="font-semibold text-white">3</strong> Phase</span>
              <span><strong className="font-semibold text-white">4</strong> {hud.powers[3]?.name ?? 'Power'}</span>
              <span><strong className="font-semibold text-white">F1–F3 / R</strong> Hero</span>
              <span><strong className="font-semibold text-white">LMB</strong> Melee</span>
              <span><strong className="font-semibold text-white">RMB / E</strong> Blast</span>
              <span><strong className="font-semibold text-white">Q</strong> Dodge</span>
              <span><strong className="font-semibold text-white">F</strong> Flight</span>
              <span><strong className="font-semibold text-white">M</strong> Map</span>
            </div>
          )}
        </div>

        {/* Bottom-right: Data-driven Dimensional Power Bar */}
        <div className="flex items-end gap-2">
          {hud.powers.map((power) => (
            <PowerSlot key={power.id} power={power} heroAccentHex={hud.heroAccentHex} />
          ))}
        </div>
      </div>

      {/* Skippable Story Dialogue Box */}
      {hud.mission.dialogue && !hud.worldMapOpen && (
        <DialogueBox
          speaker={hud.mission.dialogue.speaker}
          role={hud.mission.dialogue.role}
          color={hud.mission.dialogue.color}
          text={hud.mission.dialogue.text}
          remaining={hud.mission.dialogue.remaining}
          onAdvance={onAdvanceDialogue}
          onSkip={onSkipDialogue}
        />
      )}
    </div>
  );
}

function PowerSlot({ power, heroAccentHex }: { power: PowerHudState; heroAccentHex: string }) {
  const cdPct =
    power.cooldownMax > 0
      ? Math.max(0, Math.min(1, power.cooldownRemaining / power.cooldownMax))
      : 0;

  const isSignature =
    power.icon === 'echo' || power.icon === 'gravity' || power.icon === 'probability';

  const Icon =
    power.icon === 'clock'
      ? Clock
      : power.icon === 'rewind'
        ? RotateCcw
        : power.icon === 'echo'
          ? Copy
          : power.icon === 'gravity'
            ? Orbit
            : power.icon === 'probability'
              ? GitBranch
              : Sparkles;

  const borderColor = power.active
    ? power.icon === 'phase'
      ? 'rgba(192,132,252,0.85)'
      : isSignature
        ? heroAccentHex
        : 'rgba(103,232,249,0.85)'
    : power.ready
      ? isSignature
        ? `${heroAccentHex}88`
        : 'rgba(255,255,255,0.22)'
      : 'rgba(255,255,255,0.08)';

  return (
    <div
      className="relative flex h-14 w-14 flex-col items-center justify-center overflow-hidden rounded-lg border text-slate-100"
      style={{
        backgroundColor: power.active ? 'rgba(20, 32, 54, 0.9)' : 'rgba(8, 14, 24, 0.78)',
        borderColor,
      }}
      title={`${power.name} (${power.energyCost} Energy)`}
    >
      {/* Cooldown sweep curtain */}
      {cdPct > 0.005 && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0"
          style={{
            height: `${cdPct * 100}%`,
            backgroundColor: 'rgba(2, 6, 23, 0.72)',
          }}
        />
      )}

      <span
        className="font-mono-data absolute top-1 left-1.5 text-[10px] font-semibold"
        style={{ color: isSignature ? heroAccentHex : '#7dd3fc' }}
      >
        {power.keyLabel}
      </span>
      <span className="font-mono-data absolute top-1 right-1.5 text-[9px] text-slate-400">
        {power.energyCost}
      </span>

      <Icon
        className={`relative z-10 h-5 w-5 ${
          power.active
            ? power.icon === 'phase'
              ? 'text-violet-300'
              : 'text-white'
            : power.ready
              ? 'text-white'
              : 'text-slate-500'
        }`}
        style={isSignature && power.ready ? { color: heroAccentHex } : undefined}
      />

      <span className="font-mono-data relative z-10 mt-0.5 text-[9px] text-slate-200">
        {power.cooldownRemaining > 0.05 && !power.active
          ? `${power.cooldownRemaining.toFixed(1)}s`
          : power.statusText ?? power.name.split(' ')[0]}
      </span>
    </div>
  );
}
