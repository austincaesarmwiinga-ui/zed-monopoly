import React, { useEffect, useRef, useState } from 'react';
import { soundManager } from '../utils/sound';

export interface DiePose {
  x: number;
  y: number;
  z: number; // height above tabletop in px
  rx: number;
  ry: number;
  rz: number;
}

export interface DiceThrowVector {
  releaseX: number;
  releaseY: number;
  vx: number;
  vy: number;
  shakeEnergy: number;
  initialPoses?: [DiePose, DiePose];
}

interface Dice3DProps {
  values: [number, number];
  phase: 'rolling' | 'settled';
  speedMultiplier?: number;
  rollKey: number;
  throwVector?: DiceThrowVector | null;
  /** 1 = Double, 2 = Second Double!, 3 = Third Double · Jail! */
  doublesStreak?: number;
  /** Optional roller name shown under the popped dice (great for opponents & bots) */
  rollerName?: string;
}

const PIP_LAYOUT: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

/**
 * Exact final X/Y rotations so face `value` points straight at the viewer.
 *  1 = front  (rotateY 0)
 *  6 = back   (rotateY 180)
 *  3 = right  (rotateY 90)  -> to face front: rotateY(-90)
 *  4 = left   (rotateY -90) -> to face front: rotateY(90)
 *  2 = top    (rotateX 90)  -> to face front: rotateX(-90)
 *  5 = bottom (rotateX -90) -> to face front: rotateX(90)
 */
const TARGET_ROTATION: Record<number, { x: number; y: number }> = {
  1: { x: 0, y: 0 },
  2: { x: -90, y: 0 },
  3: { x: 0, y: -90 },
  4: { x: 0, y: 90 },
  5: { x: 90, y: 0 },
  6: { x: 180, y: 0 },
};

interface DieDomRefs {
  wrap: HTMLDivElement | null;
  shadow: HTMLDivElement | null;
  lift: HTMLDivElement | null;
  cube: HTMLDivElement | null;
}

/**
 * Direct-DOM GPU transform updater — zero React state updates and zero filter repaints per frame.
 */
function applyDiePoseToDom(
  refs: DieDomRefs,
  pose: DiePose,
  popped: boolean,
  dieIndex: 0 | 1,
  targetValue?: number,
): void {
  const { wrap, shadow, lift, cube } = refs;
  if (!wrap || !shadow || !lift || !cube) return;

  const target = targetValue ? (TARGET_ROTATION[targetValue] ?? TARGET_ROTATION[1]) : null;
  const finalX = popped ? (dieIndex === 0 ? -46 : 46) : pose.x;
  const finalY = popped ? -8 : pose.y;
  const finalZ = popped ? 28 : pose.z;
  const finalScale = popped ? 1.38 : 1 + Math.min(1, finalZ / 135) * 0.25;
  const finalRx = popped && target ? target.x : pose.rx;
  const finalRy = popped && target ? target.y : pose.ry;
  const finalRz = popped ? 0 : pose.rz;

  const heightNorm = Math.min(1, Math.max(0, finalZ) / 135);
  const shadowScaleX = popped ? 1.16 : 1.04 + heightNorm * 0.22;
  const shadowScaleY = popped ? 1.02 : 0.92 + heightNorm * 0.14;
  const shadowOpacity = popped ? 0.34 : 0.56 - heightNorm * 0.3;

  const trans = popped
    ? 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease-out'
    : 'none';

  wrap.style.transition = trans;
  wrap.style.transform = `translate3d(calc(-50% + ${finalX.toFixed(2)}px), calc(-50% + ${finalY.toFixed(2)}px), 0)`;

  shadow.style.transition = trans;
  shadow.style.opacity = shadowOpacity.toFixed(3);
  shadow.style.transform = `translate3d(calc(-50% + ${(4 + heightNorm * 14).toFixed(2)}px), calc(-50% + ${(popped ? 26 : 8 + heightNorm * 22).toFixed(2)}px), 0) scale(${shadowScaleX.toFixed(3)}, ${shadowScaleY.toFixed(3)})`;

  lift.style.transition = trans;
  lift.style.transform = `translate3d(0, ${(-finalZ * 0.62).toFixed(2)}px, 0) scale(${finalScale.toFixed(3)})`;

  cube.style.transition = trans;
  cube.style.transform = `rotateX(${finalRx.toFixed(2)}deg) rotateY(${finalRy.toFixed(2)}deg) rotateZ(${finalRz.toFixed(2)}deg)`;
}

const DieFace: React.FC<{ value: number; transform: string }> = React.memo(({ value, transform }) => {
  const pips = PIP_LAYOUT[value];
  const isOne = value === 1;
  return (
    <div
      className="die3d-face grid grid-cols-3 grid-rows-3 place-items-center p-[18%]"
      style={{ transform }}
    >
      {Array.from({ length: 9 }).map((_, idx) => (
        <span
          key={idx}
          className={`rounded-full ${
            pips.includes(idx)
              ? isOne
                ? 'w-3 h-3 sm:w-3.5 sm:h-3.5 die3d-pip-copper'
                : 'w-2 h-2 sm:w-2.5 sm:h-2.5 die3d-pip'
              : 'w-2 h-2 bg-transparent'
          }`}
        />
      ))}
    </div>
  );
});

const PhysicalDieCube = React.memo<{
  refsObj: DieDomRefs;
}>(({ refsObj }) => {
  const half = 'calc(var(--die-size) / 2)';

  return (
    <div
      ref={(el) => {
        refsObj.wrap = el;
      }}
      className="absolute left-1/2 top-1/2 pointer-events-none will-change-transform"
    >
      {/* Pre-feathered grounded contact shadow — GPU scale/opacity only, zero blur repaints */}
      <div
        ref={(el) => {
          refsObj.shadow = el;
        }}
        className="absolute left-1/2 top-1/2 pointer-events-none rounded-full will-change-[transform,opacity]"
        style={{
          width: 'calc(var(--die-size) * 1.48)',
          height: 'calc(var(--die-size) * 1.24)',
          background:
            'radial-gradient(ellipse at center, rgba(18, 10, 5, 0.72) 0%, rgba(18, 10, 5, 0.42) 34%, rgba(18, 10, 5, 0.14) 60%, rgba(18, 10, 5, 0) 80%)',
        }}
      />

      {/* Lifted 3D cube */}
      <div
        ref={(el) => {
          refsObj.lift = el;
        }}
        className="will-change-transform"
        style={{ perspective: '920px' }}
      >
        <div
          ref={(el) => {
            refsObj.cube = el;
          }}
          className="die3d-cube will-change-transform"
        >
          <DieFace value={1} transform={`translateZ(${half})`} />
          <DieFace value={6} transform={`rotateY(180deg) translateZ(${half})`} />
          <DieFace value={3} transform={`rotateY(90deg) translateZ(${half})`} />
          <DieFace value={4} transform={`rotateY(-90deg) translateZ(${half})`} />
          <DieFace value={2} transform={`rotateX(90deg) translateZ(${half})`} />
          <DieFace value={5} transform={`rotateX(-90deg) translateZ(${half})`} />
        </div>
      </div>
    </div>
  );
});

/**
 * Silky 60fps Direct-DOM Grab, Shake & Flick Ready Stage on the center linen mat.
 * Uses spring-damper hand tracking with zero React re-renders per frame and
 * hands off exact 3D position/orientation/momentum seamlessly into Dice3D.
 */
export const InteractiveDiceReady: React.FC<{
  lastDice: [number, number];
  onThrow: (vector: DiceThrowVector) => void;
}> = ({ lastDice, onThrow }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const grabbingRef = useRef(false);
  const samplesRef = useRef<Array<{ x: number; y: number; t: number }>>([]);
  const lastRattleAtRef = useRef(0);
  const totalMoveRef = useRef(0);
  const pointerTargetRef = useRef({ x: 0, y: 0 });
  const smoothedSpeedRef = useRef(0);

  const [isGrabbing, setIsGrabbing] = useState(false);

  const die0Refs = useRef<DieDomRefs>({ wrap: null, shadow: null, lift: null, cube: null });
  const die1Refs = useRef<DieDomRefs>({ wrap: null, shadow: null, lift: null, cube: null });

  const r0Init = TARGET_ROTATION[lastDice[0]] ?? TARGET_ROTATION[1];
  const r1Init = TARGET_ROTATION[lastDice[1]] ?? TARGET_ROTATION[5];

  const livePosesRef = useRef<[DiePose, DiePose]>([
    { x: -30, y: 2, z: 0, rx: r0Init.x - 10, ry: r0Init.y + 12, rz: -8 },
    { x: 30, y: 6, z: 0, rx: r1Init.x + 8, ry: r1Init.y - 14, rz: 10 },
  ]);
  const dieVelRef = useRef<[{ vx: number; vy: number }, { vx: number; vy: number }]>([
    { vx: 0, vy: 0 },
    { vx: 0, vy: 0 },
  ]);

  // Keep resting faces synced when lastDice changes (while not grabbing)
  useEffect(() => {
    if (grabbingRef.current) return;
    const r0 = TARGET_ROTATION[lastDice[0]] ?? TARGET_ROTATION[1];
    const r1 = TARGET_ROTATION[lastDice[1]] ?? TARGET_ROTATION[5];
    livePosesRef.current = [
      { x: -30, y: 2, z: 0, rx: r0.x - 10, ry: r0.y + 12, rz: -8 },
      { x: 30, y: 6, z: 0, rx: r1.x + 8, ry: r1.y - 14, rz: 10 },
    ];
    applyDiePoseToDom(die0Refs.current, livePosesRef.current[0], false, 0);
    applyDiePoseToDom(die1Refs.current, livePosesRef.current[1], false, 1);
  }, [lastDice[0], lastDice[1]]);

  // Dedicated 60fps spring-follow loop (runs smoothly while grabbing, gentle idle settle otherwise)
  useEffect(() => {
    let rafId = 0;
    let prevTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - prevTime) / 1000));
      prevTime = now;

      const poses = livePosesRef.current;
      const vels = dieVelRef.current;

      if (grabbingRef.current) {
        const tx = pointerTargetRef.current.x;
        const ty = pointerTargetRef.current.y;
        const spd = smoothedSpeedRef.current;
        smoothedSpeedRef.current *= Math.pow(0.04, dt);

        // Soft organic hand-orbit offset scaled smoothly by movement speed
        const orbit = Math.min(9, spd * 0.012);
        const targets = [
          {
            x: tx - 21 - Math.sin(now * 0.014) * orbit,
            y: ty - 5 + Math.cos(now * 0.016) * orbit,
            z: 70 + Math.min(28, spd * 0.035),
          },
          {
            x: tx + 21 + Math.cos(now * 0.015) * orbit,
            y: ty + 6 - Math.sin(now * 0.013) * orbit,
            z: 78 + Math.min(28, spd * 0.035),
          },
        ];

        // Critically-damped smooth spring follow (zero choppiness!)
        const followRate = 1 - Math.exp(-24 * dt);
        const liftRate = 1 - Math.exp(-16 * dt);

        for (let i = 0; i < 2; i++) {
          const p = poses[i];
          const t = targets[i];
          const prevX = p.x;
          const prevY = p.y;
          p.x += (t.x - p.x) * followRate;
          p.y += (t.y - p.y) * followRate;
          p.z += (t.z - p.z) * liftRate;

          const dx = p.x - prevX;
          const dy = p.y - prevY;
          vels[i].vx = dx / dt;
          vels[i].vy = dy / dt;

          const stepDist = Math.hypot(dx, dy);
          const dirSign = i === 0 ? 1 : -1;
          // Continuous smooth tumbling in hand driven by smoothed motion + gentle idle swirl
          p.rx += (-dy * 2.9 + stepDist * 0.85 * dirSign) + dt * 26 * dirSign;
          p.ry += (dx * 2.9 - stepDist * 0.7 * dirSign) + dt * 22 * -dirSign;
          p.rz += (dx - dy * dirSign) * 1.1;
        }
      } else {
        // Subtle floating breathing settle on tabletop while waiting for grab
        const breath = Math.sin(now * 0.0022) * 1.6;
        const r0 = TARGET_ROTATION[lastDice[0]] ?? TARGET_ROTATION[1];
        const r1 = TARGET_ROTATION[lastDice[1]] ?? TARGET_ROTATION[5];
        const restPoses: [DiePose, DiePose] = [
          { x: -30, y: 2, z: Math.max(0, breath), rx: r0.x - 10 + breath * 1.2, ry: r0.y + 12, rz: -8 },
          { x: 30, y: 6, z: Math.max(0, -breath), rx: r1.x + 8, ry: r1.y - 14 + breath * 1.2, rz: 10 },
        ];
        const ease = 1 - Math.exp(-10 * dt);
        for (let i = 0; i < 2; i++) {
          poses[i].x += (restPoses[i].x - poses[i].x) * ease;
          poses[i].y += (restPoses[i].y - poses[i].y) * ease;
          poses[i].z += (restPoses[i].z - poses[i].z) * ease;
          poses[i].rx += (restPoses[i].rx - poses[i].rx) * ease;
          poses[i].ry += (restPoses[i].ry - poses[i].ry) * ease;
          poses[i].rz += (restPoses[i].rz - poses[i].rz) * ease;
        }
      }

      applyDiePoseToDom(die0Refs.current, poses[0], false, 0);
      applyDiePoseToDom(die1Refs.current, poses[1], false, 1);

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [lastDice[0], lastDice[1]]);

  const getLocalCoords = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxX = Math.max(66, rect.width * 0.4);
    const maxY = Math.max(52, rect.height * 0.36);
    return {
      x: Math.max(-maxX, Math.min(maxX, clientX - cx)),
      y: Math.max(-maxY, Math.min(maxY, clientY - cy)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    soundManager.unlock();
    e.currentTarget.setPointerCapture(e.pointerId);
    grabbingRef.current = true;
    setIsGrabbing(true);
    totalMoveRef.current = 0;
    smoothedSpeedRef.current = 120;

    const pt = getLocalCoords(e.clientX, e.clientY);
    pointerTargetRef.current = pt;
    const now = performance.now();
    samplesRef.current = [{ x: pt.x, y: pt.y, t: now }];
    soundManager.playDiceRattle(0.42);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!grabbingRef.current) return;
    e.stopPropagation();

    const pt = getLocalCoords(e.clientX, e.clientY);
    pointerTargetRef.current = pt;
    const now = performance.now();
    const samples = samplesRef.current;
    const last = samples[samples.length - 1] ?? { x: pt.x, y: pt.y, t: now };
    const dx = pt.x - last.x;
    const dy = pt.y - last.y;
    const dist = Math.hypot(dx, dy);
    const dtSec = Math.max(0.008, (now - last.t) / 1000);
    const instSpeed = dist / dtSec;
    smoothedSpeedRef.current = smoothedSpeedRef.current * 0.55 + Math.min(1200, instSpeed) * 0.45;
    totalMoveRef.current += dist;

    samples.push({ x: pt.x, y: pt.y, t: now });
    while (samples.length > 2 && now - samples[0].t > 110) {
      samples.shift();
    }

    if (dist > 10 && now - lastRattleAtRef.current > 155) {
      const intensity = Math.min(0.8, dist / 34);
      soundManager.playDiceRattle(intensity);
      lastRattleAtRef.current = now;
    }
  };

  const finishThrow = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!grabbingRef.current) return;
    e.stopPropagation();
    grabbingRef.current = false;
    setIsGrabbing(false);

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const samples = samplesRef.current;
    const first = samples[0];
    const last = samples[samples.length - 1];
    const dtSec = first && last ? Math.max(0.016, (last.t - first.t) / 1000) : 0.05;

    let vx = first && last ? (last.x - first.x) / dtSec : 0;
    let vy = first && last ? (last.y - first.y) / dtSec : 0;
    const speed = Math.hypot(vx, vy);

    if (speed < 140) {
      const angle = (Math.random() - 0.5) * 1.4;
      const dir = Math.random() > 0.5 ? 1 : -1;
      vx = dir * Math.cos(angle) * 340;
      vy = Math.sin(angle) * 240;
    } else {
      const maxSpeed = 1180;
      if (speed > maxSpeed) {
        vx = (vx / speed) * maxSpeed;
        vy = (vy / speed) * maxSpeed;
      }
    }

    const shakeEnergy = Math.min(1, totalMoveRef.current / 220);
    const snapshotPoses: [DiePose, DiePose] = [
      { ...livePosesRef.current[0] },
      { ...livePosesRef.current[1] },
    ];

    onThrow({
      releaseX: last?.x ?? 0,
      releaseY: last?.y ?? 0,
      vx,
      vy,
      shakeEnergy,
      initialPoses: snapshotPoses,
    });
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishThrow}
      onPointerCancel={finishThrow}
      className={`absolute inset-[12%] z-35 flex flex-col items-center justify-center touch-none select-none rounded-2xl transition-colors ${
        isGrabbing ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      title="Drag & flick to roll dice, or tap"
    >
      <div className="relative w-52 h-32 sm:w-64 sm:h-40 pointer-events-none">
        <PhysicalDieCube refsObj={die0Refs.current} />
        <PhysicalDieCube refsObj={die1Refs.current} />
      </div>

      {!isGrabbing && (
        <div className="mt-1 px-3 py-1 rounded-full bg-[#201610]/88 text-[#e8d9c8] border border-[#c87d44]/45 text-[10px] sm:text-xs font-medium tracking-wide shadow-md pointer-events-none">
          Grab &amp; flick dice · or tap
        </div>
      )}
    </div>
  );
};

/**
 * Silky 60fps direct-DOM physics-driven 3D ivory dice tumbled directly on the board center.
 * Seamless handoff from InteractiveDiceReady (zero snap on release), realistic bounces,
 * wall rebounds, and clean post-roll 1.38x face-on pop.
 */
export const Dice3D: React.FC<Dice3DProps> = ({
  values,
  phase,
  speedMultiplier = 1,
  rollKey,
  throwVector,
  doublesStreak,
  rollerName,
}) => {
  const die0Refs = useRef<DieDomRefs>({ wrap: null, shadow: null, lift: null, cube: null });
  const die1Refs = useRef<DieDomRefs>({ wrap: null, shadow: null, lift: null, cube: null });
  const finalPosesRef = useRef<[DiePose, DiePose]>([
    { x: -36, y: 2, z: 0, rx: 0, ry: 0, rz: -6 },
    { x: 36, y: -4, z: 0, rx: 0, ry: 0, rz: 8 },
  ]);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const durationSec = 1.18 / speedMultiplier;
    const fromLeft = rollKey % 2 === 0;
    const defaultDir = fromLeft ? 1 : -1;
    const hasFlick = Boolean(throwVector);
    const wallX = 90;
    const wallY = 62;

    const phys = [0, 1].map((idx) => {
      const target = TARGET_ROTATION[values[idx]] ?? TARGET_ROTATION[1];
      const energyBoost = throwVector ? Math.round(throwVector.shakeEnergy * 2) : 0;
      const endRz = (Math.random() - 0.5) * 20;

      if (hasFlick && throwVector) {
        const initPose = throwVector.initialPoses?.[idx];
        const spreadAngle = idx === 0 ? -0.14 : 0.14;
        const cos = Math.cos(spreadAngle);
        const sin = Math.sin(spreadAngle);
        const rawVx = throwVector.vx * 0.48 * speedMultiplier;
        const rawVy = throwVector.vy * 0.48 * speedMultiplier;
        const vx = rawVx * cos - rawVy * sin + (idx === 0 ? -24 : 24);
        const vy = rawVx * sin + rawVy * cos + (idx === 0 ? -14 : 14);

        const startRx = initPose ? initPose.rx : target.x - 720;
        const startRy = initPose ? initPose.ry : target.y - 720;
        const startRz = initPose ? initPose.rz : endRz + (idx === 0 ? -180 : 200);

        // Pick a nearby target equivalent modulo 360 so spin travels forward naturally in flick direction!
        const spinDirX = vy >= 0 ? -1 : 1;
        const spinDirY = vx >= 0 ? 1 : -1;
        const spinsX = (2 + energyBoost) * 360 * spinDirX;
        const spinsY = (2 + energyBoost) * 360 * spinDirY;
        const targetRx =
          target.x + Math.round((startRx + spinsX - target.x) / 360) * 360;
        const targetRy =
          target.y + Math.round((startRy + spinsY - target.y) / 360) * 360;

        return {
          x: initPose ? initPose.x : throwVector.releaseX + (idx === 0 ? -20 : 20),
          y: initPose ? initPose.y : throwVector.releaseY + (idx === 0 ? -5 : 6),
          vx,
          vy,
          z: initPose ? Math.max(48, initPose.z) : 82 + idx * 14 + throwVector.shakeEnergy * 28,
          vz: 115 + throwVector.shakeEnergy * 110 + Math.random() * 40,
          lastImpactAt: -1,
          lastWallImpactAt: -1,
          startRx,
          startRy,
          startRz,
          targetRx,
          targetRy,
          targetRz: endRz,
          endX: 0,
          endY: 0,
          startX: 0,
          startY: 0,
        };
      }

      // Button-roll or bot natural tabletop throw
      const spinCountX = idx === 0 ? 2 : 3;
      const spinCountY = idx === 0 ? 3 : 2;
      const extraSpinsX = spinCountX * 360 * (Math.random() > 0.5 ? 1 : -1);
      const extraSpinsY = spinCountY * 360 * (Math.random() > 0.5 ? 1 : -1);
      const endX = (idx === 0 ? -36 : 36) + (Math.random() - 0.5) * 10;
      const endY = (idx === 0 ? -3 : 5) + (Math.random() - 0.5) * 16;
      const startX = endX - defaultDir * (74 + idx * 12 + Math.random() * 22);
      const startY = endY - (48 - idx * 10 + Math.random() * 18);

      return {
        x: startX,
        y: startY,
        vx: 0,
        vy: 0,
        z: 118 + idx * 18 + Math.random() * 14,
        vz: 115 + Math.random() * 50,
        lastImpactAt: -1,
        lastWallImpactAt: -1,
        startRx: target.x - extraSpinsX + (Math.random() - 0.5) * 70,
        startRy: target.y - extraSpinsY + (Math.random() - 0.5) * 70,
        startRz: endRz + (idx === 0 ? -150 : 180),
        targetRx: target.x,
        targetRy: target.y,
        targetRz: endRz,
        endX,
        endY,
        startX,
        startY,
      };
    });

    const gravity = -1950 * speedMultiplier * speedMultiplier;
    const restitution = 0.52;
    let startTime: number | null = null;
    let prevTime: number | null = null;

    const tick = (nowMs: number) => {
      if (startTime === null) {
        startTime = nowMs;
        prevTime = nowMs;
      }
      const elapsedSec = (nowMs - startTime) / 1000;
      const dt = Math.min(0.032, Math.max(0.001, (nowMs - (prevTime ?? nowMs)) / 1000));
      prevTime = nowMs;

      const u = Math.min(1, elapsedSec / durationSec);
      const easeOut = 1 - Math.pow(1 - u, 3);
      const spinEase = 1 - Math.pow(1 - u, 2.75);

      const nextPoses: [DiePose, DiePose] = [0, 1].map((idx) => {
        const p = phys[idx];

        if (u < 0.95) {
          p.vz += gravity * dt;
          p.z += p.vz * dt;

          if (p.z <= 0) {
            p.z = 0;
            const impactSpeed = Math.abs(p.vz);
            if (impactSpeed > 115 && elapsedSec - p.lastImpactAt > 0.09) {
              const intensity = Math.min(1, impactSpeed / 780);
              soundManager.playDiceImpact(intensity, idx);
              p.lastImpactAt = elapsedSec;
            }
            p.vz = Math.abs(p.vz) * restitution;
            p.vx *= 0.72;
            p.vy *= 0.72;
            if (p.vz < 70) {
              p.vz = 0;
            }
          }
        } else {
          p.z = 0;
          p.vz = 0;
        }

        let x: number;
        let y: number;
        if (hasFlick) {
          const drag = Math.pow(0.16, dt * speedMultiplier);
          p.vx *= drag;
          p.vy *= drag;
          p.x += p.vx * dt;
          p.y += p.vy * dt;

          if (p.x > wallX) {
            p.x = wallX;
            const hitSpd = Math.abs(p.vx);
            p.vx = -hitSpd * 0.65;
            if (hitSpd > 70 && elapsedSec - p.lastWallImpactAt > 0.12) {
              soundManager.playDiceImpact(Math.min(0.6, hitSpd / 700), idx);
              p.lastWallImpactAt = elapsedSec;
            }
          } else if (p.x < -wallX) {
            p.x = -wallX;
            const hitSpd = Math.abs(p.vx);
            p.vx = hitSpd * 0.65;
            if (hitSpd > 70 && elapsedSec - p.lastWallImpactAt > 0.12) {
              soundManager.playDiceImpact(Math.min(0.6, hitSpd / 700), idx);
              p.lastWallImpactAt = elapsedSec;
            }
          }

          if (p.y > wallY) {
            p.y = wallY;
            const hitSpd = Math.abs(p.vy);
            p.vy = -hitSpd * 0.65;
            if (hitSpd > 70 && elapsedSec - p.lastWallImpactAt > 0.12) {
              soundManager.playDiceImpact(Math.min(0.6, hitSpd / 700), idx);
              p.lastWallImpactAt = elapsedSec;
            }
          } else if (p.y < -wallY) {
            p.y = -wallY;
            const hitSpd = Math.abs(p.vy);
            p.vy = hitSpd * 0.65;
            if (hitSpd > 70 && elapsedSec - p.lastWallImpactAt > 0.12) {
              soundManager.playDiceImpact(Math.min(0.6, hitSpd / 700), idx);
              p.lastWallImpactAt = elapsedSec;
            }
          }

          x = p.x;
          y = p.y;
        } else {
          x = p.startX + (p.endX - p.startX) * easeOut;
          y = p.startY + (p.endY - p.startY) * easeOut;
        }

        const rx = p.startRx + (p.targetRx - p.startRx) * spinEase;
        const ry = p.startRy + (p.targetRy - p.startRy) * spinEase;
        const rz = p.startRz + (p.targetRz - p.startRz) * spinEase;

        return { x, y, z: p.z, rx, ry, rz };
      }) as [DiePose, DiePose];

      // Gentle die-to-die elastic separation
      if (hasFlick) {
        const dx = nextPoses[1].x - nextPoses[0].x;
        const dy = nextPoses[1].y - nextPoses[0].y;
        const dist = Math.hypot(dx, dy);
        const minSep = 54;
        if (dist > 0.1 && dist < minSep) {
          const push = (minSep - dist) * 0.35;
          const nx = dx / dist;
          const ny = dy / dist;
          phys[0].x -= nx * push;
          phys[0].y -= ny * push;
          phys[1].x += nx * push;
          phys[1].y += ny * push;
          nextPoses[0].x = phys[0].x;
          nextPoses[0].y = phys[0].y;
          nextPoses[1].x = phys[1].x;
          nextPoses[1].y = phys[1].y;
        }
      }

      finalPosesRef.current = nextPoses;
      applyDiePoseToDom(die0Refs.current, nextPoses[0], false, 0, values[0]);
      applyDiePoseToDom(die1Refs.current, nextPoses[1], false, 1, values[1]);

      if (u < 1) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [rollKey, values[0], values[1], speedMultiplier, throwVector]);

  // Apply crisp post-roll face-on lift when settled
  useEffect(() => {
    if (phase === 'settled') {
      applyDiePoseToDom(die0Refs.current, finalPosesRef.current[0], true, 0, values[0]);
      applyDiePoseToDom(die1Refs.current, finalPosesRef.current[1], true, 1, values[1]);
    }
  }, [phase, values[0], values[1]]);

  const isDoubles = values[0] === values[1];
  const total = values[0] + values[1];
  const isPopped = phase === 'settled';
  const streak = doublesStreak ?? (isDoubles ? 1 : 0);
  const doublesLabel =
    streak >= 3 ? 'Third Double · Jail!' : streak === 2 ? 'Second Double!' : 'Double';
  const doublesBadgeClass =
    streak >= 3
      ? 'bg-[#4f1614]/96 text-[#ffd3ce] border-[#e05248]'
      : streak === 2
        ? 'bg-[#3d230d]/96 text-[#ffd594] border-[#e69a3c]'
        : 'bg-[#241912]/95 text-[#f4c686] border-[#c87d44]';

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center z-40 pointer-events-none">
      <div className="relative w-52 h-32 sm:w-64 sm:h-40">
        <PhysicalDieCube refsObj={die0Refs.current} />
        <PhysicalDieCube refsObj={die1Refs.current} />
      </div>

      {isPopped && (isDoubles || rollerName) && (
        <div
          className={`mt-1 px-4 py-1 rounded-md border font-display text-sm sm:text-base font-semibold tracking-wide shadow-[0_8px_20px_rgba(0,0,0,0.55)] animate-roll-badge ${
            isDoubles ? doublesBadgeClass : 'bg-[#241912]/95 text-[#f5efe6] border-[#c87d44]/65'
          }`}
        >
          {isDoubles
            ? rollerName
              ? `${rollerName} · ${doublesLabel}`
              : doublesLabel
            : `${rollerName} rolled ${total}`}
        </div>
      )}
    </div>
  );
};
