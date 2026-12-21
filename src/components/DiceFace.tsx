import React from 'react';

interface DiceFaceProps {
  value: number;
  rolling?: boolean;
  size?: 'sm' | 'md';
}

const PIP_POSITIONS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export const DiceFace: React.FC<DiceFaceProps> = ({ value, rolling = false, size = 'md' }) => {
  const pips = PIP_POSITIONS[value] ?? PIP_POSITIONS[1];
  const boxClass = size === 'sm' ? 'w-8 h-8 p-1' : 'w-11 h-11 p-1.5';
  const pipClass = size === 'sm' ? 'w-1.5 h-1.5' : 'w-2 h-2';

  return (
    <div
      className={`${boxClass} bg-white border-2 border-neutral-900 rounded-lg shadow-sm grid grid-cols-3 grid-rows-3 place-items-center ${
        rolling ? 'animate-dice' : ''
      }`}
    >
      {Array.from({ length: 9 }).map((_, idx) => (
        <span
          key={idx}
          className={`${pipClass} rounded-full ${pips.includes(idx) ? 'bg-neutral-900' : 'bg-transparent'}`}
        />
      ))}
    </div>
  );
};
