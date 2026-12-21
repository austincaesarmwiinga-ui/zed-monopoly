import React, { useEffect, useState } from 'react';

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
 * Exact X/Y final face rotations so face `value` points straight at the viewer.
 * Face layout:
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

const DieFace: React.FC<{ value: number; transform: string }> = ({ value, transform }) => {
  const pips = PIP_LAYOUT[value];
  return (
    <div
      className="die3d-face grid grid-cols-3 grid-rows-3 place-items-center p-2"
      style={{ transform }}
    >
      {Array.from({ length: 9 }).map((_, idx) => (
        <span
          key={idx}
          className={`w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full ${
            pips.includes(idx) ? 'die3d-pip' : 'bg-transparent'
          }`}
        />
      ))}
    </div>
  );
};

const SingleDie3D: React.FC<{
  value: number;
  rollKey: number;
  variant: 0 | 1;
  durationMs: number;
}> = ({ value, rollKey, variant, durationMs }) => {
  const [rot, setRot] = useState<{ x: number; y: number; z: number }>(() => {
    const base = TARGET_ROTATION[value] ?? TARGET_ROTATION[1];
    return { x: base.x - 14, y: base.y + (variant === 0 ? 12 : -14), z: 0 };
  });

  useEffect(() => {
    // Start from a tilted off-angle spin and smoothly tumble into the exact rolled face
    const base = TARGET_ROTATION[value] ?? TARGET_ROTATION[1];
    const spinX = (variant === 0 ? 720 : 1080) + base.x;
    const spinY = (variant === 0 ? 1080 : -720) + base.y;
    const slightTiltZ = variant === 0 ? -7 : 8;

    // Reset start pose on new rollKey, then trigger transition next frame
    setRot({
      x: variant === 0 ? -180 : 210,
      y: variant === 0 ? -140 : 160,
      z: variant === 0 ? -45 : 45,
    });

    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setRot({ x: spinX, y: spinY, z: slightTiltZ });
      });
    });

    return () => cancelAnimationFrame(raf);
  }, [rollKey, value, variant]);

  const half = 'calc(var(--die-size) / 2)';

  return (
    <div
      className="relative flex flex-col items-center justify-center"
      style={{ perspective: '700px' }}
    >
      {/* Dynamic ground shadow that shrinks during bounce arc */}
      <div
        key={`shadow-${rollKey}`}
        className="die3d-shadow"
        style={{ animationDuration: `${durationMs}ms` }}
      />

      {/* Parabolic bounce wrapper */}
      <div
        key={`bounce-${rollKey}`}
        className={variant === 0 ? 'die3d-bounce-a' : 'die3d-bounce-b'}
        style={{ animationDuration: `${durationMs}ms` }}
      >
        <div
          className="die3d-cube"
          style={{
            transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg) rotateZ(${rot.z}deg)`,
            transition: `transform ${durationMs}ms cubic-bezier(0.2, 0.85, 0.25, 1)`,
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

export const Dice3D: React.FC<Dice3DProps> = ({
  values,
  phase,
  speedMultiplier = 1,
  rollKey,
}) => {
  const total = values[0] + values[1];
  const isDoubles = values[0] === values[1];
  const durationMs = Math.round(1050 / speedMultiplier);

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center z-40 pointer-events-none">
      <div className="flex items-center justify-center gap-6 sm:gap-9 px-6 py-5 rounded-3xl bg-black/15 backdrop-blur-[1px]">
        <SingleDie3D value={values[0]} rollKey={rollKey} variant={0} durationMs={durationMs} />
        <SingleDie3D value={values[1]} rollKey={rollKey} variant={1} durationMs={durationMs} />
      </div>

      {/* Satisfying roll total / DOUBLES callout once dice settle */}
      {phase === 'settled' && (
        <div
          className={`mt-2 px-4 py-1 rounded-full font-black text-sm sm:text-base tracking-wide shadow-xl border-2 animate-roll-badge ${
            isDoubles
              ? 'bg-gradient-to-r from-amber-400 to-yellow-300 text-neutral-950 border-neutral-900'
              : 'bg-neutral-900/90 text-white border-white/80'
          }`}
        >
          {isDoubles ? `DOUBLES! ${values[0]} + ${values[1]} = ${total}` : `${total}!`}
        </div>
      )}
    </div>
  );
};
