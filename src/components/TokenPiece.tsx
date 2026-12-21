import React from 'react';

interface TokenPieceProps {
  tokenId: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  jumping?: boolean;
  showShadow?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-5 h-5',
  sm: 'w-6 h-6',
  md: 'w-8 h-8',
  lg: 'w-11 h-11',
  xl: 'w-14 h-14',
};

/**
 * Polished Pewter & Zambian Copper 3D-shaded metallic figurine SVGs.
 * Replaces flat emojis with sculpted game pieces featuring metallic gradients,
 * specular highlights, and dynamic ground shadows.
 */
export const TokenPiece: React.FC<TokenPieceProps> = ({
  tokenId,
  size = 'md',
  jumping = false,
  showShadow = false,
  className = '',
}) => {
  const uid = React.useId().replace(/:/g, '');
  const pewterId = `pewter-${uid}`;
  const copperId = `copper-${uid}`;
  const darkMetalId = `dark-${uid}`;
  const shineId = `shine-${uid}`;

  return (
    <div className={`relative inline-flex items-center justify-center ${SIZE_MAP[size]} ${className}`}>
      {/* Dynamic cast ground shadow underneath the 3D piece */}
      {showShadow && (
        <span
          className={`absolute -bottom-0.5 left-1/2 -translate-x-1/2 rounded-full bg-black/40 blur-[1.5px] transition-all duration-150 pointer-events-none ${
            jumping ? 'w-[55%] h-[16%] opacity-30' : 'w-[82%] h-[22%] opacity-60'
          }`}
        />
      )}

      <svg
        viewBox="0 0 64 64"
        className="w-full h-full drop-shadow-[0_2px_2px_rgba(0,0,0,0.45)] overflow-visible"
        aria-hidden="true"
      >
        <defs>
          {/* Polished Monopoly Pewter gradient */}
          <linearGradient id={pewterId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="28%" stopColor="#d8dee4" />
            <stop offset="55%" stopColor="#8f9aa5" />
            <stop offset="82%" stopColor="#cfd6dd" />
            <stop offset="100%" stopColor="#4f5963" />
          </linearGradient>

          {/* Gleaming Zambian Copper gradient */}
          <linearGradient id={copperId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffe0c2" />
            <stop offset="26%" stopColor="#e38d52" />
            <stop offset="58%" stopColor="#a84e1d" />
            <stop offset="85%" stopColor="#d6783e" />
            <stop offset="100%" stopColor="#5c260a" />
          </linearGradient>

          {/* Deep steel shadow tone */}
          <linearGradient id={darkMetalId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#6b7280" />
            <stop offset="100%" stopColor="#1f2937" />
          </linearGradient>

          {/* Top specular shine */}
          <linearGradient id={shineId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* 1. FISH EAGLE (Sculpted Pewter Wings + Copper Crest & Pedestal) */}
        {tokenId === 'eagle' && (
          <g>
            {/* Pedestal base */}
            <ellipse cx="32" cy="54" rx="16" ry="5" fill={`url(#${copperId})`} stroke="#2b1708" strokeWidth="1.8" />
            <path d="M24 52 L28 40 L36 40 L40 52 Z" fill={`url(#${darkMetalId})`} stroke="#1f2937" strokeWidth="1.4" />
            {/* Sweeping sculpted wings */}
            <path
              d="M32 34 C22 30 9 20 6 11 C15 13 22 18 28 24 C29 18 30 14 32 12 C34 14 35 18 36 24 C42 18 49 13 58 11 C55 20 42 30 32 34 Z"
              fill={`url(#${pewterId})`}
              stroke="#1f2937"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            {/* Wing feather ridges */}
            <path d="M12 16 L24 25 M16 22 L26 28 M52 16 L40 25 M48 22 L38 28" stroke="#475569" strokeWidth="1.4" strokeLinecap="round" />
            {/* Eagle body & hooked head */}
            <path
              d="M27 24 C27 17 31 12 35 14 C38 15 39 18 36 20 L38 21 L35 23 C36 29 37 37 32 45 C27 37 28 29 27 24 Z"
              fill={`url(#${pewterId})`}
              stroke="#111827"
              strokeWidth="1.6"
            />
            {/* Copper beak accent */}
            <path d="M36 16 L42 18 L36 20 Z" fill={`url(#${copperId})`} stroke="#2b1708" strokeWidth="1.2" />
            <circle cx="33.5" cy="17" r="1.1" fill="#111827" />
          </g>
        )}

        {/* 2. COPPER INGOT (3D Beveled Zambian Copper Bullion Stack) */}
        {tokenId === 'copper' && (
          <g>
            {/* Bottom bar */}
            <polygon
              points="10,48 54,48 49,33 15,33"
              fill={`url(#${copperId})`}
              stroke="#3b1806"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            {/* Top face bevel */}
            <polygon
              points="15,33 49,33 45,25 19,25"
              fill={`url(#${copperId})`}
              stroke="#3b1806"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            {/* Upper smaller stacked bar */}
            <polygon
              points="17,31 47,31 43,19 21,19"
              fill={`url(#${copperId})`}
              stroke="#3b1806"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <polygon
              points="21,19 43,19 40,14 24,14"
              fill="#ffd4ad"
              stroke="#3b1806"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            {/* Specular metallic glint */}
            <polygon points="18,45 27,34 32,34 23,45" fill={`url(#${shineId})`} />
            <text
              x="32"
              y="43"
              textAnchor="middle"
              fontSize="9"
              fontWeight="900"
              fill="#3b1806"
              fontFamily="sans-serif"
            >
              Cu
            </text>
          </g>
        )}

        {/* 3. NGOMA DRUM (Sculpted Zambian Traditional Drum) */}
        {tokenId === 'drum' && (
          <g>
            {/* Tapered wooden/copper body */}
            <path
              d="M17 18 L47 18 L40 52 C37 56 27 56 24 52 Z"
              fill={`url(#${copperId})`}
              stroke="#2b1708"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            {/* Drumhead top ellipse */}
            <ellipse cx="32" cy="18" rx="15" ry="6.5" fill={`url(#${pewterId})`} stroke="#1f2937" strokeWidth="1.8" />
            <ellipse cx="32" cy="18" rx="10.5" ry="4" fill="#f3f4f6" stroke="#64748b" strokeWidth="1" />
            {/* Metallic zig-zag tension lacing */}
            <path
              d="M19 22 L24 38 L29 24 L34 39 L39 24 L44 37"
              fill="none"
              stroke="#f8fafc"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Base metallic collar */}
            <ellipse cx="32" cy="52" rx="8.5" ry="3.2" fill={`url(#${pewterId})`} stroke="#1f2937" strokeWidth="1.5" />
          </g>
        )}

        {/* 4. SAFARI 4x4 (3D Pewter Land Cruiser Figurine) */}
        {tokenId === 'jeep' && (
          <g>
            {/* Spare tire on back */}
            <rect x="6" y="29" width="5" height="11" rx="2" fill="#374151" stroke="#111827" strokeWidth="1.5" />
            {/* Cabin & body */}
            <path
              d="M11 44 L11 29 L17 20 L38 20 L43 29 L55 31 C57 32 58 34 58 37 L58 44 Z"
              fill={`url(#${pewterId})`}
              stroke="#1f2937"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            {/* Roof rack in copper */}
            <path d="M18 17 L37 17 M21 17 L21 20 M34 17 L34 20" stroke={`url(#${copperId})`} strokeWidth="2.2" strokeLinecap="round" />
            {/* Windows */}
            <polygon points="19,29 22,22 30,22 30,29" fill="#334155" stroke="#1e293b" strokeWidth="1.2" />
            <polygon points="32,29 32,22 37,22 41,29" fill="#334155" stroke="#1e293b" strokeWidth="1.2" />
            {/* Copper bullbar & headlight */}
            <rect x="55" y="34" width="3.5" height="4" rx="1" fill="#fde047" stroke="#111827" strokeWidth="1" />
            {/* Chunky 3D wheels */}
            <circle cx="20" cy="45" r="7" fill={`url(#${darkMetalId})`} stroke="#111827" strokeWidth="1.8" />
            <circle cx="20" cy="45" r="3" fill={`url(#${copperId})`} />
            <circle cx="46" cy="45" r="7" fill={`url(#${darkMetalId})`} stroke="#111827" strokeWidth="1.8" />
            <circle cx="46" cy="45" r="3" fill={`url(#${copperId})`} />
          </g>
        )}

        {/* 5. ZAMBEZI BOAT / KWACHA CROWN (Sculpted River Boat for 'crown' / 'boat' id) */}
        {(tokenId === 'crown' || tokenId === 'boat') && (
          <g>
            {/* Hull */}
            <path
              d="M7 38 L57 38 L49 50 L15 50 Z"
              fill={`url(#${copperId})`}
              stroke="#2b1708"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            {/* Pewter trim stripe */}
            <path d="M11 43 L53 43" stroke="#f8fafc" strokeWidth="2" strokeLinecap="round" />
            {/* Cabin & canopy */}
            <path
              d="M19 38 L22 25 L43 25 L46 38 Z"
              fill={`url(#${pewterId})`}
              stroke="#1f2937"
              strokeWidth="1.7"
              strokeLinejoin="round"
            />
            {/* Canopy roof */}
            <path d="M17 25 L47 25 L44 20 L20 20 Z" fill={`url(#${copperId})`} stroke="#2b1708" strokeWidth="1.5" />
            {/* Cabin portholes */}
            <circle cx="27" cy="31.5" r="2.6" fill="#1e293b" stroke="#e2e8f0" strokeWidth="1" />
            <circle cx="37" cy="31.5" r="2.6" fill="#1e293b" stroke="#e2e8f0" strokeWidth="1" />
            {/* Funnel */}
            <rect x="30" y="13" width="6" height="7" rx="1" fill={`url(#${pewterId})`} stroke="#1f2937" strokeWidth="1.5" />
          </g>
        )}

        {/* 6. PROFLIGHT JET (Sculpted Metallic Aircraft Figurine) */}
        {tokenId === 'plane' && (
          <g>
            {/* Wings */}
            <path
              d="M32 23 L57 37 L55 41 L32 34 L9 41 L7 37 Z"
              fill={`url(#${pewterId})`}
              stroke="#1f2937"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            {/* Tail stabilizer */}
            <path
              d="M32 45 L44 53 L42 56 L32 52 L22 56 L20 53 Z"
              fill={`url(#${copperId})`}
              stroke="#2b1708"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            {/* Fuselage */}
            <path
              d="M32 8 C36 8 37 16 37 28 L35 51 L32 55 L29 51 L27 28 C27 16 28 8 32 8 Z"
              fill={`url(#${pewterId})`}
              stroke="#1f2937"
              strokeWidth="1.8"
            />
            {/* Cockpit glass */}
            <path d="M29.5 16 Q32 13 34.5 16 L34 19 Q32 17.5 30 19 Z" fill="#1e293b" />
            {/* Copper twin engines */}
            <rect x="19" y="29" width="4.5" height="8" rx="2" fill={`url(#${copperId})`} stroke="#2b1708" strokeWidth="1.3" />
            <rect x="40.5" y="29" width="4.5" height="8" rx="2" fill={`url(#${copperId})`} stroke="#2b1708" strokeWidth="1.3" />
          </g>
        )}
      </svg>
    </div>
  );
};
