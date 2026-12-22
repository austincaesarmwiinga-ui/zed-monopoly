import React, { useEffect, useRef, useState } from 'react';
import { soundManager } from '../utils/sound';

export interface DiceThrowVector {
  releaseX: number;
  releaseY: number;
  vx: number;
  vy: number;
  shakeEnergy: number;
}

interface Dice3DProps {
  values: [number, number];
  phase: 'rolling' | 'settled';
  speedMultiplier?: number;
  rollKey: number;
  throwVector?: DiceThrowVector | null;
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

interface DiePose {
  x: number;
  y: number;
  z: number; // height above tabletop in px
  rx: number;
  ry: number;
  rz: number;
}

const DieFace: React.FC<{ value: number; transform: string }> = ({ value, transform }) => {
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
};

const PhysicalDieCube: React.FC<{
  pose: DiePose;
  popped: boolean;
  dieIndex: 0 | 1;
  targetValue?: number;
}> = ({ pose, popped, dieIndex, targetValue }) => {
  const half = 'calc(var(--die-size) / 2)';
  const target = targetValue ? (TARGET_ROTATION[targetValue] ?? TARGET_ROTATION[1]) : null;

  // When popped after landing, lift cleanly toward camera, straighten face-on, and enlarge ~1.38x
  const finalX = popped ? (dieIndex === 0 ? -46 : 46) : pose.x;
  const finalY = popped ? -8 : pose.y;
  const finalZ = popped ? 26 : pose.z;
  const finalScale = popped ? 1.38 : 1 + Math.min(1, pose.z / 130) * 0.24;
  const finalRx = popped && target ? target.x : pose.rx;
  const finalRy = popped && target ? target.y : pose.ry;
  const finalRz = popped ? 0 : pose.rz;

  const heightNorm = Math.min(1, finalZ / 130);
  const shadowScale = popped ? 1.12 : 1 - heightNorm * 0.42;
  const shadowOpacity = popped ? 0.34 : 0.5 - heightNorm * 0.28;
  const shadowBlur = popped ? 11 : 4 + heightNorm * 9;
  const popTransition = popped
    ? 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease-out'
    : 'none';

  return (
    <div
      className="absolute left-1/2 top-1/2 pointer-events-none"
      style={{
        transform: `translate3d(calc(-50% + ${finalX.toFixed(1)}px), calc(-50% + ${finalY.toFixed(1)}px), 0)`,
        transition: popTransition,
      }}
    >
      {/* Dynamic grounded contact shadow reacting continuously to height */}
      <div
        className="absolute left-1/2 top-1/2 pointer-events-none rounded-full"
        style={{
          width: 'calc(var(--die-size) * 1.08)',
          height: 'calc(var(--die-size) * 0.88)',
          background:
            'radial-gradient(ellipse at center, rgba(22, 13, 7, 0.72) 0%, rgba(22, 13, 7, 0.25) 55%, rgba(22, 13, 7, 0) 78%)',
          transform: `translate3d(calc(-50% + ${(4 + heightNorm * 14).toFixed(1)}px), calc(-50% + ${(popped ? 24 : 7 + heightNorm * 22).toFixed(1)}px), 0) scale(${shadowScale.toFixed(3)})`,
          opacity: shadowOpacity,
          filter: `blur(${shadowBlur.toFixed(1)}px)`,
          transition: popTransition,
        }}
      />

      {/* Lifted 3D cube */}
      <div
        style={{
          perspective: '900px',
          transform: `translate3d(0, ${(-finalZ * 0.62).toFixed(1)}px, 0) scale(${finalScale.toFixed(3)})`,
          transition: popTransition,
        }}
      >
        <div
          className="die3d-cube"
          style={{
            transform: `rotateX(${finalRx.toFixed(1)}deg) rotateY(${finalRy.toFixed(1)}deg) rotateZ(${finalRz.toFixed(1)}deg)`,
            transition: popTransition,
          }}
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
};

/**
 * Interactive Grab, Shake & Flick Ready Stage directly on the center linen mat.
 * Supports both PC mouse drag/flick and mobile touch drag/flick (plus 1-tap quick throw).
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

  const [isGrabbing, setIsGrabbing] = useState(false);
  const [poses, setPoses] = useState<[DiePose, DiePose]>(() => {
    const r0 = TARGET_ROTATION[lastDice[0]] ?? TARGET_ROTATION[1];
    const r1 = TARGET_ROTATION[lastDice[1]] ?? TARGET_ROTATION[5];
    return [
      { x: -30, y: 2, z: 0, rx: r0.x - 12, ry: r0.y + 14, rz: -9 },
      { x: 30, y: 6, z: 0, rx: r1.x + 10, ry: r1.y - 16, rz: 11 },
    ];
  });

  const getLocalCoords = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    // Clamp cleanly inside center mat
    const maxX = Math.max(60, rect.width * 0.36);
    const maxY = Math.max(48, rect.height * 0.32);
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

    const pt = getLocalCoords(e.clientX, e.clientY);
    const now = performance.now();
    samplesRef.current = [{ x: pt.x, y: pt.y, t: now }];
    soundManager.playDiceRattle(0.45);

    setPoses((prev) => [
      { ...prev[0], x: pt.x - 20, y: pt.y - 4, z: 68 },
      { ...prev[1], x: pt.x + 20, y: pt.y + 6, z: 76 },
    ]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!grabbingRef.current) return;
    e.stopPropagation();

    const pt = getLocalCoords(e.clientX, e.clientY);
    const now = performance.now();
    const samples = samplesRef.current;
    const last = samples[samples.length - 1] ?? { x: pt.x, y: pt.y, t: now };
    const dx = pt.x - last.x;
    const dy = pt.y - last.y;
    const dist = Math.hypot(dx, dy);
    totalMoveRef.current += dist;

    samples.push({ x: pt.x, y: pt.y, t: now });
    // Keep only recent ~110ms window for crisp flick velocity measurement
    while (samples.length > 2 && now - samples[0].t > 110) {
      samples.shift();
    }

    // Play organic ivory-on-ivory rattle clicks as you swirl/shake
    if (dist > 4 && now - lastRattleAtRef.current > 68) {
      const intensity = Math.min(1, dist / 24);
      soundManager.playDiceRattle(intensity);
      lastRattleAtRef.current = now;
    }

    // Tumble both dice dynamically in hand with slight phase offset
    const jitter = Math.min(14, dist * 0.45);
    setPoses((prev) => [
      {
        x: pt.x - 19 - Math.sin(now * 0.03) * jitter * 0.4,
        y: pt.y - 5 + Math.cos(now * 0.035) * jitter * 0.4,
        z: 70 + Math.min(28, dist * 1.1),
        rx: prev[0].rx - dy * 3.8 + dist * 1.4,
        ry: prev[0].ry + dx * 3.8 - dist * 1.1,
        rz: prev[0].rz + (dx - dy) * 1.6,
      },
      {
        x: pt.x + 19 + Math.cos(now * 0.032) * jitter * 0.4,
        y: pt.y + 7 - Math.sin(now * 0.028) * jitter * 0.4,
        z: 78 + Math.min(28, dist * 1.1),
        rx: prev[1].rx + dy * 4.1 - dist * 1.2,
        ry: prev[1].ry - dx * 3.6 + dist * 1.5,
        rz: prev[1].rz - (dx + dy) * 1.5,
      },
    ]);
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

    // If the user simply tapped or released gently, provide a lively natural tabletop toss
    if (speed < 140) {
      const angle = (Math.random() - 0.5) * 1.4;
      const dir = Math.random() > 0.5 ? 1 : -1;
      vx = dir * Math.cos(angle) * 320;
      vy = Math.sin(angle) * 240;
    } else {
      // Cap extreme flick speeds cleanly so dice stay inside the linen mat nicely
      const maxSpeed = 1150;
      if (speed > maxSpeed) {
        vx = (vx / speed) * maxSpeed;
        vy = (vy / speed) * maxSpeed;
      }
    }

    const shakeEnergy = Math.min(1, totalMoveRef.current / 220);
    onThrow({
      releaseX: last?.x ?? 0,
      releaseY: last?.y ?? 0,
      vx,
      vy,
      shakeEnergy,
    });
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishThrow}
      onPointerCancel={finishThrow}
      className={`absolute inset-[14%] z-35 flex flex-col items-center justify-center touch-none select-none rounded-2xl transition-colors ${
        isGrabbing ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      title="Drag & flick to roll dice, or tap"
    >
      <div className="relative w-52 h-32 sm:w-64 sm:h-40 pointer-events-none">
        <PhysicalDieCube pose={poses[0]} popped={false} dieIndex={0} />
        <PhysicalDieCube pose={poses[1]} popped={false} dieIndex={1} />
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
 * Real-time physics-driven 3D ivory dice tumbled directly on the board center.
 * Supports real flick release velocities & inner-mat wall rebounds, then lifts &
 * straightens face-on (~1.38x) so pips read unmistakably, showing "Double" only on doubles.
 */
export const Dice3D: React.FC<Dice3DProps> = ({
  values,
  phase,
  speedMultiplier = 1,
  rollKey,
  throwVector,
}) => {
  const [poses, setPoses] = useState<[DiePose, DiePose]>(() => {
    const r0 = TARGET_ROTATION[values[0]] ?? TARGET_ROTATION[1];
    const r1 = TARGET_ROTATION[values[1]] ?? TARGET_ROTATION[1];
    return [
      { x: -36, y: 2, z: 0, rx: r0.x, ry: r0.y, rz: -6 },
      { x: 36, y: -4, z: 0, rx: r1.x, ry: r1.y, rz: 8 },
    ];
  });

  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const durationSec = 1.18 / speedMultiplier;

    const fromLeft = rollKey % 2 === 0;
    const defaultDir = fromLeft ? 1 : -1;

    // If player physically flicked the dice, launch from their release point & velocity!
    const hasFlick = Boolean(throwVector);
    const wallX = 86;
    const wallY = 58;

    const phys = [0, 1].map((idx) => {
      const target = TARGET_ROTATION[values[idx]] ?? TARGET_ROTATION[1];
      const energyBoost = throwVector ? Math.round(throwVector.shakeEnergy * 2) : 0;
      const spinCountX = (idx === 0 ? 2 : 3) + energyBoost;
      const spinCountY = (idx === 0 ? 3 : 2) + energyBoost;
      const extraSpinsX = spinCountX * 360 * (Math.random() > 0.5 ? 1 : -1);
      const extraSpinsY = spinCountY * 360 * (Math.random() > 0.5 ? 1 : -1);
      const endRz = (Math.random() - 0.5) * 20;

      if (hasFlick && throwVector) {
        // Real flick trajectory with slight organic divergence between the two dice
        const spreadAngle = idx === 0 ? -0.14 : 0.14;
        const cos = Math.cos(spreadAngle);
        const sin = Math.sin(spreadAngle);
        const rawVx = throwVector.vx * 0.48 * speedMultiplier;
        const rawVy = throwVector.vy * 0.48 * speedMultiplier;
        const vx = rawVx * cos - rawVy * sin + (idx === 0 ? -24 : 24);
        const vy = rawVx * sin + rawVy * cos + (idx === 0 ? -14 : 14);
        return {
          x: throwVector.releaseX + (idx === 0 ? -20 : 20),
          y: throwVector.releaseY + (idx === 0 ? -5 : 6),
          vx,
          vy,
          z: 82 + idx * 14 + throwVector.shakeEnergy * 28,
          vz: 120 + throwVector.shakeEnergy * 110 + Math.random() * 40,
          lastImpactAt: -1,
          startRx: target.x - extraSpinsX,
          startRy: target.y - extraSpinsY,
          startRz: endRz + (idx === 0 ? -180 : 200),
          targetRx: target.x,
          targetRy: target.y,
          targetRz: endRz,
          endX: 0,
          endY: 0,
          startX: 0,
          startY: 0,
        };
      }

      // Button-roll natural tabletop throw
      const endX = (idx === 0 ? -36 : 36) + (Math.random() - 0.5) * 10;
      const endY = (idx === 0 ? -3 : 5) + (Math.random() - 0.5) * 16;
      const startX = endX - defaultDir * (68 + idx * 12 + Math.random() * 22);
      const startY = endY - (44 - idx * 10 + Math.random() * 18);

      return {
        x: startX,
        y: startY,
        vx: 0,
        vy: 0,
        z: 112 + idx * 18 + Math.random() * 14,
        vz: 110 + Math.random() * 50,
        lastImpactAt: -1,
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
    const restitution = 0.5;
    let startTime: number | null = null;
    let prevTime: number | null = null;

    const tick = (nowMs: number) => {
      if (startTime === null) {
        startTime = nowMs;
        prevTime = nowMs;
      }
      const elapsedSec = (nowMs - startTime) / 1000;
      const dt = Math.min(0.032, (nowMs - (prevTime ?? nowMs)) / 1000);
      prevTime = nowMs;

      const u = Math.min(1, elapsedSec / durationSec);
      const easeOut = 1 - Math.pow(1 - u, 3);
      const spinEase = 1 - Math.pow(1 - u, 2.8);

      const nextPoses: [DiePose, DiePose] = [0, 1].map((idx) => {
        const p = phys[idx];

        // Vertical gravity & bounce impact audio
        if (u < 0.95) {
          p.vz += gravity * dt;
          p.z += p.vz * dt;

          if (p.z <= 0) {
            p.z = 0;
            const impactSpeed = Math.abs(p.vz);
            if (impactSpeed > 85 && elapsedSec - p.lastImpactAt > 0.06) {
              const intensity = Math.min(1, impactSpeed / 740);
              soundManager.playDiceImpact(intensity, idx);
              p.lastImpactAt = elapsedSec;
            }
            p.vz = Math.abs(p.vz) * restitution;
            // Tabletop friction slows horizontal velocity on bounce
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

        // Horizontal integration (real flick with wall rebounds vs smooth arc)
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
            p.vx = -Math.abs(p.vx) * 0.65;
            soundManager.playDiceImpact(0.45, idx);
          } else if (p.x < -wallX) {
            p.x = -wallX;
            p.vx = Math.abs(p.vx) * 0.65;
            soundManager.playDiceImpact(0.45, idx);
          }

          if (p.y > wallY) {
            p.y = wallY;
            p.vy = -Math.abs(p.vy) * 0.65;
            soundManager.playDiceImpact(0.45, idx);
          } else if (p.y < -wallY) {
            p.y = -wallY;
            p.vy = Math.abs(p.vy) * 0.65;
            soundManager.playDiceImpact(0.45, idx);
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

      // Gentle die-to-die elastic separation so flicked dice never rest stacked on top of each other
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

      setPoses(nextPoses);

      if (u < 1) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [rollKey, values[0], values[1], speedMultiplier, throwVector]);

  const isDoubles = values[0] === values[1];
  const isPopped = phase === 'settled';

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center z-40 pointer-events-none">
      {/* Open tabletop throw area — dice lift & straighten face-on after landing */}
      <div className="relative w-52 h-32 sm:w-64 sm:h-40">
        <PhysicalDieCube
          pose={poses[0]}
          popped={isPopped}
          dieIndex={0}
          targetValue={values[0]}
        />
        <PhysicalDieCube
          pose={poses[1]}
          popped={isPopped}
          dieIndex={1}
          targetValue={values[1]}
        />
      </div>

      {/* Show "Double" label ONLY when doubles are rolled — zero math */}
      {isPopped && isDoubles && (
        <div className="mt-1 px-4 py-1 rounded-md bg-[#241912]/95 text-[#f4c686] border border-[#c87d44] font-display text-sm sm:text-base font-semibold tracking-wide shadow-[0_8px_20px_rgba(0,0,0,0.55)] animate-roll-badge">
          Double
        </div>
      )}
    </div>
  );
};
