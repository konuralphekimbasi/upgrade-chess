import React, { useMemo } from 'react';
import type { Color, PieceSymbol } from '../types/game';

/**
 * 16x16 Pixel-Art Chess Piece Sprites
 * Legend:
 *  . = transparent
 *  O = dark pixel outline
 *  H = bright pixel highlight
 *  M = main body fill
 *  S = shadow pixel fill
 *  A = accent / gem / detail pixel
 */
const PIECE_SPRITES: Record<PieceSymbol, readonly string[]> = {
  p: [
    '................',
    '................',
    '......OOOO......',
    '.....OHMMMO.....',
    '.....OHMMSO.....',
    '.....OMMSSO.....',
    '......OOOO......',
    '.....OHMMSO.....',
    '......OMSO......',
    '.....OHMMSO.....',
    '.....OMMSSO.....',
    '....OHMMSSSO....',
    '...OHMMMMSSSO...',
    '...OOOOOOOOOO...',
    '..OHMMMMMMSSSO..',
    '..OOOOOOOOOOOO..',
  ],
  r: [
    '................',
    '..OOO.OOOO.OOO..',
    '..OHO.OHMO.OSO..',
    '..OHMMMMMMMMSO..',
    '...OHMMMMMSSO...',
    '....OOOOOOOO....',
    '....OHMMMSSO....',
    '....OHMMMSSO....',
    '....OHMMMSSO....',
    '....OHMMMSSO....',
    '....OHMMMSSO....',
    '...OHMMMMMSSO...',
    '...OHMMMMMSSO...',
    '..OOOOOOOOOOOO..',
    '..OHMMMMMMMSSO..',
    '.OOOOOOOOOOOOOO.',
  ],
  n: [
    '................',
    '......OOO.......',
    '.....OHMOO......',
    '....OHMMMSO.....',
    '...OHAMMMSSO....',
    '..OHMMMMMMSSO...',
    '..OHMOOOMMSSO...',
    '...OO..OHMSSO...',
    '......OHMMSSO...',
    '.....OHMMMSSO...',
    '....OHMMMMSSO...',
    '....OHMMMMSSO...',
    '...OHMMMMMSSO...',
    '..OOOOOOOOOOOO..',
    '..OHMMMMMMMSSO..',
    '.OOOOOOOOOOOOOO.',
  ],
  b: [
    '.......OO.......',
    '......OHSO......',
    '.......OO.......',
    '.....OOHMOO.....',
    '....OHMMMSSO....',
    '...OHMMAMSSSO...',
    '...OHMAAAMSSO...',
    '...OHMMAMSSSO...',
    '....OHMMMSSO....',
    '.....OOOOOO.....',
    '.....OHMSSO.....',
    '....OHMMMSSO....',
    '...OHMMMMMSSO...',
    '..OOOOOOOOOOOO..',
    '..OHMMMMMMMSSO..',
    '.OOOOOOOOOOOOOO.',
  ],
  q: [
    '.......OO.......',
    '..O...OAAO...O..',
    '.OAO..OHSO..OAO.',
    '..OHO.OHSO.OSO..',
    '..OHMOOHMOOMSO..',
    '..OHMMMMMMMSSO..',
    '...OHMMMMMSSO...',
    '...OOMAAAAMOO...',
    '....OHMMMSSO....',
    '....OHMMMSSO....',
    '...OHMMMMMSSO...',
    '...OHMMMMMSSO...',
    '..OHMMMMMMMSSO..',
    '..OOOOOOOOOOOO..',
    '..OHMMMMMMMSSO..',
    '.OOOOOOOOOOOOOO.',
  ],
  k: [
    '......OOOO......',
    '......OAAO......',
    '....OOAAAAOO....',
    '....OOAAAAOO....',
    '......OAAO......',
    '...OOOOOOOOOO...',
    '..OHMMMMMMMSSO..',
    '..OHMMMAAMMSSO..',
    '...OHMMMMMSSO...',
    '....OOOOOOOO....',
    '....OHMMMSSO....',
    '...OHMMMMMSSO...',
    '..OHMMMMMMMSSO..',
    '..OOOOOOOOOOOO..',
    '..OHMMMMMMMSSO..',
    '.OOOOOOOOOOOOOO.',
  ],
};

const PALETTES: Record<Color, Record<string, string>> = {
  // White: crisp cream/ivory with dark pixel outline (never affected by square color)
  w: {
    O: '#120b1e',
    H: '#ffffff',
    M: '#f7f0dc',
    S: '#cbb88e',
    A: '#f59e0b',
  },
  // Black: deep navy/black with vivid silver-lavender pixel highlights
  b: {
    O: '#05030a',
    H: '#c4b5fd',
    M: '#221e3f',
    S: '#100d22',
    A: '#e2e8f0',
  },
};

interface PixelRect {
  x: number;
  y: number;
  w: number;
  fill: string;
}

function buildRunLengthRects(
  sprite: readonly string[],
  palette: Record<string, string>,
): PixelRect[] {
  const rects: PixelRect[] = [];
  for (let y = 0; y < sprite.length; y++) {
    const row = sprite[y];
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      const fill = palette[ch];
      if (!fill) {
        x += 1;
        continue;
      }
      let run = 1;
      while (x + run < row.length && row[x + run] === ch) {
        run += 1;
      }
      rects.push({ x, y, w: run, fill });
      x += run;
    }
  }
  return rects;
}

const ICE_PIECE_PALETTE: Record<string, string> = {
  O: '#082f49', // deep glacial outline
  H: '#ffffff', // crisp white frost highlight
  M: '#bae6fd', // bright ice blue body
  S: '#0284c7', // deep ice shadow
  A: '#38bdf8', // vivid cyan crystal accent
};

const CHARRED_PIECE_PALETTE: Record<string, string> = {
  O: '#09090b', // dark soot outline
  H: '#a1a1aa', // ashen light grey
  M: '#52525b', // charred mid grey
  S: '#27272a', // burnt dark charcoal
  A: '#71717a', // dull ash detail
};

const STONE_PIECE_PALETTES: Record<Color, Record<string, string>> = {
  // White piece petrified: crisp medium-dark granite gray (#71717a - #52525b)
  w: {
    O: '#18181b',
    H: '#a1a1aa',
    M: '#71717a',
    S: '#52525b',
    A: '#d4d4d8',
  },
  // Black piece petrified: unmistakably distinct dark-gray stone statue (#6b7280 / #52525b) with bright stone bevels
  b: {
    O: '#18181b',
    H: '#d4d4d8',
    M: '#6b7280',
    S: '#52525b',
    A: '#a1a1aa',
  },
};

interface PixelPieceSvgProps {
  type: PieceSymbol;
  color: Color;
  ice?: boolean;
  charred?: boolean;
  stone?: boolean;
  className?: string;
}

export const PixelPieceSvg: React.FC<PixelPieceSvgProps> = ({
  type,
  color,
  ice = false,
  charred = false,
  stone = false,
  className = 'w-full h-full',
}) => {
  const rects = useMemo(
    () =>
      buildRunLengthRects(
        PIECE_SPRITES[type],
        ice
          ? ICE_PIECE_PALETTE
          : charred
            ? CHARRED_PIECE_PALETTE
            : stone
              ? STONE_PIECE_PALETTES[color]
              : PALETTES[color],
      ),
    [type, color, ice, charred, stone],
  );

  return (
    <svg
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      className={`${className} pixelated opacity-100 mix-blend-normal select-none pointer-events-none`}
      style={{ filter: 'none', mixBlendMode: 'normal', opacity: 1, forcedColorAdjust: 'none' }}
      aria-hidden="true"
    >
      {rects.map((r, idx) => (
        <rect
          key={idx}
          x={r.x}
          y={r.y}
          width={r.w}
          height={1}
          fill={r.fill}
          fillOpacity={1}
          style={{ fill: r.fill, opacity: 1 }}
        />
      ))}
    </svg>
  );
};

/* ============================================================================
 * 12x12 / 16x16 RETRO PIXEL-ART ICONS (Coin, Shield, Sword, Bolt, Crown)
 * ============================================================================ */

const COIN_SPRITE = [
  '....OOOO....',
  '..OOHHHHOO..',
  '.OHHMMMMMMO.',
  '.OHMMHHMMSO.',
  'OHMMHMAMMSO.',
  'OHMMHMAMMSO.',
  'OHMMHMAMMSO.',
  'OHMMHMAMMSO.',
  '.OMMMMMMSSO.',
  '.OMMMSSSSSO.',
  '..OOSSSSOO..',
  '....OOOO....',
];

const COIN_PALETTE: Record<string, string> = {
  O: '#1a0e05',
  H: '#fef9c3',
  M: '#facc15',
  S: '#ca8a04',
  A: '#f59e0b',
};

const SHIELD_SPRITE = [
  '.OOOOOOOOOO.',
  'OHHHHHHHHHSO',
  'OHMMMMMMMMMO',
  'OHMMHHHMMSSO',
  'OHMMHMAMMSSO',
  'OHMMHHHMMSSO',
  '.OHMMMMMSSO.',
  '.OHMMMMMSSO.',
  '..OHMMMSSO..',
  '...OHMSSO...',
  '....OSSO....',
  '.....OO.....',
];

const SHIELD_PALETTE: Record<string, string> = {
  O: '#081829',
  H: '#e0f2fe',
  M: '#38bdf8',
  S: '#0284c7',
  A: '#bae6fd',
};

const SWORD_SPRITE = [
  '.........OOO',
  '........OHHO',
  '.......OHHMO',
  '......OHHMO.',
  '.....OHHMO..',
  '.OO.OHHMO...',
  '.OAOOHMO....',
  '..OAAAO.....',
  '..OAAO......',
  '.OAMOAO.....',
  'OAMO..O.....',
  'OOO.........',
];

const SWORD_PALETTE: Record<string, string> = {
  O: '#1f0711',
  H: '#ffe4e6',
  M: '#fb7185',
  A: '#facc15',
};

const BOLT_SPRITE = [
  '......OOOO..',
  '.....OHHMO..',
  '....OHHMO...',
  '...OHHMO....',
  '..OHHHMOOOO.',
  '.OHHHHHHHMO.',
  '.OOOOOHHMO..',
  '.....OHMO...',
  '....OHMO....',
  '...OHMO.....',
  '..OHMO......',
  '..OOO.......',
];

const BOLT_PALETTE: Record<string, string> = {
  O: '#1c1005',
  H: '#fef08a',
  M: '#f59e0b',
};

const CROWN_SPRITE = [
  '................',
  '.OO....OO....OO.',
  'OAAO..OAAO..OAAO',
  '.OO...OHHO...OO.',
  '.OHMO.OHMO.OMSO.',
  '.OHMMOOHMOOMSSO.',
  '.OHMMMMMMMMMSSO.',
  '.OHMMAMMMAMMSSO.',
  '.OHMMMMMMMMMSSO.',
  '..OOOOOOOOOOOO..',
  '..OHMMMMMMMSSO..',
  '..OOOOOOOOOOOO..',
];

const CROWN_PALETTE: Record<string, string> = {
  O: '#1a0e05',
  H: '#fef9c3',
  M: '#facc15',
  S: '#b45309',
  A: '#f43f5e',
};

interface PixelIconProps {
  className?: string;
}

function renderPixelIcon(
  sprite: readonly string[],
  palette: Record<string, string>,
  w: number,
  h: number,
  className: string,
) {
  const rects = buildRunLengthRects(sprite, palette);
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      shapeRendering="crispEdges"
      className={`${className} pixelated select-none pointer-events-none shrink-0`}
      aria-hidden="true"
    >
      {rects.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
      ))}
    </svg>
  );
}

export const PixelCoinIcon: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(COIN_SPRITE, COIN_PALETTE, 12, 12, className);

export const PixelShieldIcon: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(SHIELD_SPRITE, SHIELD_PALETTE, 12, 12, className);

export const PixelSwordIcon: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(SWORD_SPRITE, SWORD_PALETTE, 12, 12, className);

export const PixelBoltIcon: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(BOLT_SPRITE, BOLT_PALETTE, 12, 12, className);

export const PixelCrownIcon: React.FC<PixelIconProps> = ({ className = 'w-8 h-8' }) =>
  renderPixelIcon(CROWN_SPRITE, CROWN_PALETTE, 16, 12, className);

const SOUND_ON_SPRITE = [
  '......OO....',
  '.....OHMO.GG',
  '....OHMOO..G',
  '.OOOHMOO.G.G',
  'OHHMMOO...GG',
  'OHHMMOO.G..G',
  'OHHMMOO.G..G',
  'OHHMMOO...GG',
  '.OOOHMOO.G.G',
  '....OHMOO..G',
  '.....OHMO.GG',
  '......OO....',
];

const SOUND_ON_PALETTE: Record<string, string> = {
  O: '#06040d',
  H: '#e2e8f0',
  M: '#94a3b8',
  G: '#4ade80',
};

const SOUND_OFF_SPRITE = [
  '......OO....',
  '.....OHMO...',
  '....OHMOO...',
  '.OOOHMOO.R.R',
  'OHHMMOO..R.R',
  'OHHMMOO...R.',
  'OHHMMOO...R.',
  'OHHMMOO..R.R',
  '.OOOHMOO.R.R',
  '....OHMOO...',
  '.....OHMO...',
  '......OO....',
];

const SOUND_OFF_PALETTE: Record<string, string> = {
  O: '#06040d',
  H: '#cbd5e1',
  M: '#64748b',
  R: '#fb7185',
};

const CROSSHAIR_SPRITE = [
  '.......OO.......',
  '..OOO..RR..OOO..',
  '.ORRO..RR..ORRO.',
  '.OR....RR....RO.',
  '.O..OOOOOOOO..O.',
  '....OR....RO....',
  '....O..RR..O....',
  'OORRR.RHH..RRROO',
  'OORRR..HHR.RRROO',
  '....O..RR..O....',
  '....OR....RO....',
  '.O..OOOOOOOO..O.',
  '.OR....RR....RO.',
  '.ORRO..RR..ORRO.',
  '..OOO..RR..OOO..',
  '.......OO.......',
];

const CROSSHAIR_PALETTE: Record<string, string> = {
  O: '#14040a',
  R: '#ef4444',
  H: '#fef08a',
};

export const PixelSoundOnIcon: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(SOUND_ON_SPRITE, SOUND_ON_PALETTE, 12, 12, className);

export const PixelSoundOffIcon: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(SOUND_OFF_SPRITE, SOUND_OFF_PALETTE, 12, 12, className);

export const PixelCrosshairIcon: React.FC<PixelIconProps> = ({
  className = 'w-full h-full',
}) => renderPixelIcon(CROSSHAIR_SPRITE, CROSSHAIR_PALETTE, 16, 16, className);

/* ============================================================================
 * 12x12 GLEAMING SILVER PIXEL-ART FORK ICON (For Knight "FORK!!!" Taunt)
 * ============================================================================ */
const FORK_SPRITE = [
  '.O..OO..O...',
  '.OH.OH..OH..',
  '.OH.OH..OH..',
  '.OM.OM..OM..',
  '.OHMMMMMMO..',
  '..OHMMMMO...',
  '...OOMOO....',
  '....OHMO....',
  '....OMSO....',
  '....OHMO....',
  '....OMSO....',
  '....OOOO....',
];

const FORK_PALETTE: Record<string, string> = {
  O: '#0b0817',
  H: '#ffffff',
  M: '#e2e8f0',
  S: '#94a3b8',
};

export const PixelForkIcon: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(FORK_SPRITE, FORK_PALETTE, 12, 12, className);

/* ============================================================================
 * 12x12 MEDIEVAL WOODEN CHARIOT WHEEL (For Wheeled Castling Rook)
 * Thin iron outer band (#3f3f46), warm oak felloe & 4 wooden spokes
 * (#78350f / #92400e / #b45309), open transparent gaps, and iron center hub.
 * ============================================================================ */
const WHEEL_SPRITE = [
  '...OIIIIO...',
  '..IWWLLWWI..',
  '.IW..LW..WI.',
  'OW...LW...WO',
  'IW...DW...WI',
  'ILLWDMMDWWLI',
  'IWWDMHHMDWWI',
  'IW...WD...WI',
  'OW...WD...WO',
  '.IW..WD..WI.',
  '..IWWDDWWI..',
  '...OIIIIO...',
];

const WHEEL_PALETTE: Record<string, string> = {
  O: '#18181b', // dark iron corner contour / rivets
  I: '#3f3f46', // thin iron/steel outer tire band
  D: '#78350f', // deep oak wood shadow
  W: '#92400e', // warm medieval oak wood
  L: '#b45309', // sunlit oak spoke highlight (makes rotation super clear!)
  M: '#52525b', // iron axle hub ring
  H: '#d4d4d8', // steel center axle pin
};

export const PixelWheelSvg: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(WHEEL_SPRITE, WHEEL_PALETTE, 12, 12, className);

/* ============================================================================
 * 12x12 PIXEL-ART LANDMINE ICON (Mayın — 2 Coin)
 * ============================================================================ */
const MINE_SPRITE = [
  '.....OO.....',
  '....ORRO....',
  '...OORROO...',
  '.OO.OOOO.OO.',
  '.OMMMMMMMMO.',
  'OMHHMMMMSSMO',
  'OMMMORROMMMO',
  'OMMMORROMMMO',
  'OMMMSSSSSSMO',
  '.OSSSSSSSSO.',
  '..OOOOOOOO..',
  '............',
];

const MINE_PALETTE: Record<string, string> = {
  O: '#18181b',
  M: '#52525b',
  H: '#a1a1aa',
  S: '#27272a',
  R: '#ef4444',
};

export const PixelMineIcon: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(MINE_SPRITE, MINE_PALETTE, 12, 12, className);

/* ============================================================================
 * 12x12 PIXEL-ART FREEZE CRYSTAL ICON (Dondurma — 3 Coin)
 * ============================================================================ */
const FREEZE_SPRITE = [
  '.....OO.....',
  '....OHHO....',
  '.OO.OBBO.OO.',
  '.OHOBBBBOHO.',
  '..OBHBBHBO..',
  'OOBBHWWBHBOO',
  'OOBBHWWBHBOO',
  '..OBHBBHBO..',
  '.OSOBBBBOSO.',
  '.OO.OSSO.OO.',
  '....OSSO....',
  '.....OO.....',
];

const FREEZE_PALETTE: Record<string, string> = {
  O: '#082f49',
  B: '#38bdf8',
  H: '#bae6fd',
  W: '#ffffff',
  S: '#0284c7',
};

export const PixelFreezeIcon: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(FREEZE_SPRITE, FREEZE_PALETTE, 12, 12, className);

/* ============================================================================
 * 12x12 PIXEL-ART RADAR / SPY ICON (Radar — 1 Coin)
 * ============================================================================ */
const RADAR_SPRITE = [
  '...OOOOOO...',
  '.OOGGGGGGOO.',
  '.OGDDGGDDGO.',
  'OGDGGGYGGDGO',
  'OGDGDDYGGDGO',
  'OGGGDDYGGYGO',
  'OGGGGGYGGGGO',
  'OGDGGGDGGDGO',
  'OGDGGGGGGDGO',
  '.OGDDGGDDGO.',
  '.OOGGGGGGOO.',
  '...OOOOOO...',
];

const RADAR_PALETTE: Record<string, string> = {
  O: '#052e16',
  G: '#22c55e',
  D: '#15803d',
  Y: '#facc15',
};

export const PixelRadarIcon: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(RADAR_SPRITE, RADAR_PALETTE, 12, 12, className);

/* ============================================================================
 * 12x12 PIXEL-ART DECOY GOLD MINE ICON (Sahte Maden — 1 Coin, Gold Coin + "?")
 * ============================================================================ */
const DECOY_MINE_SPRITE = [
  '...OOOOOO...',
  '..OYYYYYYO..',
  '.OYYQQQQYYO.',
  'OYYQYYYYQYYO',
  'OYYYYYYQYYYO',
  'OYYYYYQYYYYO',
  'OYYYYYQYYYYO',
  'OYYYYYYYYYYO',
  'OYYYYYQYYYYO',
  '.OYYYYYYYYO.',
  '..OSSSSSSO..',
  '...OOOOOO...',
];

const DECOY_MINE_PALETTE: Record<string, string> = {
  O: '#18181b',
  Y: '#facc15',
  S: '#ca8a04',
  Q: '#1c1917',
};

export const PixelDecoyMineIcon: React.FC<PixelIconProps> = ({ className = 'w-4 h-4' }) =>
  renderPixelIcon(DECOY_MINE_SPRITE, DECOY_MINE_PALETTE, 12, 12, className);

/* ============================================================================
 * 16x16 PIXEL-ART GOLD MINE SPRITE (Replaces Pawn when upgraded to Altın Madeni)
 * Features glowing gold ingots, a crossed pixel pickaxe, and team-colored cart/base
 * ============================================================================ */
const GOLD_MINE_SPRITE = [
  '.........OOO....',
  '..S.....OIIIO...',
  '.SSS...OIIWIIO..',
  '..S....OOOWOOO..',
  '......OO.OWO....',
  '.....OGG.OWO....',
  '....OGHHGOWO....',
  '...OGHGGGOO.G...',
  '..OGHGGHGGOGHO..',
  '..OGGGGGGGGGGO..',
  '.OOOOOOOOOOOOOO.',
  '.OBBBBBBBBBBBBO.',
  '.OBTTBBBBBBTTBO.',
  '.OBBBBBBBBBBBBO.',
  '..OOOOOOOOOOOO..',
  '...OO......OO...',
];

const GOLD_MINE_PALETTES: Record<Color, Record<string, string>> = {
  // White owner: warm cream-gold cart base with bright emerald & gold ingots
  w: {
    O: '#140c1f',
    G: '#facc15', // gold ingot
    H: '#fef9c3', // gold highlight
    S: '#fef08a', // sparkle
    I: '#cbd5e1', // pickaxe iron head
    W: '#a16207', // pickaxe wood handle
    B: '#f7d98b', // white team cart body
    T: '#c9973e', // white team cart trim
  },
  // Black owner: deep navy/anthracite cart base with lavender trim & gold ingots
  b: {
    O: '#07040f',
    G: '#facc15', // gold ingot
    H: '#fef9c3', // gold highlight
    S: '#fef08a', // sparkle
    I: '#e2e8f0', // pickaxe iron head
    W: '#b45309', // pickaxe wood handle
    B: '#2d2952', // black team cart body
    T: '#c4b5fd', // black team lavender trim
  },
};

const ICE_GOLD_MINE_PALETTE: Record<string, string> = {
  O: '#082f49',
  G: '#bae6fd',
  H: '#ffffff',
  S: '#ffffff',
  I: '#e0f2fe',
  W: '#38bdf8',
  B: '#38bdf8',
  T: '#0284c7',
};

export const PixelGoldMineSvg: React.FC<{
  color: Color;
  ice?: boolean;
  className?: string;
}> = ({ color, ice = false, className = 'w-full h-full' }) => {
  const rects = useMemo(
    () =>
      buildRunLengthRects(
        GOLD_MINE_SPRITE,
        ice ? ICE_GOLD_MINE_PALETTE : GOLD_MINE_PALETTES[color],
      ),
    [color, ice],
  );

  return (
    <svg
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      className={`${className} pixelated opacity-100 mix-blend-normal select-none pointer-events-none`}
      style={{ filter: 'none', mixBlendMode: 'normal', opacity: 1, forcedColorAdjust: 'none' }}
      aria-hidden="true"
    >
      {rects.map((r, idx) => (
        <rect
          key={idx}
          x={r.x}
          y={r.y}
          width={r.w}
          height={1}
          fill={r.fill}
          fillOpacity={1}
          style={{ fill: r.fill, opacity: 1 }}
        />
      ))}
    </svg>
  );
};
