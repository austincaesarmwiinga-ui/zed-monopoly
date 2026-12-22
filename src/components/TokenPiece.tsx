import React from 'react';

interface TokenPieceProps {
  tokenId: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  jumping?: boolean;
  showShadow?: boolean;
  ringColor?: string;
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
 * Heirloom Cast Pewter & Zambian Copper Tabletop Figurines.
 * Sculpted with directional studio lighting, specular metallic bevels,
 * ambient occlusion creases, and cast plinth bases — zero cartoon outlines.
 */
export const TokenPiece: React.FC<TokenPieceProps> = ({
  tokenId,
  size = 'md',
  jumping = false,
  showShadow = false,
  ringColor,
  className = '',
}) => {
  const uid = React.useId().replace(/:/g, '');
  const pewterLit = `pl-${uid}`;
  const pewterMid = `pm-${uid}`;
  const pewterDeep = `pd-${uid}`;
  const copperLit = `cl-${uid}`;
  const copperDeep = `cd-${uid}`;
  const plinthGrad = `pg-${uid}`;
  const specular = `sp-${uid}`;

  return (
    <div className={`relative inline-flex items-center justify-center ${SIZE_MAP[size]} ${className}`}>
      {/* Grounded contact shadow on the linen board */}
      {showShadow && (
        <span
          className={`absolute -bottom-[2px] left-1/2 -translate-x-1/2 rounded-full bg-[#150c06]/65 transition-[transform,opacity,filter] duration-150 pointer-events-none ${
            jumping
              ? 'w-[58%] h-[16%] opacity-30 blur-[3px] translate-y-1.5'
              : 'w-[88%] h-[24%] opacity-65 blur-[1.5px]'
          }`}
        />
      )}

      <svg
        viewBox="0 0 64 64"
        className="w-full h-full drop-shadow-[0_2px_2.5px_rgba(18,10,5,0.45)] overflow-visible"
        aria-hidden="true"
      >
        <defs>
          {/* Brushed Antique Pewter — studio top-left key light */}
          <linearGradient id={pewterLit} x1="12%" y1="6%" x2="88%" y2="94%">
            <stop offset="0%" stopColor="#f7f8fa" />
            <stop offset="22%" stopColor="#d8dde3" />
            <stop offset="52%" stopColor="#8d96a1" />
            <stop offset="78%" stopColor="#bcc3cb" />
            <stop offset="100%" stopColor="#464d56" />
          </linearGradient>

          <linearGradient id={pewterMid} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#c9d0d8" />
            <stop offset="48%" stopColor="#727b86" />
            <stop offset="100%" stopColor="#2f353d" />
          </linearGradient>

          <linearGradient id={pewterDeep} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#58616c" />
            <stop offset="100%" stopColor="#1e2329" />
          </linearGradient>

          {/* Cast Zambian Copper & Warm Bronze */}
          <linearGradient id={copperLit} x1="10%" y1="5%" x2="90%" y2="95%">
            <stop offset="0%" stopColor="#fae0c4" />
            <stop offset="24%" stopColor="#d88a51" />
            <stop offset="54%" stopColor="#9d4d21" />
            <stop offset="80%" stopColor="#c7753e" />
            <stop offset="100%" stopColor="#4d210b" />
          </linearGradient>

          <linearGradient id={copperDeep} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#b5612e" />
            <stop offset="60%" stopColor="#6c3012" />
            <stop offset="100%" stopColor="#351506" />
          </linearGradient>

          {/* Weighted cast bronze pedestal disc */}
          <linearGradient id={plinthGrad} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#3d2c22" />
            <stop offset="30%" stopColor="#856854" />
            <stop offset="65%" stopColor="#4e382b" />
            <stop offset="100%" stopColor="#261912" />
          </linearGradient>

          <linearGradient id={specular} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Weighted Cast Plinth with inlaid player enamel collar when standing on board */}
        {ringColor && (
          <g>
            <ellipse cx="32" cy="56.5" rx="20" ry="6.2" fill={`url(#${plinthGrad})`} />
            <ellipse cx="32" cy="54.2" rx="19.5" ry="5.6" fill={ringColor} />
            <ellipse cx="32" cy="53.5" rx="15.8" ry="4.2" fill={`url(#${pewterDeep})`} />
            <ellipse cx="32" cy="52.8" rx="14.5" ry="3.5" fill={`url(#${pewterMid})`} opacity="0.65" />
          </g>
        )}

        {/* 1. FISH EAGLE — Sculpted cast-pewter wings & gilded copper crest */}
        {tokenId === 'eagle' && (
          <g>
            {/* Fluted pedestal */}
            <ellipse cx="32" cy="52.5" rx="12" ry="3.5" fill={`url(#${copperDeep})`} />
            <path d="M26 52 L28.5 39 L35.5 39 L38 52 Z" fill={`url(#${pewterDeep})`} />
            <path d="M28.5 39 L31 39 L30.2 52 L27.5 52 Z" fill={`url(#${specular})`} opacity="0.35" />

            {/* Back wing shadow layer */}
            <path
              d="M32 33 C20 29 9 19 6 10 C15 12 23 18 29 24 L35 24 C41 18 49 12 58 10 C55 19 44 29 32 33 Z"
              fill={`url(#${pewterDeep})`}
              transform="translate(0, 1.8)"
            />
            {/* Sculpted primary wings */}
            <path
              d="M32 32 C20 28 9 18 6 9 C15 11.5 23 17.5 29 23.5 C30 17 31 13.5 32 12 C33 13.5 34 17 35 23.5 C41 17.5 49 11.5 58 9 C55 18 44 28 32 32 Z"
              fill={`url(#${pewterLit})`}
            />
            {/* Sculpted feather bevels */}
            <path
              d="M10 12.5 L25 23.5 M14 17.5 L26 26 M19 22.5 L27 28 M54 12.5 L39 23.5 M50 17.5 L38 26 M45 22.5 L37 28"
              stroke="#3b434d"
              strokeWidth="1"
              strokeLinecap="round"
              opacity="0.65"
            />
            <path
              d="M9 11.2 L24 22 M55 11.2 L40 22"
              stroke="#ffffff"
              strokeWidth="0.9"
              strokeLinecap="round"
              opacity="0.65"
            />
            {/* Sculpted torso & tail */}
            <path
              d="M27.5 24 C27.5 17 30.8 12.5 34.5 14 C37.5 15.2 38 18.2 35.8 20 L37.2 21.2 L35 23 C36 29.5 36.2 37.5 32 45 C27.8 37.5 28 29.5 27.5 24 Z"
              fill={`url(#${pewterLit})`}
            />
            <path
              d="M32 14.5 C30 17 29.5 24 30.2 37 C28.5 31 28.4 24 28.8 18.5 C29.5 15.5 30.8 14.2 32 14.5 Z"
              fill={`url(#${specular})`}
              opacity="0.6"
            />
            {/* Copper hooked beak & crest highlight */}
            <path d="M35.5 15.8 L42.5 17.8 L36 19.6 Z" fill={`url(#${copperLit})`} />
            <circle cx="33.5" cy="16.8" r="0.95" fill="#1b1f24" />
          </g>
        )}

        {/* 2. COPPER BULLION — Cast chamfered Zambian copper ingot pyramid */}
        {tokenId === 'copper' && (
          <g>
            {/* Bottom bar front face */}
            <polygon points="9,49 55,49 51,36 13,36" fill={`url(#${copperDeep})`} />
            {/* Bottom bar right bevel */}
            <polygon points="51,36 55,49 52,46 48.5,34.5" fill="#3a1606" opacity="0.7" />
            {/* Bottom bar top chamfer */}
            <polygon points="13,36 51,36 47,29 17,29" fill={`url(#${copperLit})`} />
            {/* Upper stacked ingot front */}
            <polygon points="16,32 48,32 44.5,20.5 19.5,20.5" fill={`url(#${copperDeep})`} />
            {/* Upper ingot top gleaming facet */}
            <polygon points="19.5,20.5 44.5,20.5 41.5,15 22.5,15" fill={`url(#${copperLit})`} />
            <polygon points="21.5,19.5 42.5,19.5 40.5,16 23.5,16" fill={`url(#${specular})`} opacity="0.55" />
            {/* Foundry recessed stamp bars (no cartoonish text) */}
            <rect x="23" y="39.5" width="18" height="2" rx="1" fill="#3a1606" opacity="0.55" />
            <rect x="26" y="43" width="12" height="1.6" rx="0.8" fill="#f7cfa6" opacity="0.45" />
            <rect x="26.5" y="25" width="11" height="1.8" rx="0.9" fill="#3a1606" opacity="0.48" />
            {/* Specular edge highlights */}
            <line x1="13.5" y1="36" x2="50.5" y2="36" stroke="#fde4c8" strokeWidth="1" opacity="0.75" />
            <line x1="19.5" y1="20.5" x2="44.5" y2="20.5" stroke="#fff0de" strokeWidth="1" opacity="0.85" />
          </g>
        )}

        {/* 3. NGOMA DRUM — Hand-carved copper-bronze body with laced rawhide skin */}
        {tokenId === 'drum' && (
          <g>
            {/* Turned base foot */}
            <ellipse cx="32" cy="51.5" rx="9.5" ry="3.4" fill={`url(#${pewterDeep})`} />
            <ellipse cx="32" cy="50.5" rx="8.8" ry="2.8" fill={`url(#${pewterLit})`} />
            {/* Tapered carved body */}
            <path
              d="M16.5 19 L47.5 19 L40 49.5 C37.2 52.5 26.8 52.5 24 49.5 Z"
              fill={`url(#${copperLit})`}
            />
            {/* Ambient shadow on right side of cylinder */}
            <path
              d="M35 19 L47.5 19 L40 49.5 C38 51.5 35 51.8 33.5 51.8 Z"
              fill="#351405"
              opacity="0.42"
            />
            {/* Specular vertical curve highlight on left */}
            <path
              d="M21 21 L25.5 21 L28.2 48 L25.5 48 Z"
              fill={`url(#${specular})`}
              opacity="0.32"
            />
            {/* Stretched rawhide drumhead */}
            <ellipse cx="32" cy="18.5" rx="15.8" ry="6.2" fill={`url(#${pewterDeep})`} />
            <ellipse cx="32" cy="17.8" rx="14.4" ry="5.2" fill="#e8dcc8" />
            <ellipse cx="31" cy="17.2" rx="10.2" ry="3.4" fill="#f7f0e2" opacity="0.8" />
            {/* Lower tension ring */}
            <path
              d="M21.2 38.5 Q32 42.5 42.8 38.5"
              fill="none"
              stroke={`url(#${pewterLit})`}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {/* Sculpted tension lacing */}
            <path
              d="M19.5 22 L24 38.5 L28.5 24 L33 39.5 L37.5 24 L42 38.5 L45 22"
              fill="none"
              stroke="#dfd5c3"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.92"
            />
          </g>
        )}

        {/* 4. SAFARI 4x4 — Die-cast pewter expedition Defender with copper roof rack */}
        {tokenId === 'jeep' && (
          <g>
            {/* Spare wheel mounted aft */}
            <rect x="6.5" y="29" width="4.8" height="11" rx="2" fill={`url(#${pewterDeep})`} />
            {/* Sculpted lower chassis */}
            <path
              d="M11 45 L11 30 L17 20.5 L39 20.5 L44 29.5 L56 31.5 C57.8 32 58.5 34 58.5 37 L58.5 45 Z"
              fill={`url(#${pewterLit})`}
            />
            {/* Lower body shadow crease */}
            <path d="M11 38 L58.5 38 L58.5 45 L11 45 Z" fill={`url(#${pewterMid})`} opacity="0.6" />
            {/* Roof specular strip */}
            <line x1="18" y1="21.5" x2="38" y2="21.5" stroke="#ffffff" strokeWidth="1.2" opacity="0.7" />
            {/* Brushed copper expedition roof rack */}
            <path
              d="M17.5 17.5 L38.5 17.5 M21 17.5 L21 20.5 M28 17.5 L28 20.5 M35 17.5 L35 20.5"
              stroke={`url(#${copperLit})`}
              strokeWidth="2"
              strokeLinecap="round"
            />
            {/* Recessed smoked cabin glass */}
            <polygon points="18.5,29.5 21.5,22.8 29.8,22.8 29.8,29.5" fill="#232a33" />
            <polygon points="31.5,29.5 31.5,22.8 37.5,22.8 41.5,29.5" fill="#232a33" />
            <line x1="19.5" y1="28.5" x2="22.5" y2="23.5" stroke="#94a3b8" strokeWidth="0.9" opacity="0.55" />
            <line x1="33" y1="28.5" x2="36" y2="23.5" stroke="#94a3b8" strokeWidth="0.9" opacity="0.55" />
            {/* Copper bullbar */}
            <path d="M55.5 32.5 L59 34 L59 42 L55.5 42" fill="none" stroke={`url(#${copperLit})`} strokeWidth="2" strokeLinecap="round" />
            {/* Cast metallic wheels with copper hubs */}
            <circle cx="20.5" cy="45.5" r="7.2" fill={`url(#${pewterDeep})`} />
            <circle cx="20.5" cy="45.5" r="4.2" fill={`url(#${pewterLit})`} />
            <circle cx="20.5" cy="45.5" r="2" fill={`url(#${copperLit})`} />
            <circle cx="46.5" cy="45.5" r="7.2" fill={`url(#${pewterDeep})`} />
            <circle cx="46.5" cy="45.5" r="4.2" fill={`url(#${pewterLit})`} />
            <circle cx="46.5" cy="45.5" r="2" fill={`url(#${copperLit})`} />
          </g>
        )}

        {/* 5. ZAMBEZI CRUISER — Cast copper hull & pewter river launch */}
        {(tokenId === 'crown' || tokenId === 'boat') && (
          <g>
            {/* Flared hull */}
            <path d="M6.5 37.5 L57.5 37.5 L49.5 49.5 L14.5 49.5 Z" fill={`url(#${copperLit})`} />
            {/* Lower hull waterline shadow */}
            <path d="M11 44 L53 44 L49.5 49.5 L14.5 49.5 Z" fill={`url(#${copperDeep})`} opacity="0.85" />
            {/* Polished pewter gunwale trim */}
            <path d="M8 38.5 L56 38.5" stroke={`url(#${pewterLit})`} strokeWidth="2" strokeLinecap="round" />
            {/* Cabin superstructure */}
            <path d="M19 37.5 L22 25.5 L43 25.5 L46 37.5 Z" fill={`url(#${pewterLit})`} />
            <path d="M35 25.5 L43 25.5 L46 37.5 L38 37.5 Z" fill={`url(#${pewterMid})`} opacity="0.55" />
            {/* Brass sun-canopy */}
            <path d="M16.5 25.5 L47.5 25.5 L44.5 20.5 L19.5 20.5 Z" fill={`url(#${copperLit})`} />
            <line x1="20" y1="21.5" x2="44" y2="21.5" stroke="#fff0de" strokeWidth="0.9" opacity="0.7" />
            {/* Recessed portholes with brass bezels */}
            <circle cx="26.5" cy="31.5" r="2.6" fill="#232a33" stroke={`url(#${copperLit})`} strokeWidth="1" />
            <circle cx="36.5" cy="31.5" r="2.6" fill="#232a33" stroke={`url(#${copperLit})`} strokeWidth="1" />
            {/* Aft funnel */}
            <path d="M29.5 20.5 L30.5 13 L35.5 13 L36.5 20.5 Z" fill={`url(#${pewterLit})`} />
            <rect x="30.2" y="14.5" width="5.6" height="2" fill={`url(#${copperLit})`} />
          </g>
        )}

        {/* 6. PROFLIGHT JET — Slept-wing die-cast twin-engine aircraft */}
        {tokenId === 'plane' && (
          <g>
            {/* Swept main wings */}
            <path d="M32 22 L58 37.5 L56.5 41.5 L32 34 L7.5 41.5 L6 37.5 Z" fill={`url(#${pewterLit})`} />
            <path d="M32 22 L58 37.5 L56.5 41.5 L32 34 Z" fill={`url(#${pewterMid})`} opacity="0.45" />
            {/* Horizontal copper tailplane */}
            <path d="M32 45.5 L44 53 L42.5 56 L32 51.8 L21.5 56 L20 53 Z" fill={`url(#${copperLit})`} />
            {/* Twin copper engine nacelles */}
            <rect x="19" y="28.5" width="4.4" height="9" rx="2.2" fill={`url(#${copperLit})`} />
            <rect x="40.6" y="28.5" width="4.4" height="9" rx="2.2" fill={`url(#${copperLit})`} />
            {/* Sculpted cylindrical fuselage */}
            <path
              d="M32 7 C35.8 7 37.2 15.5 37.2 28 L35 51 L32 55.5 L29 51 L26.8 28 C26.8 15.5 28.2 7 32 7 Z"
              fill={`url(#${pewterLit})`}
            />
            {/* Fuselage specular spine */}
            <path
              d="M31.2 9.5 C30 13 29.8 22 30.4 47 L31.8 49 L31.6 10 Z"
              fill={`url(#${specular})`}
              opacity="0.72"
            />
            {/* Smoked wrap-around cockpit visor */}
            <path d="M29.2 15.5 Q32 12.2 34.8 15.5 L34.2 18.2 Q32 16.5 29.8 18.2 Z" fill="#1e252e" />
            {/* Vertical tail fin */}
            <path d="M31.4 44 L32.6 44 L32.4 55 L31.6 55 Z" fill={`url(#${pewterDeep})`} />
          </g>
        )}
      </svg>
    </div>
  );
};
