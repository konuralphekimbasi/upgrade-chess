import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import {
  getEligibleSquaresForUpgrade,
  getLegalMovesForSquare,
} from '../logic/upgradeEngine';
import {
  getTopMoves as defaultGetTopMoves,
  STOCKFISH_MOVETIME_MS,
  STOCKFISH_TIMEOUT_MS,
  type StockfishCandidate,
  type TopMovesProvider,
} from './stockfishEngine';
import type {
  CheckmateDangerState,
  Color,
  DoubleStepState,
  FrozenTrapEntry,
  GameMode,
  GameState,
  PieceUpgrade,
  PromotionPiece,
  UpgradeType,
} from '../types/game';

export type BotAction =
  | { type: 'BUY_UPGRADE'; upgradeType: UpgradeType; square: Square }
  | { type: 'MAKE_MOVE'; from: Square; to: Square; promotion?: PromotionPiece }
  | { type: 'CONCEDE_CHECKMATE_DANGER' };

/**
 * Fair-play memory of information the bot legitimately uncovered via its own Radar scans.
 * Always reset cleanly on `New Game` and when switching `GameMode`.
 */
export interface BotMemory {
  /** Enemy squares already scanned with Radar so the bot doesn't waste coins re-scanning */
  scannedEnemySquares: Set<Square>;
  /** Enemy mines confirmed as REAL gold_mine (scanned and NOT in radarRevealedEnemyDecoys) */
  knownRealEnemyGoldMines: Set<Square>;
  /** Enemy mines confirmed as FAKE decoyGoldMine via Radar (bot avoids raiding these!) */
  knownFakeEnemyDecoys: Set<Square>;
  /** Enemy squares confirmed via Radar to hold a hidden Shield */
  knownEnemyShields: Set<Square>;
  /** Enemy landmine squares confirmed via Radar (bot avoids stepping onto them) */
  knownEnemyLandmines: Set<Square>;
}

export function createInitialBotMemory(): BotMemory {
  return {
    scannedEnemySquares: new Set<Square>(),
    knownRealEnemyGoldMines: new Set<Square>(),
    knownFakeEnemyDecoys: new Set<Square>(),
    knownEnemyShields: new Set<Square>(),
    knownEnemyLandmines: new Set<Square>(),
  };
}

/**
 * Strictly sanitized game state visible to a bot playing `botColor`.
 * Fair-play guarantee: NEVER exposes the human opponent's hidden `shield`,
 * `armor_piercing`, `double_step`, `landmine`, or unrevealed `decoyGoldMine` data.
 */
export interface BotVisibleView {
  fen: string;
  turn: Color;
  turnNumber: number;
  botColor: Color;
  botCoins: number;
  enemyCoins: number;
  botShieldUsed: boolean;
  inCheck: boolean;
  doubleStep: DoubleStepState | null;
  checkmateDanger: CheckmateDangerState | null;
  /** Bot's own piece modifiers */
  ownModifiers: Record<string, PieceUpgrade[]>;
  /** Squares of bot's own secret landmines */
  ownLandmines: Square[];
  /** Squares of bot's own decoy gold mines */
  ownDecoyGoldMines: Square[];
  /** Publicly visible enemy gold mines (real + unrevealed decoys merged identically) */
  enemyPublicGoldMines: Square[];
  /** Enemy piece modifiers explicitly uncovered via Radar */
  radarRevealedEnemyModifiers: Record<string, PieceUpgrade[]>;
  /** Enemy squares the bot has already scanned via Radar */
  radarScannedEnemySquares: Square[];
  /** Enemy landmine squares explicitly uncovered via Radar */
  radarRevealedEnemyLandmines: Square[];
  /** Enemy decoy gold mine squares explicitly exposed via Radar */
  radarRevealedEnemyDecoys: Square[];
  /** Publicly visible 1-turn frozen/stunned pieces on the board */
  frozenByTrap: Record<string, FrozenTrapEntry>;
  /**
   * All legal moves for `botColor` already filtered through the game's rule engine
   * (automatically excludes frozen, landmine-stunned, gold_mine, and decoyGoldMine pieces).
   */
  legalMoves: Move[];
  /** Rule-checked eligible targets for market actions */
  eligibleGoldMinePawns: Square[];
  eligibleDecoyGoldMinePawns: Square[];
  eligibleShieldSquares: Square[];
  eligibleArmorPiercingSquares: Square[];
  eligibleLandmineSquares: Square[];
  eligibleFreezeTargets: Square[];
  eligibleRadarTargets: Square[];
}

export interface BotDecisionOptions {
  /** Which color the bot is playing (defaults to 'b', supports 'w' when player picks Black) */
  botColor?: Color;
  alreadyBoughtThisTurn?: boolean;
  memory?: BotMemory;
  rng?: () => number;
  /** Optional Stockfish MultiPV provider override (used for unit tests) */
  topMovesProvider?: TopMovesProvider;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 300,
  b: 300,
  r: 500,
  q: 900,
  k: 0,
};

const INNER_CENTER = new Set<string>(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set<string>([
  'c3', 'd3', 'e3', 'f3',
  'c4', 'f4',
  'c5', 'f5',
  'c6', 'd6', 'e6', 'f6',
]);
const STRATEGIC_BLACK_MINE_SQUARES: readonly Square[] = [
  'd5', 'e5', 'c5', 'f5', 'd6', 'e6', 'c6', 'f6', 'b5', 'g5',
];
const STRATEGIC_WHITE_MINE_SQUARES: readonly Square[] = [
  'd4', 'e4', 'c4', 'f4', 'd3', 'e3', 'c3', 'f3', 'b4', 'g4',
];
const SAFE_MINE_PAWN_FILES = new Set<string>(['a', 'b', 'g', 'h', 'c', 'f']);

function isAdvancedForColor(sq: Square, color: Color): boolean {
  const r = Number(sq[1]);
  return color === 'w' ? r >= 3 : r <= 6;
}

function isInvadingBotHalf(sq: Square, botColor: Color): boolean {
  const r = Number(sq[1]);
  return botColor === 'w' ? r <= 4 : r >= 5;
}

function isCentralAdvance(sq: Square, enemyColor: Color): boolean {
  const r = Number(sq[1]);
  return enemyColor === 'w' ? r >= 4 : r <= 5;
}

/* ============================================================================
 * PIECE-SQUARE TABLES (From White's perspective: row 0 = rank 8, row 7 = rank 1)
 * Mirrored vertically for Black (`row = 7 - rowIndex`) so both sides share exact geometry.
 * ============================================================================ */
const PST_PAWN: readonly number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [14, 14, 22, 32, 32, 22, 14, 14],
  [6, 6, 12, 28, 28, 12, 6, 6],
  [0, 0, 4, 24, 24, 4, 0, 0],
  [4, -4, -8, 2, 2, -8, -4, 4],
  [4, 10, 10, -18, -18, 10, 10, 4],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const PST_KNIGHT: readonly number[][] = [
  [-50, -38, -30, -30, -30, -30, -38, -50],
  [-38, -20, 0, 4, 4, 0, -20, -38],
  [-30, 4, 14, 18, 18, 14, 4, -30],
  [-30, 6, 18, 24, 24, 18, 6, -30],
  [-30, 4, 18, 24, 24, 18, 4, -30],
  [-30, 6, 12, 16, 16, 12, 6, -30],
  [-38, -20, 0, 6, 6, 0, -20, -38],
  [-50, -38, -30, -30, -30, -30, -38, -50],
];

const PST_BISHOP: readonly number[][] = [
  [-20, -10, -10, -10, -10, -10, -10, -20],
  [-10, 4, 0, 0, 0, 0, 4, -10],
  [-10, 4, 10, 14, 14, 10, 4, -10],
  [-10, 6, 12, 16, 16, 12, 6, -10],
  [-10, 4, 14, 16, 16, 14, 4, -10],
  [-10, 10, 10, 12, 12, 10, 10, -10],
  [-10, 8, 0, 0, 0, 0, 8, -10],
  [-20, -10, -10, -10, -10, -10, -10, -20],
];

const PST_ROOK: readonly number[][] = [
  [0, 0, 4, 6, 6, 4, 0, 0],
  [10, 16, 16, 18, 18, 16, 16, 10],
  [-4, 0, 0, 0, 0, 0, 0, -4],
  [-4, 0, 0, 0, 0, 0, 0, -4],
  [-4, 0, 0, 0, 0, 0, 0, -4],
  [-4, 0, 0, 0, 0, 0, 0, -4],
  [-4, 0, 0, 0, 0, 0, 0, -4],
  [0, 0, 2, 8, 8, 2, 0, 0],
];

const PST_QUEEN: readonly number[][] = [
  [-20, -10, -10, -4, -4, -10, -10, -20],
  [-10, 0, 2, 2, 2, 2, 0, -10],
  [-10, 2, 6, 8, 8, 6, 2, -10],
  [-4, 2, 8, 10, 10, 8, 2, -4],
  [-4, 2, 8, 10, 10, 8, 2, -4],
  [-10, 4, 6, 8, 8, 6, 2, -10],
  [-10, 0, 4, 2, 2, 0, 0, -10],
  [-20, -10, -10, -4, -4, -10, -10, -20],
];

const PST_KING_MID: readonly number[][] = [
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-20, -30, -30, -40, -40, -30, -30, -20],
  [-10, -20, -20, -20, -20, -20, -20, -10],
  [16, 18, 0, -4, -4, 0, 18, 16],
  [20, 30, 12, 0, 0, 10, 30, 20],
];

const PST_KING_END: readonly number[][] = [
  [-40, -25, -20, -15, -15, -20, -25, -40],
  [-25, -10, 0, 5, 5, 0, -10, -25],
  [-20, 0, 16, 22, 22, 16, 0, -20],
  [-15, 5, 22, 30, 30, 22, 5, -15],
  [-15, 5, 22, 30, 30, 22, 5, -15],
  [-20, 0, 16, 22, 22, 16, 0, -20],
  [-25, -10, 0, 5, 5, 0, -10, -25],
  [-40, -25, -20, -15, -15, -20, -25, -40],
];

const KNIGHT_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];

/**
 * Returns whether `mode` has an active bot implementation.
 * All 4 bot tiers (`bot-easy`, `bot-medium`, `bot-hard`, `bot-extra-hard`) are active.
 */
export function isBotModeActive(mode: GameMode): boolean {
  return mode !== '2p';
}

/** Natural thinking delay (650ms – 1150ms) so prior animations and SFX finish cleanly. */
export function getBotThinkDelayMs(
  _mode: GameMode,
  rng: () => number = Math.random,
): number {
  return 650 + Math.floor(rng() * 501);
}

/**
 * Updates `memory` exclusively from Radar-revealed information inside `view`.
 * Prunes squares whose pieces/mines have vanished from the board.
 */
export function syncBotMemoryFromView(memory: BotMemory, view: BotVisibleView): void {
  const chess = new Chess(view.fen);
  const enemyColor: Color = view.botColor === 'w' ? 'b' : 'w';

  // Record every square uncovered by Radar
  for (const sq of view.radarScannedEnemySquares) {
    memory.scannedEnemySquares.add(sq);
  }
  for (const sq of view.radarRevealedEnemyDecoys) {
    memory.scannedEnemySquares.add(sq);
    memory.knownFakeEnemyDecoys.add(sq);
    memory.knownRealEnemyGoldMines.delete(sq);
  }
  for (const sq of view.radarRevealedEnemyLandmines) {
    memory.knownEnemyLandmines.add(sq);
  }

  // Re-evaluate enemy Shields from Radar reveals
  memory.knownEnemyShields.clear();
  for (const [sq, mods] of Object.entries(view.radarRevealedEnemyModifiers)) {
    if (mods.some((m) => m.type === 'shield')) {
      memory.knownEnemyShields.add(sq as Square);
    }
  }

  // Any enemy public gold mine that was Radar-scanned and NOT exposed as a decoy is confirmed REAL!
  const publicMineSet = new Set(view.enemyPublicGoldMines);
  for (const sq of memory.scannedEnemySquares) {
    if (publicMineSet.has(sq) && !memory.knownFakeEnemyDecoys.has(sq)) {
      memory.knownRealEnemyGoldMines.add(sq);
    }
  }

  // Prune stale entries when the enemy piece/mine is no longer on that square
  for (const sq of Array.from(memory.knownFakeEnemyDecoys)) {
    const p = chess.get(sq);
    if (!p || p.color !== enemyColor || p.type !== 'p') {
      memory.knownFakeEnemyDecoys.delete(sq);
      memory.scannedEnemySquares.delete(sq);
    }
  }
  for (const sq of Array.from(memory.knownRealEnemyGoldMines)) {
    if (!publicMineSet.has(sq)) {
      memory.knownRealEnemyGoldMines.delete(sq);
    }
  }
  for (const sq of Array.from(memory.knownEnemyLandmines)) {
    if (!view.radarRevealedEnemyLandmines.includes(sq)) {
      memory.knownEnemyLandmines.delete(sq);
    }
  }
  for (const sq of Array.from(memory.scannedEnemySquares)) {
    const p = chess.get(sq);
    if (!p || p.color !== enemyColor) {
      memory.scannedEnemySquares.delete(sq);
    }
  }
}

/**
 * Builds a fair-play `BotVisibleView` from `GameState` for `botColor`.
 * Any hidden opponent information not uncovered by Radar is stripped out.
 */
export function buildBotVisibleView(state: GameState, botColor: Color): BotVisibleView {
  const chess = new Chess(state.fen);
  const enemyColor: Color = botColor === 'w' ? 'b' : 'w';
  const radar = state.radarReveals[botColor];

  const ownModifiers: Record<string, PieceUpgrade[]> = {};
  const radarRevealedEnemyModifiers: Record<string, PieceUpgrade[]> = {};
  const enemyPublicGoldMinesSet = new Set<Square>();
  const legalMoves: Move[] = [];

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      const sq = cell.square;
      const mods = state.pieceModifiers[sq] ?? [];

      if (cell.color === botColor) {
        if (mods.length > 0) {
          ownModifiers[sq] = mods.map((m) => ({ ...m }));
        }
        // Uses engine's rule filter (blocks frozen, mine-stunned, gold_mine, decoyGoldMine)
        if (state.turn === botColor) {
          const sqMoves = getLegalMovesForSquare(state, sq);
          if (sqMoves.length > 0) {
            legalMoves.push(...sqMoves);
          }
        }
      } else {
        // Enemy piece: only expose public gold_mine (merged with decoys) or Radar-revealed buffs
        if (mods.some((m) => m.type === 'gold_mine')) {
          enemyPublicGoldMinesSet.add(sq);
        }
        if (radar.squares.includes(sq) && mods.length > 0) {
          radarRevealedEnemyModifiers[sq] = mods.map((m) => ({ ...m }));
        }
      }
    }
  }

  // Merge unrevealed enemy decoyGoldMines into enemyPublicGoldMines so bot cannot distinguish them
  for (const decoy of Object.values(state.decoyGoldMines)) {
    if (decoy.owner === enemyColor && !radar.decoys.includes(decoy.square)) {
      enemyPublicGoldMinesSet.add(decoy.square);
    }
  }

  const ownLandmines = Object.values(state.landmines)
    .filter((m) => m.owner === botColor)
    .map((m) => m.square);

  const ownDecoyGoldMines = Object.values(state.decoyGoldMines)
    .filter((d) => d.owner === botColor)
    .map((d) => d.square);

  const frozenByTrap: Record<string, FrozenTrapEntry> = {};
  for (const [sq, entry] of Object.entries(state.frozenByTrap)) {
    if (entry) frozenByTrap[sq] = { ...entry };
  }

  const isBotsTurn = state.turn === botColor;

  return {
    fen: state.fen,
    turn: state.turn,
    turnNumber: state.turnNumber,
    botColor,
    botCoins: state.scores[botColor],
    enemyCoins: state.scores[enemyColor],
    botShieldUsed: state.shieldPurchasedBy[botColor],
    inCheck: state.inCheck,
    doubleStep: state.doubleStep ? { ...state.doubleStep } : null,
    checkmateDanger: state.checkmateDanger ? { ...state.checkmateDanger } : null,
    ownModifiers,
    ownLandmines,
    ownDecoyGoldMines,
    enemyPublicGoldMines: Array.from(enemyPublicGoldMinesSet),
    radarRevealedEnemyModifiers,
    radarScannedEnemySquares: [...radar.squares],
    radarRevealedEnemyLandmines: [...radar.mines],
    radarRevealedEnemyDecoys: [...radar.decoys],
    frozenByTrap,
    legalMoves,
    eligibleGoldMinePawns: isBotsTurn ? getEligibleSquaresForUpgrade(state, 'gold_mine') : [],
    eligibleDecoyGoldMinePawns: isBotsTurn
      ? getEligibleSquaresForUpgrade(state, 'decoyGoldMine')
      : [],
    eligibleShieldSquares: isBotsTurn ? getEligibleSquaresForUpgrade(state, 'shield') : [],
    eligibleArmorPiercingSquares: isBotsTurn
      ? getEligibleSquaresForUpgrade(state, 'armor_piercing')
      : [],
    eligibleLandmineSquares: isBotsTurn ? getEligibleSquaresForUpgrade(state, 'landmine') : [],
    eligibleFreezeTargets: isBotsTurn ? getEligibleSquaresForUpgrade(state, 'freeze') : [],
    eligibleRadarTargets: isBotsTurn ? getEligibleSquaresForUpgrade(state, 'radar') : [],
  };
}

/** Deduplicates promotion variants (`from+to`) so move choices & search stay clean. */
function deduplicatePromotionMoves(moves: Move[]): Move[] {
  const seen = new Set<string>();
  const result: Move[] = [];
  for (const m of moves) {
    const key = `${m.from}-${m.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (m.promotion) {
      const queenPromo = moves.find(
        (cand) => cand.from === m.from && cand.to === m.to && cand.promotion === 'q',
      );
      result.push(queenPromo ?? m);
    } else {
      result.push(m);
    }
  }
  return result;
}

function pickRandom<T>(items: readonly T[], rng: () => number): T {
  const idx = Math.min(items.length - 1, Math.floor(rng() * items.length));
  return items[idx];
}

/**
 * Evaluates a chess position strictly from `botColor`'s perspective for `BOT: ORTA`
 * (Material + center control + basic development).
 */
export function evaluatePositionForBot(
  chess: Chess,
  botColor: Color,
  view?: BotVisibleView,
): number {
  if (chess.isCheckmate()) {
    return chess.turn() === botColor ? -100000 : 100000;
  }
  if (chess.isDraw() || chess.isStalemate()) {
    return 0;
  }

  let score = 0;

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      const sign = cell.color === botColor ? 1 : -1;
      const sq = cell.square;
      let val = PIECE_VALUES[cell.type];

      if (INNER_CENTER.has(sq)) {
        val += cell.type === 'p' || cell.type === 'n' || cell.type === 'b' ? 28 : 14;
      } else if (EXTENDED_CENTER.has(sq)) {
        val += cell.type === 'p' || cell.type === 'n' || cell.type === 'b' ? 12 : 6;
      }

      const rank = Number(sq[1]);
      if (cell.type === 'n' || cell.type === 'b') {
        const homeRank = cell.color === 'w' ? 1 : 8;
        if (rank !== homeRank) val += 10;
      }

      if (cell.type === 'p') {
        const advance = cell.color === 'w' ? rank - 2 : 7 - rank;
        if (advance > 0) val += advance * 4;
      }

      if (view && cell.color === botColor) {
        const mods = view.ownModifiers[sq];
        if (mods) {
          if (mods.some((m) => m.type === 'shield')) val += 35;
          if (mods.some((m) => m.type === 'gold_mine')) val += 15;
        }
      }

      score += sign * val;
    }
  }

  if (chess.inCheck()) {
    score += chess.turn() === botColor ? -20 : 20;
  }

  return score;
}

/**
 * Enhanced positional & tactical evaluation for `BOT: ZOR`:
 *  - Full Piece-Square Tables (pawn push, knight/bishop activity, king safety / endgame king)
 *  - Rook open & semi-open file control
 *  - Bishop pair bonus
 *  - Knight fork / multi-target tactical threat bonus
 */
export function evaluatePositionHard(
  chess: Chess,
  botColor: Color,
  view?: BotVisibleView,
): number {
  if (chess.isCheckmate()) {
    return chess.turn() === botColor ? -100000 : 100000;
  }
  if (chess.isDraw() || chess.isStalemate()) {
    return 0;
  }

  const board = chess.board();
  let whiteQueens = 0;
  let blackQueens = 0;
  let whiteBishops = 0;
  let blackBishops = 0;
  const pawnFileCounts: Record<Color, number[]> = {
    w: [0, 0, 0, 0, 0, 0, 0, 0],
    b: [0, 0, 0, 0, 0, 0, 0, 0],
  };

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const cell = board[r][f];
      if (!cell) continue;
      if (cell.type === 'q') {
        if (cell.color === 'w') whiteQueens += 1;
        else blackQueens += 1;
      } else if (cell.type === 'b') {
        if (cell.color === 'w') whiteBishops += 1;
        else blackBishops += 1;
      } else if (cell.type === 'p') {
        pawnFileCounts[cell.color][f] += 1;
      }
    }
  }

  const isEndgame = whiteQueens === 0 && blackQueens === 0;
  let score = 0;

  // Bishop pair bonus
  if (whiteBishops >= 2) score += botColor === 'w' ? 28 : -28;
  if (blackBishops >= 2) score += botColor === 'b' ? 28 : -28;

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const cell = board[r][f];
      if (!cell) continue;

      const sign = cell.color === botColor ? 1 : -1;
      const pstRow = cell.color === 'w' ? r : 7 - r;
      let val = PIECE_VALUES[cell.type];

      switch (cell.type) {
        case 'p':
          val += PST_PAWN[pstRow][f];
          // Doubled pawn slight penalty
          if (pawnFileCounts[cell.color][f] > 1) val -= 12;
          break;
        case 'n': {
          val += PST_KNIGHT[pstRow][f];
          // Tactical Knight fork / double-attack motif detector (high-value enemy targets!)
          let highTargets = 0;
          for (const [df, dr] of KNIGHT_OFFSETS) {
            const nf = f + df;
            const nr = r + dr;
            if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
            const t = board[nr][nf];
            if (t && t.color !== cell.color && (t.type === 'k' || t.type === 'q' || t.type === 'r')) {
              highTargets += 1;
            }
          }
          if (highTargets >= 2) val += 45;
          break;
        }
        case 'b':
          val += PST_BISHOP[pstRow][f];
          break;
        case 'r': {
          val += PST_ROOK[pstRow][f];
          // Open / semi-open file bonus
          const friendlyPawnsOnFile = pawnFileCounts[cell.color][f];
          const enemyColor: Color = cell.color === 'w' ? 'b' : 'w';
          const enemyPawnsOnFile = pawnFileCounts[enemyColor][f];
          if (friendlyPawnsOnFile === 0 && enemyPawnsOnFile === 0) {
            val += 24; // Open file!
          } else if (friendlyPawnsOnFile === 0) {
            val += 13; // Semi-open file!
          }
          break;
        }
        case 'q':
          val += PST_QUEEN[pstRow][f];
          break;
        case 'k':
          val += isEndgame ? PST_KING_END[pstRow][f] : PST_KING_MID[pstRow][f];
          break;
      }

      if (view && cell.color === botColor) {
        const mods = view.ownModifiers[cell.square];
        if (mods) {
          if (mods.some((m) => m.type === 'shield')) val += 40;
          if (mods.some((m) => m.type === 'gold_mine')) val += 16;
          if (mods.some((m) => m.type === 'armor_piercing')) val += 22;
        }
      }

      score += sign * val;
    }
  }

  if (chess.inCheck()) {
    score += chess.turn() === botColor ? -28 : 28;
  }

  return score;
}

/** Move ordering heuristic (MVV-LVA captures, promotions, checks first) for fast alpha-beta pruning. */
function orderMovesForSearch(moves: Move[]): Move[] {
  return [...moves].sort((a, b) => {
    const scoreOf = (m: Move): number => {
      let s = 0;
      if (m.captured) {
        s += 10 * PIECE_VALUES[m.captured] - PIECE_VALUES[m.piece] + 1000;
      }
      if (m.promotion) s += 850;
      if (m.san.includes('#')) s += 50000;
      else if (m.san.includes('+')) s += 140;
      if (INNER_CENTER.has(m.to)) s += 25;
      return s;
    };
    return scoreOf(b) - scoreOf(a);
  });
}

/**
 * Computes which squares are currently attacked by `attackerColor` on `chess`.
 * Used strictly on public board state to judge safe pawns, threats, & attack lanes.
 */
function getAttackedSquaresBy(chess: Chess, attackerColor: Color): Set<Square> {
  const attacked = new Set<Square>();
  const parts = chess.fen().split(' ');
  parts[1] = attackerColor;
  parts[3] = '-';
  try {
    const probe = new Chess(parts.join(' '));
    for (const m of probe.moves({ verbose: true })) {
      attacked.add(m.to);
    }
  } catch {
    // Ignore if flipped FEN is illegal (e.g. opponent King currently in check)
  }
  return attacked;
}

/** Shared tactical overlay adjustment using ONLY fair-play known Radar memory. */
function computeRootTacticalAdjust(
  rootMove: Move,
  view: BotVisibleView,
  memory?: BotMemory,
): number {
  let adjust = 0;
  const knownLandmines = memory ? memory.knownEnemyLandmines : new Set(view.radarRevealedEnemyLandmines);
  const knownDecoys = memory ? memory.knownFakeEnemyDecoys : new Set(view.radarRevealedEnemyDecoys);
  const knownRealMines = memory ? memory.knownRealEnemyGoldMines : new Set<Square>();
  const knownShields = memory ? memory.knownEnemyShields : new Set<Square>();

  // Avoid stepping onto a Radar-revealed enemy landmine
  if (rootMove.piece !== 'k' && knownLandmines.has(rootMove.to)) {
    adjust -= 260;
  }

  if (rootMove.captured) {
    // Confirmed FAKE decoy -> strongly avoid wasting a move raiding it!
    if (knownDecoys.has(rootMove.to)) {
      adjust -= 200;
    } else if (knownRealMines.has(rootMove.to)) {
      // Confirmed REAL gold_mine -> lucrative raid bounty!
      adjust += 90;
    } else if (view.enemyPublicGoldMines.includes(rootMove.to)) {
      adjust += 25;
    }

    // Known enemy Shield -> avoid bouncing off unless bot has Armor Piercing!
    const hasKnownShield =
      knownShields.has(rootMove.to) ||
      (view.radarRevealedEnemyModifiers[rootMove.to] ?? []).some((m) => m.type === 'shield');
    const botHasAP = (view.ownModifiers[rootMove.from] ?? []).some(
      (m) => m.type === 'armor_piercing',
    );
    if (hasKnownShield) {
      adjust += botHasAP ? 75 : -240;
    }
  }

  return adjust;
}

/**
 * 2-Ply Alpha-Beta Minimax search for `BOT: ORTA`.
 */
function findBestMoveMinimax2Ply(
  view: BotVisibleView,
  candidates: Move[],
  rng: () => number,
): Move | null {
  if (candidates.length === 0) return null;

  const orderedRoot = orderMovesForSearch(candidates);
  const botColor = view.botColor;
  const enemyColor: Color = botColor === 'w' ? 'b' : 'w';

  let bestMove = orderedRoot[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const rootMove of orderedRoot) {
    const board = new Chess(view.fen);
    board.move({
      from: rootMove.from,
      to: rootMove.to,
      promotion: rootMove.promotion ?? 'q',
    });

    const tacticalAdjust = computeRootTacticalAdjust(rootMove, view);
    let moveScore: number;

    if (board.isCheckmate()) {
      moveScore = 100000;
    } else if (board.isDraw() || board.isStalemate()) {
      moveScore = 0;
    } else {
      const allReplies = deduplicatePromotionMoves(board.moves({ verbose: true }));
      const unfrozenReplies = allReplies.filter(
        (r) =>
          !(view.frozenByTrap[r.from]?.owner === enemyColor) &&
          !view.enemyPublicGoldMines.includes(r.from),
      );
      const effectiveReplies = unfrozenReplies.length > 0 ? unfrozenReplies : allReplies;

      if (effectiveReplies.length === 0) {
        moveScore = evaluatePositionForBot(board, botColor, view);
      } else {
        let worstReplyScore = Infinity;
        const orderedReplies = orderMovesForSearch(effectiveReplies);

        for (const reply of orderedReplies) {
          board.move({
            from: reply.from,
            to: reply.to,
            promotion: reply.promotion ?? 'q',
          });
          const evalScore = board.isCheckmate()
            ? -99990
            : evaluatePositionForBot(board, botColor, view);
          board.undo();

          if (evalScore < worstReplyScore) {
            worstReplyScore = evalScore;
          }
          if (worstReplyScore <= alpha) {
            break;
          }
        }
        moveScore = worstReplyScore;
      }
    }

    const finalScore = moveScore + tacticalAdjust + (rng() - 0.5) * 6;
    if (finalScore > bestScore) {
      bestScore = finalScore;
      bestMove = rootMove;
    }
    if (finalScore > alpha) {
      alpha = finalScore;
    }
    if (alpha >= beta) break;
  }

  return bestMove;
}

/**
 * Recursive Alpha-Beta helper for `BOT: ZOR` (3-ply search).
 */
function alphaBetaHard(
  board: Chess,
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  botColor: Color,
  view: BotVisibleView,
): number {
  if (board.isCheckmate()) {
    return board.turn() === botColor ? -100000 + ply * 10 : 100000 - ply * 10;
  }
  if (board.isDraw() || board.isStalemate()) {
    return 0;
  }
  if (depth <= 0) {
    return evaluatePositionHard(board, botColor, view);
  }

  const enemyColor: Color = botColor === 'w' ? 'b' : 'w';
  const rawMoves = deduplicatePromotionMoves(board.moves({ verbose: true }));

  // Respect publicly frozen pieces & public mines on ply 1 (opponent's immediate reply)
  let moves = rawMoves;
  if (ply === 1 && !maximizing) {
    const filtered = rawMoves.filter(
      (m) =>
        !(view.frozenByTrap[m.from]?.owner === enemyColor) &&
        !view.enemyPublicGoldMines.includes(m.from),
    );
    if (filtered.length > 0) moves = filtered;
  } else if (maximizing) {
    const filtered = rawMoves.filter(
      (m) =>
        !(view.ownModifiers[m.from]?.some((u) => u.type === 'gold_mine')) &&
        !view.ownDecoyGoldMines.includes(m.from),
    );
    if (filtered.length > 0) moves = filtered;
  }

  const ordered = orderMovesForSearch(moves);

  if (maximizing) {
    let value = -Infinity;
    for (const move of ordered) {
      board.move({ from: move.from, to: move.to, promotion: move.promotion ?? 'q' });
      const score = alphaBetaHard(board, depth - 1, ply + 1, alpha, beta, false, botColor, view);
      board.undo();
      if (score > value) value = score;
      if (value > alpha) alpha = value;
      if (alpha >= beta) break;
    }
    return value;
  } else {
    let value = Infinity;
    for (const move of ordered) {
      board.move({ from: move.from, to: move.to, promotion: move.promotion ?? 'q' });
      const score = alphaBetaHard(board, depth - 1, ply + 1, alpha, beta, true, botColor, view);
      board.undo();
      if (score < value) value = score;
      if (value < beta) beta = value;
      if (alpha >= beta) break;
    }
    return value;
  }
}

/**
 * 3-Ply Alpha-Beta Minimax search for `BOT: ZOR`:
 * Finds 2-move forced mates, forks, pins/skewers, free material, and Radar-aware traps!
 */
function findBestMoveMinimax3Ply(
  view: BotVisibleView,
  candidates: Move[],
  memory: BotMemory,
  rng: () => number,
): Move | null {
  if (candidates.length === 0) return null;

  const orderedRoot = orderMovesForSearch(candidates);
  const botColor = view.botColor;

  let bestMove = orderedRoot[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const rootMove of orderedRoot) {
    const board = new Chess(view.fen);
    board.move({
      from: rootMove.from,
      to: rootMove.to,
      promotion: rootMove.promotion ?? 'q',
    });

    const tacticalAdjust = computeRootTacticalAdjust(rootMove, view, memory);
    const searchScore = board.isCheckmate()
      ? 100000
      : alphaBetaHard(board, 2, 1, alpha - tacticalAdjust, beta, false, botColor, view);

    const finalScore = searchScore + tacticalAdjust + (rng() - 0.5) * 4;
    if (finalScore > bestScore) {
      bestScore = finalScore;
      bestMove = rootMove;
    }
    if (finalScore > alpha) {
      alpha = finalScore;
    }
  }

  return bestMove;
}

/**
 * BOT: KOLAY (Beginner)
 * - Chess: 70% random legal move, 30% simple 1-move capture; carelessly leaves pieces undefended.
 * - Market: Usually forgets to spend coins; occasionally (~22%) places a single `gold_mine` (1c)
 *   on a random eligible own pawn. Never buys decoyGoldMine, radar, shield, or freeze.
 */
export function chooseEasyBotAction(
  view: BotVisibleView,
  options: BotDecisionOptions = {},
): BotAction | null {
  const rng = options.rng ?? Math.random;
  const alreadyBought = Boolean(options.alreadyBoughtThisTurn);

  if (view.turn !== view.botColor) return null;

  if (view.checkmateDanger?.defenderColor === view.botColor) {
    const escapeMoves = deduplicatePromotionMoves(
      view.legalMoves.filter((m) => m.to !== view.checkmateDanger?.targetSquare),
    );
    if (escapeMoves.length === 0) {
      return { type: 'CONCEDE_CHECKMATE_DANGER' };
    }
    const chosen = pickRandom(escapeMoves, rng);
    return {
      type: 'MAKE_MOVE',
      from: chosen.from,
      to: chosen.to,
      ...(chosen.promotion ? { promotion: 'q' as PromotionPiece } : {}),
    };
  }

  if (
    !alreadyBought &&
    !view.doubleStep &&
    view.botCoins >= 1 &&
    view.eligibleGoldMinePawns.length > 0 &&
    rng() < 0.22
  ) {
    const targetPawn = pickRandom(view.eligibleGoldMinePawns, rng);
    return {
      type: 'BUY_UPGRADE',
      upgradeType: 'gold_mine',
      square: targetPawn,
    };
  }

  const candidates = deduplicatePromotionMoves(view.legalMoves);
  if (candidates.length === 0) return null;

  const captures = candidates.filter((m) => Boolean(m.captured));
  const shouldPickCapture = captures.length > 0 && rng() < 0.3;
  const chosen = shouldPickCapture
    ? pickRandom(captures, rng)
    : pickRandom(candidates, rng);

  return {
    type: 'MAKE_MOVE',
    from: chosen.from,
    to: chosen.to,
    ...(chosen.promotion ? { promotion: 'q' as PromotionPiece } : {}),
  };
}

/**
 * BOT: ORTA (2-Ply Minimax + Tactical Market)
 */
export function chooseMediumBotAction(
  view: BotVisibleView,
  options: BotDecisionOptions = {},
): BotAction | null {
  const rng = options.rng ?? Math.random;
  const alreadyBought = Boolean(options.alreadyBoughtThisTurn);
  const botColor = view.botColor;
  const enemyColor: Color = botColor === 'w' ? 'b' : 'w';

  if (view.turn !== botColor) return null;

  const chess = new Chess(view.fen);
  const candidates = deduplicatePromotionMoves(view.legalMoves);

  // 1) HEROIC MOVE! CHECKMATE DANGER RESCUE (`armor_piercing`, 2c)
  if (view.checkmateDanger?.defenderColor === botColor) {
    const targetSq = view.checkmateDanger.targetSquare;
    const captureAttackers = candidates.filter((m) => m.to === targetSq);

    const equippedCapture = captureAttackers.find((m) =>
      (view.ownModifiers[m.from] ?? []).some((u) => u.type === 'armor_piercing'),
    );
    if (equippedCapture) {
      return {
        type: 'MAKE_MOVE',
        from: equippedCapture.from,
        to: equippedCapture.to,
        ...(equippedCapture.promotion ? { promotion: 'q' as PromotionPiece } : {}),
      };
    }

    if (!alreadyBought && view.botCoins >= 2) {
      const eligibleCapture = captureAttackers
        .filter((m) => view.eligibleArmorPiercingSquares.includes(m.from))
        .sort((a, b) => PIECE_VALUES[a.piece] - PIECE_VALUES[b.piece])[0];
      if (eligibleCapture) {
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'armor_piercing',
          square: eligibleCapture.from,
        };
      }
    }

    const escapeMoves = candidates.filter((m) => m.to !== targetSq);
    if (escapeMoves.length === 0) {
      return { type: 'CONCEDE_CHECKMATE_DANGER' };
    }
    const bestEscape = findBestMoveMinimax2Ply(view, escapeMoves, rng);
    if (bestEscape) {
      return {
        type: 'MAKE_MOVE',
        from: bestEscape.from,
        to: bestEscape.to,
        ...(bestEscape.promotion ? { promotion: 'q' as PromotionPiece } : {}),
      };
    }
    return { type: 'CONCEDE_CHECKMATE_DANGER' };
  }

  // 2) TACTICAL MARKET DECISIONS
  if (!alreadyBought && !view.doubleStep && !view.inCheck) {
    const enemyAttacked = getAttackedSquaresBy(chess, enemyColor);

    if (
      !view.botShieldUsed &&
      view.botCoins >= 5 &&
      view.eligibleShieldSquares.length > 0
    ) {
      const scoredTargets = view.eligibleShieldSquares
        .map((sq) => {
          const p = chess.get(sq);
          if (!p || p.type === 'p') return { sq, priority: -1 };
          let priority = PIECE_VALUES[p.type];
          if (enemyAttacked.has(sq)) priority += 260;
          if (isAdvancedForColor(sq, botColor)) priority += 60;
          return { sq, priority };
        })
        .filter((x) => x.priority > 0)
        .sort((a, b) => b.priority - a.priority);

      if (scoredTargets.length > 0) {
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'shield',
          square: scoredTargets[0].sq,
        };
      }
    }

    if (view.botCoins >= 3 && view.eligibleFreezeTargets.length > 0 && rng() < 0.65) {
      const freezeCandidates = view.eligibleFreezeTargets
        .map((sq) => {
          const p = chess.get(sq);
          if (!p || (p.type !== 'r' && p.type !== 'b' && p.type !== 'n')) {
            return { sq, priority: -1 };
          }
          let priority = PIECE_VALUES[p.type];
          if (isCentralAdvance(sq, enemyColor)) priority += 120;
          if (INNER_CENTER.has(sq)) priority += 70;
          return { sq, priority };
        })
        .filter((x) => x.priority > 0)
        .sort((a, b) => b.priority - a.priority);

      if (freezeCandidates.length > 0) {
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'freeze',
          square: freezeCandidates[0].sq,
        };
      }
    }

    if (
      view.botCoins >= 2 &&
      view.ownLandmines.length < 2 &&
      view.eligibleLandmineSquares.length > 0 &&
      rng() < 0.45
    ) {
      const eligibleSet = new Set(view.eligibleLandmineSquares);
      const strategicList =
        botColor === 'w' ? STRATEGIC_WHITE_MINE_SQUARES : STRATEGIC_BLACK_MINE_SQUARES;
      const preferred = strategicList.filter((sq) => eligibleSet.has(sq));
      const pool = preferred.length > 0 ? preferred : view.eligibleLandmineSquares;
      const targetSq = pickRandom(pool.slice(0, Math.min(4, pool.length)), rng);
      return {
        type: 'BUY_UPGRADE',
        upgradeType: 'landmine',
        square: targetSq,
      };
    }

    if (
      view.botCoins >= 1 &&
      view.eligibleGoldMinePawns.length > 0 &&
      rng() < 0.55
    ) {
      const safePawns = view.eligibleGoldMinePawns.filter((sq) => !enemyAttacked.has(sq));
      const bluffRoll = rng();

      if (bluffRoll < 0.25 && view.eligibleDecoyGoldMinePawns.length > 0) {
        const tempting = view.eligibleDecoyGoldMinePawns.filter(
          (sq) => isAdvancedForColor(sq, botColor) || enemyAttacked.has(sq),
        );
        const decoyPool =
          tempting.length > 0 ? tempting : view.eligibleDecoyGoldMinePawns;
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'decoyGoldMine',
          square: pickRandom(decoyPool, rng),
        };
      }

      if (safePawns.length > 0) {
        const flankSafe = safePawns.filter((sq) => SAFE_MINE_PAWN_FILES.has(sq[0]));
        const minePool = flankSafe.length > 0 ? flankSafe : safePawns;
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'gold_mine',
          square: pickRandom(minePool, rng),
        };
      }
    }
  }

  const bestMove = findBestMoveMinimax2Ply(view, candidates, rng);
  if (!bestMove) return null;

  return {
    type: 'MAKE_MOVE',
    from: bestMove.from,
    to: bestMove.to,
    ...(bestMove.promotion ? { promotion: 'q' as PromotionPiece } : {}),
  };
}

/**
 * Shared full tactical market intelligence + checkmateDanger rescue used by
 * both `BOT: ZOR` and `BOT: EKSTRA ZOR`. Returns a market/rescue `BotAction` or `null`
 * when ready to proceed to chess move selection.
 */
function chooseHardPreMoveAction(
  view: BotVisibleView,
  chess: Chess,
  candidates: Move[],
  memory: BotMemory,
  alreadyBought: boolean,
  rng: () => number,
): BotAction | null {
  const botColor = view.botColor;
  const enemyColor: Color = botColor === 'w' ? 'b' : 'w';

  // 1) HEROIC MOVE! CHECKMATE DANGER RESCUE (`armor_piercing`, 2c)
  if (view.checkmateDanger?.defenderColor === botColor) {
    const targetSq = view.checkmateDanger.targetSquare;
    const captureAttackers = candidates.filter((m) => m.to === targetSq);

    const equippedCapture = captureAttackers.find((m) =>
      (view.ownModifiers[m.from] ?? []).some((u) => u.type === 'armor_piercing'),
    );
    if (equippedCapture) {
      return {
        type: 'MAKE_MOVE',
        from: equippedCapture.from,
        to: equippedCapture.to,
        ...(equippedCapture.promotion ? { promotion: 'q' as PromotionPiece } : {}),
      };
    }

    if (!alreadyBought && view.botCoins >= 2) {
      const eligibleCapture = captureAttackers
        .filter((m) => view.eligibleArmorPiercingSquares.includes(m.from))
        .sort((a, b) => PIECE_VALUES[a.piece] - PIECE_VALUES[b.piece])[0];
      if (eligibleCapture) {
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'armor_piercing',
          square: eligibleCapture.from,
        };
      }
    }

    const escapeMoves = candidates.filter((m) => m.to !== targetSq);
    if (escapeMoves.length === 0) {
      return { type: 'CONCEDE_CHECKMATE_DANGER' };
    }
    const bestEscape = findBestMoveMinimax3Ply(view, escapeMoves, memory, rng);
    if (bestEscape) {
      return {
        type: 'MAKE_MOVE',
        from: bestEscape.from,
        to: bestEscape.to,
        ...(bestEscape.promotion ? { promotion: 'q' as PromotionPiece } : {}),
      };
    }
    return { type: 'CONCEDE_CHECKMATE_DANGER' };
  }

  // 2) TACTICAL MARKET INTELLIGENCE (Max 1 purchase per turn before moving)
  if (!alreadyBought && !view.doubleStep && !view.inCheck) {
    const enemyAttacked = getAttackedSquaresBy(chess, enemyColor);

    // 2A) ARMOR PIERCING (2c) to immediately destroy a Radar-known Shielded high-value enemy piece!
    if (view.botCoins >= 2 && memory.knownEnemyShields.size > 0) {
      const shieldedCaptures = candidates
        .filter(
          (m) =>
            m.captured &&
            memory.knownEnemyShields.has(m.to) &&
            PIECE_VALUES[m.captured] >= 300 &&
            !(view.ownModifiers[m.from] ?? []).some((u) => u.type === 'armor_piercing') &&
            view.eligibleArmorPiercingSquares.includes(m.from),
        )
        .sort(
          (a, b) =>
            PIECE_VALUES[b.captured!] - PIECE_VALUES[a.captured!] ||
            PIECE_VALUES[a.piece] - PIECE_VALUES[b.piece],
        );

      if (shieldedCaptures.length > 0) {
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'armor_piercing',
          square: shieldedCaptures[0].from,
        };
      }
    }

    // 2B) RADAR (1c): Scan unscanned enemy public mines (to detect decoys!) or suspicious enemy Q/R!
    if (view.botCoins >= 1 && view.eligibleRadarTargets.length > 0) {
      const unscannedMine = view.enemyPublicGoldMines.find(
        (sq) =>
          !memory.scannedEnemySquares.has(sq) &&
          view.eligibleRadarTargets.includes(sq),
      );
      if (unscannedMine) {
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'radar',
          square: unscannedMine,
        };
      }

      if (view.botCoins >= 2 && rng() < 0.45) {
        const suspiciousHighValue = view.eligibleRadarTargets
          .filter((sq) => {
            if (memory.scannedEnemySquares.has(sq)) return false;
            const p = chess.get(sq);
            return Boolean(
              p && (p.type === 'q' || p.type === 'r') && isAdvancedForColor(sq, enemyColor),
            );
          })
          .sort((a, b) => {
            const pa = chess.get(a);
            const pb = chess.get(b);
            return (pb ? PIECE_VALUES[pb.type] : 0) - (pa ? PIECE_VALUES[pa.type] : 0);
          });

        if (suspiciousHighValue.length > 0) {
          return {
            type: 'BUY_UPGRADE',
            upgradeType: 'radar',
            square: suspiciousHighValue[0],
          };
        }
      }
    }

    // 2C) SHIELD (5c, once/match): Protect the most critical piece (Q > R > threatened B/N)
    if (
      !view.botShieldUsed &&
      view.botCoins >= 5 &&
      view.eligibleShieldSquares.length > 0
    ) {
      const shieldTargets = view.eligibleShieldSquares
        .map((sq) => {
          const p = chess.get(sq);
          if (!p || p.type === 'p') return { sq, priority: -1 };
          let priority = PIECE_VALUES[p.type];
          if (enemyAttacked.has(sq)) priority += 320;
          if (isAdvancedForColor(sq, botColor)) priority += 80;
          return { sq, priority };
        })
        .filter((x) => x.priority > 0)
        .sort((a, b) => b.priority - a.priority);

      if (shieldTargets.length > 0) {
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'shield',
          square: shieldTargets[0].sq,
        };
      }
    }

    // 2D) FREEZE (3c): Lock down the most dangerous attacking enemy piece (Rook / Bishop / Knight)
    if (view.botCoins >= 3 && view.eligibleFreezeTargets.length > 0 && rng() < 0.72) {
      const freezeCandidates = view.eligibleFreezeTargets
        .map((sq) => {
          const p = chess.get(sq);
          if (!p || p.type === 'p') return { sq, priority: -1 };
          let priority = PIECE_VALUES[p.type];
          if (isInvadingBotHalf(sq, botColor)) priority += 180;
          else if (isCentralAdvance(sq, enemyColor)) priority += 110;
          if (INNER_CENTER.has(sq)) priority += 75;
          return { sq, priority };
        })
        .filter((x) => x.priority > 0)
        .sort((a, b) => b.priority - a.priority);

      if (freezeCandidates.length > 0) {
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'freeze',
          square: freezeCandidates[0].sq,
        };
      }
    }

    // 2E) LANDMINE (2c): Lay hidden mines directly on enemy attack lanes in bot's half!
    if (
      view.botCoins >= 2 &&
      view.ownLandmines.length < 3 &&
      view.eligibleLandmineSquares.length > 0 &&
      rng() < 0.52
    ) {
      const attackLaneSquares = view.eligibleLandmineSquares.filter((sq) =>
        enemyAttacked.has(sq),
      );
      const strategicList =
        botColor === 'w' ? STRATEGIC_WHITE_MINE_SQUARES : STRATEGIC_BLACK_MINE_SQUARES;
      const strategicFallback = strategicList.filter((sq) =>
        view.eligibleLandmineSquares.includes(sq),
      );
      const pool =
        attackLaneSquares.length > 0
          ? attackLaneSquares.sort((a, b) =>
              botColor === 'w'
                ? Number(b[1]) - Number(a[1])
                : Number(a[1]) - Number(b[1]),
            )
          : strategicFallback.length > 0
            ? strategicFallback
            : view.eligibleLandmineSquares;

      return {
        type: 'BUY_UPGRADE',
        upgradeType: 'landmine',
        square: pickRandom(pool.slice(0, Math.min(3, pool.length)), rng),
      };
    }

    // 2F) GOLD MINE (1c) on safe pawns + tactical DECOY GOLD MINE (1c) bluffs
    if (
      view.botCoins >= 1 &&
      view.eligibleGoldMinePawns.length > 0 &&
      rng() < 0.62
    ) {
      const ownRealMinesCount = Object.values(view.ownModifiers).filter((mods) =>
        mods.some((m) => m.type === 'gold_mine'),
      ).length;
      const safePawns = view.eligibleGoldMinePawns.filter((sq) => !enemyAttacked.has(sq));

      if (
        view.eligibleDecoyGoldMinePawns.length > 0 &&
        (ownRealMinesCount >= 2 || rng() < 0.32) &&
        view.ownDecoyGoldMines.length < 2
      ) {
        const tempting = view.eligibleDecoyGoldMinePawns.filter(
          (sq) => enemyAttacked.has(sq) || isAdvancedForColor(sq, botColor),
        );
        const decoyPool =
          tempting.length > 0 ? tempting : view.eligibleDecoyGoldMinePawns;
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'decoyGoldMine',
          square: pickRandom(decoyPool, rng),
        };
      }

      if (safePawns.length > 0 && ownRealMinesCount < 2) {
        const flankSafe = safePawns.filter((sq) => SAFE_MINE_PAWN_FILES.has(sq[0]));
        const minePool = flankSafe.length > 0 ? flankSafe : safePawns;
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'gold_mine',
          square: pickRandom(minePool, rng),
        };
      }
    }
  }

  return null;
}

/**
 * BOT: ZOR (3-Ply Alpha-Beta Minimax + Piece-Square Tables + Tactical Radar Memory)
 */
export function chooseHardBotAction(
  view: BotVisibleView,
  options: BotDecisionOptions = {},
): BotAction | null {
  const rng = options.rng ?? Math.random;
  const alreadyBought = Boolean(options.alreadyBoughtThisTurn);
  const memory = options.memory ?? createInitialBotMemory();

  if (view.turn !== view.botColor) return null;

  syncBotMemoryFromView(memory, view);

  const chess = new Chess(view.fen);
  const candidates = deduplicatePromotionMoves(view.legalMoves);

  const preMoveAction = chooseHardPreMoveAction(
    view,
    chess,
    candidates,
    memory,
    alreadyBought,
    rng,
  );
  if (preMoveAction) return preMoveAction;

  const bestMove = findBestMoveMinimax3Ply(view, candidates, memory, rng);
  if (!bestMove) return null;

  return {
    type: 'MAKE_MOVE',
    from: bestMove.from,
    to: bestMove.to,
    ...(bestMove.promotion ? { promotion: 'q' as PromotionPiece } : {}),
  };
}

/**
 * Hybrid Stockfish Candidate Reranker for `BOT: EKSTRA ZOR`:
 *  1) Strictly eliminates any candidate move whose piece is frozen, mine-stunned,
 *     a Gold Mine / Decoy Gold Mine, or otherwise disallowed by `view.legalMoves`.
 *  2) Applies fair-play custom rule bonuses/penalties using ONLY visible state +
 *     the bot's own Radar memory:
 *      - Heavy penalty (-450cp) for raiding a Radar-known `decoyGoldMine`
 *      - Strong bonus (+165cp) for safely raiding a Radar-confirmed real `gold_mine`
 *      - Heavy penalty (-320cp) for stepping onto a Radar-known `landmine`
 *      - Penalty (-280cp) for attacking a Radar-known `shield` without `armor_piercing`
 *        (+120cp bonus when equipped with `armor_piercing`)
 */
export function selectBestStockfishCandidate(
  view: BotVisibleView,
  sfCandidates: StockfishCandidate[],
  memory: BotMemory,
): BotAction | null {
  if (sfCandidates.length === 0 || view.legalMoves.length === 0) return null;

  let bestCandidate: { move: Move; promotion?: PromotionPiece; adjustedScore: number } | null =
    null;

  for (const cand of sfCandidates) {
    // Strict custom-rule legality filter (blocks frozen, mine-stunned, gold_mine, decoyGoldMine)
    const matchingLegal = view.legalMoves.find(
      (m) =>
        m.from === cand.from &&
        m.to === cand.to &&
        (!m.promotion || !cand.promotion || m.promotion === cand.promotion),
    );
    if (!matchingLegal) continue;

    let adjustedScore = cand.scoreCp;

    // Avoid stepping onto a Radar-known enemy landmine (non-King)
    if (matchingLegal.piece !== 'k' && memory.knownEnemyLandmines.has(matchingLegal.to)) {
      adjustedScore -= 320;
    }

    if (matchingLegal.captured) {
      if (memory.knownFakeEnemyDecoys.has(matchingLegal.to)) {
        // Known decoyGoldMine -> heavily penalize raiding it!
        adjustedScore -= 450;
      } else if (memory.knownRealEnemyGoldMines.has(matchingLegal.to)) {
        // Confirmed real gold_mine -> boost safe raid!
        if (cand.scoreCp > -150) {
          adjustedScore += 165;
        }
      } else if (view.enemyPublicGoldMines.includes(matchingLegal.to)) {
        if (cand.scoreCp > -120) {
          adjustedScore += 35;
        }
      }

      // Radar-known enemy Shield awareness
      const hasKnownShield =
        memory.knownEnemyShields.has(matchingLegal.to) ||
        (view.radarRevealedEnemyModifiers[matchingLegal.to] ?? []).some(
          (u) => u.type === 'shield',
        );
      const botHasAP = (view.ownModifiers[matchingLegal.from] ?? []).some(
        (u) => u.type === 'armor_piercing',
      );
      if (hasKnownShield) {
        adjustedScore += botHasAP ? 120 : -280;
      }
    }

    if (!bestCandidate || adjustedScore > bestCandidate.adjustedScore) {
      const promo: PromotionPiece | undefined = matchingLegal.promotion
        ? (cand.promotion ?? 'q')
        : undefined;
      bestCandidate = {
        move: matchingLegal,
        ...(promo ? { promotion: promo } : {}),
        adjustedScore,
      };
    }
  }

  if (!bestCandidate) return null;

  return {
    type: 'MAKE_MOVE',
    from: bestCandidate.move.from,
    to: bestCandidate.move.to,
    ...(bestCandidate.promotion ? { promotion: bestCandidate.promotion } : {}),
  };
}

/** Main synchronous entry point for Easy, Medium, and Hard bot decisions. */
export function chooseBotAction(
  state: GameState,
  mode: GameMode,
  options: BotDecisionOptions = {},
): BotAction | null {
  const botColor: Color = options.botColor ?? 'b';
  if (state.gameOver || !isBotModeActive(mode)) return null;
  if (state.turn !== botColor) return null;

  const visibleView = buildBotVisibleView(state, botColor);

  if (mode === 'bot-easy') {
    return chooseEasyBotAction(visibleView, options);
  }
  if (mode === 'bot-medium') {
    return chooseMediumBotAction(visibleView, options);
  }
  if (mode === 'bot-hard') {
    return chooseHardBotAction(visibleView, options);
  }
  return null;
}

/**
 * Asynchronous entry point supporting all 4 bot tiers, including hybrid
 * `BOT: EKSTRA ZOR` (Stockfish MultiPV=5 Web Worker + custom fair-play reranker,
 * with automatic fallback to `BOT: ZOR` 3-ply Minimax on worker error or 1500ms timeout).
 */
export async function chooseBotActionAsync(
  state: GameState,
  mode: GameMode,
  options: BotDecisionOptions = {},
): Promise<BotAction | null> {
  const botColor: Color = options.botColor ?? 'b';
  if (state.gameOver || !isBotModeActive(mode)) return null;
  if (state.turn !== botColor) return null;

  if (mode !== 'bot-extra-hard') {
    return chooseBotAction(state, mode, options);
  }

  const rng = options.rng ?? Math.random;
  const alreadyBought = Boolean(options.alreadyBoughtThisTurn);
  const memory = options.memory ?? createInitialBotMemory();
  const topMovesProvider = options.topMovesProvider ?? defaultGetTopMoves;

  const view = buildBotVisibleView(state, botColor);
  syncBotMemoryFromView(memory, view);

  const chess = new Chess(view.fen);
  const candidates = deduplicatePromotionMoves(view.legalMoves);

  // 1) Run full tactical market intelligence + HEROIC MOVE! rescue first (same as BOT: ZOR)
  const preMoveAction = chooseHardPreMoveAction(
    view,
    chess,
    candidates,
    memory,
    alreadyBought,
    rng,
  );
  if (preMoveAction) return preMoveAction;

  // 2) Query Stockfish Web Worker (MultiPV=5, Skill Level=17, movetime=600ms, timeout=1500ms)
  try {
    const sfCandidates = await topMovesProvider(
      view.fen,
      STOCKFISH_MOVETIME_MS,
      STOCKFISH_TIMEOUT_MS,
    );
    const hybridChoice = selectBestStockfishCandidate(view, sfCandidates, memory);
    if (hybridChoice) {
      return hybridChoice;
    }
  } catch {
    // Graceful fallback below
  }

  // 3) Safe automatic fallback to BOT: ZOR (3-ply Alpha-Beta Minimax) if Stockfish failed/timed out
  return chooseHardBotAction(view, {
    alreadyBoughtThisTurn: true,
    memory,
    rng,
  });
}
