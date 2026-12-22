import React, { useEffect, useRef, useState } from 'react';
import { soundManager } from '../utils/sound';

interface Dice3DProps {
  values: [number, number];
  phase: 'rolling' | 'settled';
  speedMultiplier?: number;
  rollKey: number;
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
  targetValue: number;
}> = ({ pose, popped, dieIndex, targetValue }) => {
  const half = 'calc(var(--die-size) / 2)';
  const target = TARGET_ROTATION[targetValue] ?? TARGET_ROTATION[1];

  // When popped after landing, lift cleanly toward camera, straighten face-on, and enlarge ~1.38x
  const finalX = popped ? (dieIndex === 0 ? -46 : 46) : pose.x;
  const finalY = popped ? -8 : pose.y;
  const finalZ = popped ? 26 : pose.z;
  const finalScale = popped ? 1.38 : 1 + Math.min(1, pose.z / 130) * 0.24;
  const finalRx = popped ? target.x : pose.rx;
  const finalRy = popped ? target.y : pose.ry;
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
      className="absolute left-1/2 top-1/2"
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
 * Real-time physics-driven 3D ivory dice tumbled directly on the board center.
 * After tumbling stops, both dice lift & straighten face-on (~1.38x) so the rolled
 * pips are unmistakably clear, with a quiet "Double" badge shown only on doubles.
 */
export const Dice3D: React.FC<Dice3DProps> = ({
  values,
  phase,
  speedMultiplier = 1,
  rollKey,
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
    const dir = fromLeft ? 1 : -1;

    const jitterY0 = (Math.random() - 0.5) * 16;
    const jitterY1 = (Math.random() - 0.5) * 16;
    const endPos: Array<{ x: number; y: number; rz: number }> = [
      { x: -36 + (Math.random() - 0.5) * 8, y: jitterY0 - 3, rz: (Math.random() - 0.5) * 18 },
      { x: 36 + (Math.random() - 0.5) * 8, y: jitterY1 + 5, rz: (Math.random() - 0.5) * 18 },
    ];

    const startPos: Array<{ x: number; y: number }> = [
      { x: endPos[0].x - dir * (68 + Math.random() * 22), y: endPos[0].y - (46 + Math.random() * 18) },
      { x: endPos[1].x - dir * (80 + Math.random() * 24), y: endPos[1].y - (32 + Math.random() * 20) },
    ];

    const phys = [0, 1].map((idx) => {
      const target = TARGET_ROTATION[values[idx]] ?? TARGET_ROTATION[1];
      const extraSpinsX = (idx === 0 ? 2 : 3) * 360 * (Math.random() > 0.5 ? 1 : -1);
      const extraSpinsY = (idx === 0 ? 3 : 2) * 360 * (Math.random() > 0.5 ? 1 : -1);
      return {
        z: 112 + idx * 18 + Math.random() * 14,
        vz: 110 + Math.random() * 50,
        lastImpactAt: -1,
        startRx: target.x - extraSpinsX + (Math.random() - 0.5) * 70,
        startRy: target.y - extraSpinsY + (Math.random() - 0.5) * 70,
        startRz: endPos[idx].rz + (idx === 0 ? -150 : 180),
        targetRx: target.x,
        targetRy: target.y,
        targetRz: endPos[idx].rz,
      };
    });

    const gravity = -1900 * speedMultiplier * speedMultiplier;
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
            if (p.vz < 70) {
              p.vz = 0;
            }
          }
        } else {
          p.z = 0;
          p.vz = 0;
        }

        const x = startPos[idx].x + (endPos[idx].x - startPos[idx].x) * easeOut;
        const y = startPos[idx].y + (endPos[idx].y - startPos[idx].y) * easeOut;
        const rx = p.startRx + (p.targetRx - p.startRx) * spinEase;
        const ry = p.startRy + (p.targetRy - p.startRy) * spinEase;
        const rz = p.startRz + (p.targetRz - p.startRz) * spinEase;

        return { x, y, z: p.z, rx, ry, rz };
      }) as [DiePose, DiePose];

      setPoses(nextPoses);

      if (u < 1) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [rollKey, values[0], values[1], speedMultiplier]);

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
