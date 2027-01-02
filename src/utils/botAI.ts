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
  /** Selected opening book line ID for the current match (reset on New Game / mode change) */
  openingLineId: string | null;
}

export function createInitialBotMemory(): BotMemory {
  return {
    scannedEnemySquares: new Set<Square>(),
    knownRealEnemyGoldMines: new Set<Square>(),
    knownFakeEnemyDecoys: new Set<Square>(),
    knownEnemyShields: new Set<Square>(),
    knownEnemyLandmines: new Set<Square>(),
    openingLineId: null,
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
const FLANK_PAWN_FILES = new Set<string>(['a', 'b', 'g', 'h']);
const FILE_CHARS = 'abcdefgh';

const ORTHOGONAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
const DIAGONAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];
const ALL_RAY_DIRS: ReadonlyArray<readonly [number, number]> = [
  ...ORTHOGONAL_DIRS,
  ...DIAGONAL_DIRS,
];

function isHomeRankForColor(sq: Square, color: Color): boolean {
  const r = Number(sq[1]);
  return color === 'w' ? r === 1 : r === 8;
}

function isAdvancedForColor(sq: Square, color: Color): boolean {
  const r = Number(sq[1]);
  return color === 'w' ? r >= 4 : r <= 5;
}

function isInvadingBotHalf(sq: Square, botColor: Color): boolean {
  const r = Number(sq[1]);
  return botColor === 'w' ? r <= 4 : r >= 5;
}

function isCentralAdvance(sq: Square, enemyColor: Color): boolean {
  const r = Number(sq[1]);
  return enemyColor === 'w' ? r >= 4 : r <= 5;
}

/** Distance from color's home pawn rank (0 on rank 2 for White / rank 7 for Black). */
function pawnAdvanceFromHome(sq: Square, color: Color): number {
  const r = Number(sq[1]);
  return color === 'w' ? r - 2 : 7 - r;
}

/** Pure board-geometry squares attacked/defended by the piece currently on `fromSq` (visible FEN only). */
function getPieceAttackedSquares(chess: Chess, fromSq: Square): Square[] {
  const piece = chess.get(fromSq);
  if (!piece) return [];

  const af = FILE_CHARS.indexOf(fromSq[0]);
  const ar = Number(fromSq[1]);
  const result: Square[] = [];

  if (piece.type === 'p') {
    const dir = piece.color === 'w' ? 1 : -1;
    for (const df of [-1, 1]) {
      const nf = af + df;
      const nr = ar + dir;
      if (nf >= 0 && nf <= 7 && nr >= 1 && nr <= 8) {
        result.push(`${FILE_CHARS[nf]}${nr}` as Square);
      }
    }
    return result;
  }

  if (piece.type === 'n') {
    for (const [df, dr] of KNIGHT_OFFSETS) {
      const nf = af + df;
      const nr = ar + dr;
      if (nf >= 0 && nf <= 7 && nr >= 1 && nr <= 8) {
        result.push(`${FILE_CHARS[nf]}${nr}` as Square);
      }
    }
    return result;
  }

  if (piece.type === 'k') {
    for (const [df, dr] of ALL_RAY_DIRS) {
      const nf = af + df;
      const nr = ar + dr;
      if (nf >= 0 && nf <= 7 && nr >= 1 && nr <= 8) {
        result.push(`${FILE_CHARS[nf]}${nr}` as Square);
      }
    }
    return result;
  }

  const dirs =
    piece.type === 'b'
      ? DIAGONAL_DIRS
      : piece.type === 'r'
        ? ORTHOGONAL_DIRS
        : ALL_RAY_DIRS;

  for (const [df, dr] of dirs) {
    let f = af + df;
    let r = ar + dr;
    while (f >= 0 && f <= 7 && r >= 1 && r <= 8) {
      const sq = `${FILE_CHARS[f]}${r}` as Square;
      result.push(sq);
      if (chess.get(sq)) break;
      f += df;
      r += dr;
    }
  }

  return result;
}

/**
 * Pure visible-FEN attack map for `byColor` (includes defended friendly squares & pawn diagonal control;
 * never throws when either King is in check).
 */
function buildAttackMap(
  chess: Chess,
  byColor: Color,
): Map<Square, Array<{ square: Square; type: PieceSymbol }>> {
  const map = new Map<Square, Array<{ square: Square; type: PieceSymbol }>>();
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== byColor) continue;
      for (const target of getPieceAttackedSquares(chess, cell.square)) {
        const list = map.get(target);
        if (list) {
          list.push({ square: cell.square, type: cell.type });
        } else {
          map.set(target, [{ square: cell.square, type: cell.type }]);
        }
      }
    }
  }
  return map;
}

function findKingSquare(chess: Chess, color: Color): Square | null {
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.color === color && cell.type === 'k') {
        return cell.square;
      }
    }
  }
  return null;
}

function isInKingZone(sq: Square, kingSq: Square | null): boolean {
  if (!kingSq) return false;
  const df = Math.abs(FILE_CHARS.indexOf(sq[0]) - FILE_CHARS.indexOf(kingSq[0]));
  const dr = Math.abs(Number(sq[1]) - Number(kingSq[1]));
  return df <= 1 && dr <= 1;
}

function isKingShieldPawn(sq: Square, kingSq: Square | null, color: Color): boolean {
  if (!kingSq) return false;
  const kf = FILE_CHARS.indexOf(kingSq[0]);
  const kr = Number(kingSq[1]);
  const pf = FILE_CHARS.indexOf(sq[0]);
  const pr = Number(sq[1]);
  const expectedRank = color === 'w' ? kr + 1 : kr - 1;
  return pr === expectedRank && Math.abs(pf - kf) <= 1;
}

function isGuardingOwnMineSquare(
  sq: Square,
  ownMineSquares: readonly Square[],
  botColor: Color,
): boolean {
  const sf = FILE_CHARS.indexOf(sq[0]);
  const sr = Number(sq[1]);
  const forwardDir = botColor === 'w' ? 1 : -1;
  for (const mineSq of ownMineSquares) {
    const mf = FILE_CHARS.indexOf(mineSq[0]);
    const mr = Number(mineSq[1]);
    const dr = (sr - mr) * forwardDir;
    const df = Math.abs(sf - mf);
    if ((dr === 1 && df <= 1) || (dr === 2 && df === 0)) {
      return true;
    }
  }
  return false;
}

export interface MarketCandidateScore {
  upgradeType: UpgradeType;
  square: Square;
  cost: number;
  utility: number;
  urgent: boolean;
}

/**
 * Computes the emergency coin reserve (`0` or `2` Coin) for `botColor`.
 * In mid/late game or when the bot's King/pieces face active enemy threats,
 * keeps at least `2 Coin` reserved for an emergency `armor_piercing` (`HEROIC MOVE!`) rescue.
 */
export function computeEmergencyReserve(chess: Chess, view: BotVisibleView): number {
  const botColor = view.botColor;
  const enemyColor: Color = botColor === 'w' ? 'b' : 'w';

  if (view.inCheck || view.checkmateDanger?.defenderColor === botColor) {
    return 2;
  }

  const botKingSq = findKingSquare(chess, botColor);
  const enemyAttacks = buildAttackMap(chess, enemyColor);

  let kingZonePressure = 0;
  let activeEnemyInvaders = 0;
  let highValueThreatened = false;

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      if (cell.color === enemyColor && cell.type !== 'p' && cell.type !== 'k') {
        const attacks = getPieceAttackedSquares(chess, cell.square);
        if (attacks.some((t) => isInKingZone(t, botKingSq))) {
          kingZonePressure += cell.type === 'q' || cell.type === 'r' ? 2 : 1;
        }
        if (isInvadingBotHalf(cell.square, botColor)) {
          activeEnemyInvaders += 1;
        }
      } else if (cell.color === botColor && (cell.type === 'q' || cell.type === 'r')) {
        if ((enemyAttacks.get(cell.square)?.length ?? 0) > 0) {
          highValueThreatened = true;
        }
      }
    }
  }

  // Heavy direct King-zone danger always triggers the 2c emergency reserve
  if (kingZonePressure >= 2) {
    return 2;
  }

  // Mid/late game with active enemy threats or enemy Shield budget -> keep 2c reserve!
  if (
    view.turnNumber >= 4 &&
    (kingZonePressure >= 1 ||
      activeEnemyInvaders >= 1 ||
      highValueThreatened ||
      view.enemyCoins >= 4)
  ) {
    return 2;
  }

  return 0;
}

/**
 * Evaluates all legal market upgrades using pure fair-play visible board state + Radar memory.
 * Returns ranked candidates with deterministic Utility Scores (0..140+) so the bot only spends
 * coins when an upgrade brings real tactical/economic value and respects the 2c emergency reserve.
 */
export function evaluateMarketCandidates(
  view: BotVisibleView,
  chess: Chess,
  candidates: Move[],
  memory: BotMemory,
  tier: 'medium' | 'hard',
): MarketCandidateScore[] {
  const botColor = view.botColor;
  const enemyColor: Color = botColor === 'w' ? 'b' : 'w';
  const reserve = computeEmergencyReserve(chess, view);
  const enemyAttackMap = buildAttackMap(chess, enemyColor);
  const ownAttackMap = buildAttackMap(chess, botColor);
  const botKingSq = findKingSquare(chess, botColor);
  const enemyKingSq = findKingSquare(chess, enemyColor);

  const ownRealMineSquares: Square[] = [];
  const ownPawnFiles = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== botColor) continue;
      if (cell.type === 'p') {
        ownPawnFiles[FILE_CHARS.indexOf(cell.square[0])] += 1;
        if ((view.ownModifiers[cell.square] ?? []).some((m) => m.type === 'gold_mine')) {
          ownRealMineSquares.push(cell.square);
        }
      }
    }
  }

  const scored: MarketCandidateScore[] = [];
  const pushOption = (opt: MarketCandidateScore) => {
    if (view.botCoins < opt.cost) return;
    // Enforce emergency reserve for non-urgent purchases
    if (!opt.urgent && view.botCoins - opt.cost < reserve) return;
    scored.push(opt);
  };

  // -------------------------------------------------------------------------
  // 1) ARMOR PIERCING (2c): Break Radar-known Shielded targets (or urgent suspected Shield bait)
  // -------------------------------------------------------------------------
  if (view.botCoins >= 2 && view.eligibleArmorPiercingSquares.length > 0) {
    // 1A) Radar-confirmed Shielded enemy pieces that we can legally capture right now!
    const shieldedCaptures = candidates
      .filter(
        (m) =>
          m.captured &&
          memory.knownEnemyShields.has(m.to) &&
          !(view.ownModifiers[m.from] ?? []).some((u) => u.type === 'armor_piercing') &&
          view.eligibleArmorPiercingSquares.includes(m.from),
      )
      .sort(
        (a, b) =>
          PIECE_VALUES[b.captured!] - PIECE_VALUES[a.captured!] ||
          PIECE_VALUES[a.piece] - PIECE_VALUES[b.piece],
      );

    if (shieldedCaptures.length > 0) {
      const best = shieldedCaptures[0];
      const capVal = PIECE_VALUES[best.captured!];
      pushOption({
        upgradeType: 'armor_piercing',
        square: best.from,
        cost: 2,
        utility: 82 + Math.round(capVal / 20),
        urgent: capVal >= 300,
      });
    } else if (tier === 'hard' && view.turnNumber >= 4 && view.botCoins >= 4) {
      // 1B) Suspected Shield bluff on an already-unscannable or pressing undefended Q/R
      const suspectedBait = candidates
        .filter(
          (m) =>
            m.captured &&
            (m.captured === 'q' || m.captured === 'r') &&
            memory.scannedEnemySquares.has(m.to) === false &&
            (enemyAttackMap.get(m.to)?.length ?? 0) === 0 &&
            !(view.ownModifiers[m.from] ?? []).some((u) => u.type === 'armor_piercing') &&
            view.eligibleArmorPiercingSquares.includes(m.from),
        )
        .sort((a, b) => PIECE_VALUES[b.captured!] - PIECE_VALUES[a.captured!]);
      if (suspectedBait.length > 0 && view.eligibleRadarTargets.length === 0) {
        pushOption({
          upgradeType: 'armor_piercing',
          square: suspectedBait[0].from,
          cost: 2,
          utility: 60,
          urgent: false,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2) RADAR (1c, ZOR / EKSTRA ZOR only): Unscanned enemy mines or suspicious undefended Q/R
  // -------------------------------------------------------------------------
  if (tier === 'hard' && view.botCoins >= 1 && view.eligibleRadarTargets.length > 0) {
    const alreadyScanned = (sq: Square) =>
      memory.scannedEnemySquares.has(sq) || view.radarScannedEnemySquares.includes(sq);

    // 2A) Unscanned enemy public mine -> expose real gold_mine vs fake decoyGoldMine!
    for (const sq of view.enemyPublicGoldMines) {
      if (alreadyScanned(sq)) continue;
      if (!view.eligibleRadarTargets.includes(sq)) continue;
      const canRaidNow = candidates.some((m) => m.captured && m.to === sq);
      pushOption({
        upgradeType: 'radar',
        square: sq,
        cost: 1,
        utility: canRaidNow ? 92 : 76,
        urgent: canRaidNow,
      });
    }

    // 2B) Suspiciously undefended or aggressively positioned enemy Q/R (Shield bluff check!)
    for (const sq of view.eligibleRadarTargets) {
      if (alreadyScanned(sq)) continue;
      if (view.enemyPublicGoldMines.includes(sq)) continue;
      const p = chess.get(sq);
      if (!p || (p.type !== 'q' && p.type !== 'r')) continue;

      const enemyDefenders = enemyAttackMap.get(sq)?.length ?? 0;
      const botCanCapture = candidates.some((m) => m.captured && m.to === sq);
      const isSuspiciousUndefended = botCanCapture && enemyDefenders === 0;
      const isAggressiveInvader = isInvadingBotHalf(sq, botColor) && view.turnNumber >= 4;

      if (isSuspiciousUndefended) {
        pushOption({
          upgradeType: 'radar',
          square: sq,
          cost: 1,
          utility: p.type === 'q' ? 84 : 74,
          urgent: p.type === 'q',
        });
      } else if (isAggressiveInvader && view.botCoins >= 3) {
        pushOption({
          upgradeType: 'radar',
          square: sq,
          cost: 1,
          utility: p.type === 'q' ? 56 : 48,
          urgent: false,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3) SHIELD (5c, once per match!): Save Q/R under direct attack or empower decisive attack
  // -------------------------------------------------------------------------
  if (
    !view.botShieldUsed &&
    view.botCoins >= 5 &&
    view.eligibleShieldSquares.length > 0
  ) {
    for (const sq of view.eligibleShieldSquares) {
      const p = chess.get(sq);
      if (!p || p.type === 'p' || p.type === 'k') continue;

      const attackers = enemyAttackMap.get(sq) ?? [];
      const defenders = ownAttackMap.get(sq) ?? [];
      const isAttacked = attackers.length > 0;
      const isPassiveOpeningPiece =
        view.turnNumber <= 3 && isHomeRankForColor(sq, botColor) && !isAttacked;
      if (isPassiveOpeningPiece) continue;

      let utility = 0;
      let urgent = false;

      if (isAttacked) {
        // High priority: protect attacked Queen or Rook (or undefended minor)
        if (p.type === 'q') {
          utility = 94;
          urgent = true;
        } else if (p.type === 'r') {
          utility = 80;
          urgent = true;
        } else if (defenders.length === 0) {
          utility = 62;
        } else {
          utility = 44;
        }
      } else {
        // Decisive offensive piece: active Queen/Rook in center or enemy half pressuring King/high targets
        const pieceTargets = getPieceAttackedSquares(chess, sq);
        const pressuresEnemyKing = pieceTargets.some((t) => isInKingZone(t, enemyKingSq));
        const threatensEnemyMajor = pieceTargets.some((t) => {
          const occ = chess.get(t);
          return Boolean(occ && occ.color === enemyColor && (occ.type === 'q' || occ.type === 'r'));
        });

        if (p.type === 'q' && (INNER_CENTER.has(sq) || isAdvancedForColor(sq, botColor))) {
          utility = 64 + (pressuresEnemyKing ? 18 : 0) + (threatensEnemyMajor ? 10 : 0);
          urgent = pressuresEnemyKing;
        } else if (
          p.type === 'r' &&
          (isAdvancedForColor(sq, botColor) || pressuresEnemyKing)
        ) {
          utility = 54 + (pressuresEnemyKing ? 16 : 0) + (threatensEnemyMajor ? 8 : 0);
        } else {
          // Passive unattacked piece -> keep Shield for a decisive moment!
          utility = 20;
        }
      }

      if (utility > 0) {
        pushOption({
          upgradeType: 'shield',
          square: sq,
          cost: 5,
          utility,
          urgent,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4) FREEZE (3c): Lock down King-pressuring, threat-generating, or defending enemy R/B/N
  // -------------------------------------------------------------------------
  if (view.botCoins >= 3 && view.eligibleFreezeTargets.length > 0) {
    for (const sq of view.eligibleFreezeTargets) {
      const p = chess.get(sq);
      if (!p || p.type === 'p') continue;

      const pieceAttacks = getPieceAttackedSquares(chess, sq);
      const pressuresBotKing = pieceAttacks.some((t) => isInKingZone(t, botKingSq));

      // Check highest-value bot piece threatened by this enemy piece
      let threatenedBotPieceVal = 0;
      for (const t of pieceAttacks) {
        const occ = chess.get(t);
        if (occ && occ.color === botColor && PIECE_VALUES[occ.type] > threatenedBotPieceVal) {
          threatenedBotPieceVal = PIECE_VALUES[occ.type];
        }
      }

      // Check if freezing this piece removes the SOLE defender of an enemy piece we can capture right now!
      let freeCaptureUnlockVal = 0;
      for (const t of pieceAttacks) {
        const defendedEnemy = chess.get(t);
        if (!defendedEnemy || defendedEnemy.color !== enemyColor || defendedEnemy.type === 'k') {
          continue;
        }
        const canBotCaptureIt = candidates.some((m) => m.captured && m.to === t);
        if (!canBotCaptureIt) continue;
        const totalDefenders = enemyAttackMap.get(t)?.length ?? 0;
        if (totalDefenders <= 1 && PIECE_VALUES[defendedEnemy.type] > freeCaptureUnlockVal) {
          freeCaptureUnlockVal = PIECE_VALUES[defendedEnemy.type];
        }
      }

      const isPassiveOpeningPiece =
        view.turnNumber <= 3 &&
        isHomeRankForColor(sq, enemyColor) &&
        !pressuresBotKing &&
        threatenedBotPieceVal < 500 &&
        freeCaptureUnlockVal < 300;
      if (isPassiveOpeningPiece) continue;

      let utility = p.type === 'r' ? 24 : 16;
      if (pressuresBotKing) utility += 40;
      if (threatenedBotPieceVal >= 900) utility += 38;
      else if (threatenedBotPieceVal >= 500) utility += 26;
      else if (threatenedBotPieceVal >= 300) utility += 16;

      if (freeCaptureUnlockVal >= 300) {
        utility += 34 + Math.round(freeCaptureUnlockVal / 25);
      }

      if (isInvadingBotHalf(sq, botColor)) utility += 22;
      else if (INNER_CENTER.has(sq)) utility += 20;
      else if (isCentralAdvance(sq, enemyColor)) utility += 12;

      const urgent =
        pressuresBotKing || threatenedBotPieceVal >= 900 || freeCaptureUnlockVal >= 500;

      pushOption({
        upgradeType: 'freeze',
        square: sq,
        cost: 3,
        utility,
        urgent,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 5) LANDMINE (2c): Enemy entry corridors, guarding own Gold Mine, open files/diagonals
  // -------------------------------------------------------------------------
  const maxLandmines = tier === 'hard' ? 3 : 2;
  if (
    view.botCoins >= 2 &&
    view.ownLandmines.length < maxLandmines &&
    view.eligibleLandmineSquares.length > 0
  ) {
    const strategicSet = new Set<Square>(
      botColor === 'w' ? STRATEGIC_WHITE_MINE_SQUARES : STRATEGIC_BLACK_MINE_SQUARES,
    );

    for (const sq of view.eligibleLandmineSquares) {
      const attackers = enemyAttackMap.get(sq) ?? [];
      const attackedByHeavyOrMinor = attackers.some((a) => a.type !== 'p' && a.type !== 'k');
      const guardsOwnMine = isGuardingOwnMineSquare(sq, ownRealMineSquares, botColor);
      const isStrategicEntry = strategicSet.has(sq);
      const fileIdx = FILE_CHARS.indexOf(sq[0]);
      const isContestedOpenFile = ownPawnFiles[fileIdx] === 0 && attackedByHeavyOrMinor;

      let utility = 12;
      if (attackedByHeavyOrMinor) utility += 34;
      else if (attackers.length > 0) utility += 18;
      if (guardsOwnMine) utility += 32;
      if (isStrategicEntry) utility += 16;
      if (isContestedOpenFile) utility += 10;

      // Prefer forward border of bot's half (rank 4 for White, rank 5 for Black) when contested
      const borderRank = botColor === 'w' ? 4 : 5;
      if (Number(sq[1]) === borderRank && (attackers.length > 0 || guardsOwnMine)) {
        utility += 8;
      }

      pushOption({
        upgradeType: 'landmine',
        square: sq,
        cost: 2,
        utility,
        urgent: false,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 6) GOLD MINE (1c): Protected passive flank pawn (avoid attacked, center, or King-shield pawns)
  // -------------------------------------------------------------------------
  if (
    view.botCoins >= 1 &&
    ownRealMineSquares.length < 2 &&
    view.eligibleGoldMinePawns.length > 0
  ) {
    for (const sq of view.eligibleGoldMinePawns) {
      // NEVER put a real Gold Mine on a pawn the enemy can capture in 1 move!
      if ((enemyAttackMap.get(sq)?.length ?? 0) > 0) continue;

      const isDefended = (ownAttackMap.get(sq)?.length ?? 0) > 0;
      const isFlank = FLANK_PAWN_FILES.has(sq[0]);
      const isCenter = sq[0] === 'd' || sq[0] === 'e';
      const shieldsKing = isKingShieldPawn(sq, botKingSq, botColor);
      const advance = pawnAdvanceFromHome(sq, botColor);

      let utility = ownRealMineSquares.length === 0 ? 44 : 34;
      if (isDefended) utility += 16;
      if (isFlank) utility += 12;
      else if (SAFE_MINE_PAWN_FILES.has(sq[0])) utility += 5;
      if (isCenter) utility -= 16;
      if (shieldsKing) utility -= 22;
      if (advance >= 2) utility -= 14; // keep advanced pawns mobile for promotion!

      pushOption({
        upgradeType: 'gold_mine',
        square: sq,
        cost: 1,
        utility,
        urgent: false,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 7) DECOY GOLD MINE (1c): Tempting bait pawn (best AFTER owning a real Gold Mine!)
  // -------------------------------------------------------------------------
  const maxDecoys = tier === 'hard' ? 2 : 1;
  if (
    view.botCoins >= 1 &&
    view.ownDecoyGoldMines.length < maxDecoys &&
    view.eligibleDecoyGoldMinePawns.length > 0
  ) {
    for (const sq of view.eligibleDecoyGoldMinePawns) {
      const attackers = enemyAttackMap.get(sq) ?? [];
      const attackedByRaider = attackers.some(
        (a) => a.type === 'r' || a.type === 'b' || a.type === 'n',
      );
      const shieldsKing = isKingShieldPawn(sq, botKingSq, botColor);
      const advance = pawnAdvanceFromHome(sq, botColor);

      let utility = ownRealMineSquares.length >= 1 ? 38 : 22;
      if (attackedByRaider) utility += 26;
      else if (attackers.length > 0) utility += 14;
      if (advance >= 1) utility += 12;
      if (shieldsKing) utility -= 20;

      pushOption({
        upgradeType: 'decoyGoldMine',
        square: sq,
        cost: 1,
        utility,
        urgent: false,
      });
    }
  }

  return scored.sort((a, b) => b.utility - a.utility || a.cost - b.cost);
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

/* ============================================================================
 * COLOR-AWARE OPENING BOOK (Early Game Moves 1–4 for KOLAY, ORTA, ZOR + Move 1 for EKSTRA ZOR)
 * Every selected move is strictly validated against view.legalMoves (frozen/stunned/mine rules),
 * Radar-known landmines, check/mate threats, free-piece punishment, and heavy material blunders.
 * ============================================================================ */
interface OpeningStep {
  from: Square;
  to: Square;
}

type OpponentOpeningTag = 'e4' | 'd4' | 'any';

interface OpeningLine {
  id: string;
  color: Color;
  /** For Black responses: restrict line to a specific White first move ('e4', 'd4') or 'any' */
  vsOpening?: OpponentOpeningTag;
  moves: readonly OpeningStep[];
}

const EASY_OPENING_BOOK: readonly OpeningLine[] = [
  // White (1st move only — broad & slightly irregular casual pool)
  { id: 'easy_w_e4', color: 'w', moves: [{ from: 'e2', to: 'e4' }] },
  { id: 'easy_w_d4', color: 'w', moves: [{ from: 'd2', to: 'd4' }] },
  { id: 'easy_w_f4', color: 'w', moves: [{ from: 'f2', to: 'f4' }] },
  { id: 'easy_w_b3', color: 'w', moves: [{ from: 'b2', to: 'b3' }] },
  { id: 'easy_w_nc3', color: 'w', moves: [{ from: 'b1', to: 'c3' }] },
  { id: 'easy_w_e3', color: 'w', moves: [{ from: 'e2', to: 'e3' }] },
  // Black (1st move only — simple casual replies)
  { id: 'easy_b_e5', color: 'b', vsOpening: 'any', moves: [{ from: 'e7', to: 'e5' }] },
  { id: 'easy_b_c5', color: 'b', vsOpening: 'any', moves: [{ from: 'c7', to: 'c5' }] },
  { id: 'easy_b_d5', color: 'b', vsOpening: 'any', moves: [{ from: 'd7', to: 'd5' }] },
  { id: 'easy_b_e6', color: 'b', vsOpening: 'any', moves: [{ from: 'e7', to: 'e6' }] },
  { id: 'easy_b_g6', color: 'b', vsOpening: 'any', moves: [{ from: 'g7', to: 'g6' }] },
];

const MEDIUM_OPENING_BOOK: readonly OpeningLine[] = [
  // White (2–3 move solid fundamentals)
  {
    id: 'med_w_italian',
    color: 'w',
    moves: [
      { from: 'e2', to: 'e4' },
      { from: 'g1', to: 'f3' },
      { from: 'f1', to: 'c4' },
    ],
  },
  {
    id: 'med_w_london',
    color: 'w',
    moves: [
      { from: 'd2', to: 'd4' },
      { from: 'g1', to: 'f3' },
      { from: 'c1', to: 'f4' },
    ],
  },
  {
    id: 'med_w_english',
    color: 'w',
    moves: [
      { from: 'c2', to: 'c4' },
      { from: 'b1', to: 'c3' },
    ],
  },
  // Black vs e4
  {
    id: 'med_b_e4_e5',
    color: 'b',
    vsOpening: 'e4',
    moves: [
      { from: 'e7', to: 'e5' },
      { from: 'b8', to: 'c6' },
      { from: 'g8', to: 'f6' },
    ],
  },
  {
    id: 'med_b_e4_sicilian',
    color: 'b',
    vsOpening: 'e4',
    moves: [
      { from: 'c7', to: 'c5' },
      { from: 'b8', to: 'c6' },
      { from: 'd7', to: 'd6' },
    ],
  },
  {
    id: 'med_b_e4_french',
    color: 'b',
    vsOpening: 'e4',
    moves: [
      { from: 'e7', to: 'e6' },
      { from: 'd7', to: 'd5' },
      { from: 'g8', to: 'f6' },
    ],
  },
  // Black vs d4
  {
    id: 'med_b_d4_d5',
    color: 'b',
    vsOpening: 'd4',
    moves: [
      { from: 'd7', to: 'd5' },
      { from: 'e7', to: 'e6' },
      { from: 'g8', to: 'f6' },
    ],
  },
  {
    id: 'med_b_d4_nf6',
    color: 'b',
    vsOpening: 'd4',
    moves: [
      { from: 'g8', to: 'f6' },
      { from: 'e7', to: 'e6' },
      { from: 'd7', to: 'd5' },
    ],
  },
  {
    id: 'med_b_d4_e6',
    color: 'b',
    vsOpening: 'd4',
    moves: [
      { from: 'e7', to: 'e6' },
      { from: 'd7', to: 'd5' },
      { from: 'g8', to: 'f6' },
    ],
  },
  // Black vs other first moves (c4, Nf3, etc.)
  {
    id: 'med_b_any_nf6',
    color: 'b',
    vsOpening: 'any',
    moves: [
      { from: 'g8', to: 'f6' },
      { from: 'e7', to: 'e6' },
    ],
  },
  {
    id: 'med_b_any_e5',
    color: 'b',
    vsOpening: 'any',
    moves: [
      { from: 'e7', to: 'e5' },
      { from: 'b8', to: 'c6' },
    ],
  },
];

const HARD_OPENING_BOOK: readonly OpeningLine[] = [
  // White (3–4 move competitive repertoire)
  {
    id: 'hard_w_ruy_lopez',
    color: 'w',
    moves: [
      { from: 'e2', to: 'e4' },
      { from: 'g1', to: 'f3' },
      { from: 'f1', to: 'b5' },
      { from: 'b1', to: 'c3' },
    ],
  },
  {
    id: 'hard_w_italian',
    color: 'w',
    moves: [
      { from: 'e2', to: 'e4' },
      { from: 'g1', to: 'f3' },
      { from: 'f1', to: 'c4' },
      { from: 'b1', to: 'c3' },
    ],
  },
  {
    id: 'hard_w_qg_nc3',
    color: 'w',
    moves: [
      { from: 'd2', to: 'd4' },
      { from: 'c2', to: 'c4' },
      { from: 'b1', to: 'c3' },
      { from: 'g1', to: 'f3' },
    ],
  },
  {
    id: 'hard_w_qg_nf3',
    color: 'w',
    moves: [
      { from: 'd2', to: 'd4' },
      { from: 'c2', to: 'c4' },
      { from: 'g1', to: 'f3' },
      { from: 'b1', to: 'c3' },
    ],
  },
  {
    id: 'hard_w_reti',
    color: 'w',
    moves: [
      { from: 'g1', to: 'f3' },
      { from: 'd2', to: 'd4' },
      { from: 'c2', to: 'c4' },
      { from: 'b1', to: 'c3' },
    ],
  },
  {
    id: 'hard_w_english',
    color: 'w',
    moves: [
      { from: 'c2', to: 'c4' },
      { from: 'b1', to: 'c3' },
      { from: 'g2', to: 'g3' },
      { from: 'f1', to: 'g2' },
    ],
  },
  // Black vs e4 (Sicilian, Caro-Kann, French, Main e5)
  {
    id: 'hard_b_e4_sicilian',
    color: 'b',
    vsOpening: 'e4',
    moves: [
      { from: 'c7', to: 'c5' },
      { from: 'b8', to: 'c6' },
      { from: 'd7', to: 'd6' },
      { from: 'g8', to: 'f6' },
    ],
  },
  {
    id: 'hard_b_e4_carokann',
    color: 'b',
    vsOpening: 'e4',
    moves: [
      { from: 'c7', to: 'c6' },
      { from: 'd7', to: 'd5' },
      { from: 'g8', to: 'f6' },
      { from: 'c8', to: 'f5' },
    ],
  },
  {
    id: 'hard_b_e4_french',
    color: 'b',
    vsOpening: 'e4',
    moves: [
      { from: 'e7', to: 'e6' },
      { from: 'd7', to: 'd5' },
      { from: 'g8', to: 'f6' },
      { from: 'f8', to: 'e7' },
    ],
  },
  {
    id: 'hard_b_e4_main',
    color: 'b',
    vsOpening: 'e4',
    moves: [
      { from: 'e7', to: 'e5' },
      { from: 'b8', to: 'c6' },
      { from: 'g8', to: 'f6' },
      { from: 'f8', to: 'c5' },
    ],
  },
  // Black vs d4 (King's Indian, Slav, QGD)
  {
    id: 'hard_b_d4_kid',
    color: 'b',
    vsOpening: 'd4',
    moves: [
      { from: 'g8', to: 'f6' },
      { from: 'g7', to: 'g6' },
      { from: 'f8', to: 'g7' },
      { from: 'd7', to: 'd6' },
    ],
  },
  {
    id: 'hard_b_d4_slav',
    color: 'b',
    vsOpening: 'd4',
    moves: [
      { from: 'd7', to: 'd5' },
      { from: 'c7', to: 'c6' },
      { from: 'g8', to: 'f6' },
      { from: 'c8', to: 'f5' },
    ],
  },
  {
    id: 'hard_b_d4_qgd',
    color: 'b',
    vsOpening: 'd4',
    moves: [
      { from: 'd7', to: 'd5' },
      { from: 'e7', to: 'e6' },
      { from: 'g8', to: 'f6' },
      { from: 'f8', to: 'e7' },
    ],
  },
  // Black vs other first moves
  {
    id: 'hard_b_any_kid',
    color: 'b',
    vsOpening: 'any',
    moves: [
      { from: 'g8', to: 'f6' },
      { from: 'g7', to: 'g6' },
      { from: 'f8', to: 'g7' },
      { from: 'd7', to: 'd6' },
    ],
  },
  {
    id: 'hard_b_any_e5',
    color: 'b',
    vsOpening: 'any',
    moves: [
      { from: 'e7', to: 'e5' },
      { from: 'b8', to: 'c6' },
      { from: 'g8', to: 'f6' },
    ],
  },
];

const EXTRA_HARD_TURN1_WHITE_BOOK: readonly OpeningLine[] = [
  { id: 'xh_w_e4', color: 'w', moves: [{ from: 'e2', to: 'e4' }] },
  { id: 'xh_w_d4', color: 'w', moves: [{ from: 'd2', to: 'd4' }] },
  { id: 'xh_w_c4', color: 'w', moves: [{ from: 'c2', to: 'c4' }] },
  { id: 'xh_w_nf3', color: 'w', moves: [{ from: 'g1', to: 'f3' }] },
];

function countBoardPieces(chess: Chess): number {
  let count = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell) count += 1;
    }
  }
  return count;
}

function detectWhiteFirstMoveTag(chess: Chess): OpponentOpeningTag {
  const e4 = chess.get('e4');
  if (e4 && e4.color === 'w' && e4.type === 'p' && !chess.get('e2')) {
    return 'e4';
  }
  const d4 = chess.get('d4');
  if (d4 && d4.color === 'w' && d4.type === 'p' && !chess.get('d2')) {
    return 'd4';
  }
  return 'any';
}

function computeMaterialBalance(chess: Chess, forColor: Color): number {
  let score = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      score += (cell.color === forColor ? 1 : -1) * PIECE_VALUES[cell.type];
    }
  }
  return score;
}

/**
 * Mandatory tactical safety guard for any Opening Book candidate:
 *  - Must exist in `view.legalMoves` (automatically excludes frozen, stunned, & mine pawns)
 *  - Must NOT step onto a Radar-known enemy landmine
 *  - Must NOT ignore an opponent blunder giving a free minor/major piece (for Medium/Hard)
 *  - Must NOT allow an immediate checkmate, check threat, or heavy material loss (>= 180cp net)
 */
function isOpeningMoveSafe(
  view: BotVisibleView,
  move: Move,
  mode: GameMode,
  memory: BotMemory,
): boolean {
  const botColor = view.botColor;

  if (move.piece !== 'k' && memory.knownEnemyLandmines.has(move.to)) {
    return false;
  }

  const beforeBoard = new Chess(view.fen);
  const materialBefore = computeMaterialBalance(beforeBoard, botColor);

  // For Medium/Hard: if opponent blundered a free minor/major piece (>= 300cp), skip book and punish it!
  if (mode === 'bot-medium' || mode === 'bot-hard') {
    const enemyColor: Color = botColor === 'w' ? 'b' : 'w';
    const enemyDefenders = buildAttackMap(beforeBoard, enemyColor);
    const hasFreeHighCapture = view.legalMoves.some(
      (m) =>
        m.captured &&
        PIECE_VALUES[m.captured] >= 300 &&
        (enemyDefenders.get(m.to)?.length ?? 0) === 0,
    );
    if (hasFreeHighCapture && !move.captured) {
      return false;
    }
  }

  const afterBoard = new Chess(view.fen);
  const played = afterBoard.move({
    from: move.from,
    to: move.to,
    promotion: move.promotion ?? 'q',
  });
  if (!played) return false;

  const replies = afterBoard.moves({ verbose: true });
  for (const reply of replies) {
    // Reject if opening move walks into immediate check or checkmate!
    if (reply.san.includes('#') || reply.san.includes('+')) {
      return false;
    }

    if (reply.captured) {
      afterBoard.move({
        from: reply.from,
        to: reply.to,
        promotion: reply.promotion ?? 'q',
      });

      if (afterBoard.isCheckmate()) {
        afterBoard.undo();
        return false;
      }

      // Compute best immediate material after bot's strongest recapture (if any)
      let bestAfterRecapture = computeMaterialBalance(afterBoard, botColor);
      const recaptures = afterBoard
        .moves({ verbose: true })
        .filter((r) => Boolean(r.captured));
      for (const recap of recaptures) {
        afterBoard.move({
          from: recap.from,
          to: recap.to,
          promotion: recap.promotion ?? 'q',
        });
        const bal = computeMaterialBalance(afterBoard, botColor);
        if (bal > bestAfterRecapture) bestAfterRecapture = bal;
        afterBoard.undo();
      }
      afterBoard.undo();

      // Allow sound pawn gambits (<= 120cp, e.g. Queen's Gambit 2. c4), reject heavy piece losses (>= 180cp)
      const netLoss = materialBefore - bestAfterRecapture;
      if (netLoss >= 180) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Selects a validated, color-aware Opening Book move for early turns (1–4),
 * sticking to a randomly picked opening line per match stored in `memory.openingLineId`.
 * Returns `null` when out of book, when a piece is frozen/blocked, or if the safety check fails.
 */
export function selectOpeningBookMove(
  view: BotVisibleView,
  mode: GameMode,
  memory: BotMemory,
  rng: () => number = Math.random,
): BotAction | null {
  if (view.turn !== view.botColor) return null;
  if (view.inCheck || view.checkmateDanger || view.doubleStep) return null;

  const maxTurn =
    mode === 'bot-easy'
      ? 1
      : mode === 'bot-medium'
        ? 3
        : mode === 'bot-hard'
          ? 4
          : mode === 'bot-extra-hard'
            ? 1
            : 0;
  if (maxTurn === 0 || view.turnNumber < 1 || view.turnNumber > maxTurn) {
    return null;
  }

  // Extra-Hard uses turn-1 variety ONLY for White (starting position); Black & turns 2+ go straight to Stockfish!
  if (mode === 'bot-extra-hard' && view.botColor !== 'w') {
    return null;
  }

  const chess = new Chess(view.fen);
  const pieceCount = countBoardPieces(chess);
  // Ensure we're in a real early-game opening (never intercept synthetic/endgame test positions)
  if (mode === 'bot-extra-hard' ? pieceCount < 32 : pieceCount < 28) {
    return null;
  }

  const book =
    mode === 'bot-easy'
      ? EASY_OPENING_BOOK
      : mode === 'bot-medium'
        ? MEDIUM_OPENING_BOOK
        : mode === 'bot-hard'
          ? HARD_OPENING_BOOK
          : EXTRA_HARD_TURN1_WHITE_BOOK;

  const stepIndex = view.turnNumber - 1;
  let activeLine: OpeningLine | undefined;

  if (memory.openingLineId) {
    activeLine = book.find(
      (line) => line.id === memory.openingLineId && line.color === view.botColor,
    );
  }

  if (!activeLine) {
    // Pick a fresh random opening line on Turn 1 matching botColor & opponent's opening
    if (stepIndex !== 0) return null;

    let eligibleLines = book.filter((line) => line.color === view.botColor);
    if (view.botColor === 'b' && (mode === 'bot-medium' || mode === 'bot-hard')) {
      const oppTag = detectWhiteFirstMoveTag(chess);
      const specific = eligibleLines.filter((line) => line.vsOpening === oppTag);
      eligibleLines =
        specific.length > 0
          ? specific
          : eligibleLines.filter((line) => line.vsOpening === 'any');
    }

    // Filter to lines whose move 1 is currently legal (unfrozen) and tactically safe
    const validLines = eligibleLines.filter((line) => {
      const firstStep = line.moves[0];
      if (!firstStep) return false;
      const legalMatch = view.legalMoves.find(
        (m) => m.from === firstStep.from && m.to === firstStep.to,
      );
      return Boolean(legalMatch && isOpeningMoveSafe(view, legalMatch, mode, memory));
    });

    if (validLines.length === 0) return null;
    activeLine = pickRandom(validLines, rng);
    memory.openingLineId = activeLine.id;
  }

  const step = activeLine.moves[stepIndex];
  if (!step) return null;

  const matchingLegal = view.legalMoves.find(
    (m) => m.from === step.from && m.to === step.to,
  );
  if (!matchingLegal) return null;

  if (!isOpeningMoveSafe(view, matchingLegal, mode, memory)) {
    return null;
  }

  return {
    type: 'MAKE_MOVE',
    from: matchingLegal.from,
    to: matchingLegal.to,
    ...(matchingLegal.promotion ? { promotion: 'q' as PromotionPiece } : {}),
  };
}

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

  // Early-game Opening Book (Turn 1 casual pool for White & Black)
  const memory = options.memory ?? createInitialBotMemory();
  const bookMove = selectOpeningBookMove(view, 'bot-easy', memory, rng);
  if (bookMove) return bookMove;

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

  // 2) TACTICAL MARKET DECISIONS (Utility-scored + 2c emergency reserve; no Radar so ORTA can fall for bluffs)
  if (!alreadyBought && !view.doubleStep && !view.inCheck) {
    const emptyMem = createInitialBotMemory();
    const marketOptions = evaluateMarketCandidates(view, chess, candidates, emptyMem, 'medium');

    // Allow occasional early-game bluff/decoy roll for ORTA when coins == 1 and safe decoy exists
    if (
      view.botCoins === 1 &&
      view.eligibleDecoyGoldMinePawns.length > 0 &&
      computeEmergencyReserve(chess, view) === 0 &&
      rng() < 0.2
    ) {
      const decoyCandidate = marketOptions.find((o) => o.upgradeType === 'decoyGoldMine');
      if (decoyCandidate) {
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'decoyGoldMine',
          square: decoyCandidate.square,
        };
      }
    }

    // If best option clears ORTA's utility threshold (42), buy it; otherwise SAVE coins!
    const viable = marketOptions.filter((o) => o.utility >= 42);
    if (viable.length > 0) {
      // ORTA picks among top tied/near-tied options (within 6 pts) for slight natural variety
      const topScore = viable[0].utility;
      const topBand = viable.filter((o) => topScore - o.utility <= 6);
      const chosenOpt = pickRandom(topBand.slice(0, Math.min(3, topBand.length)), rng);
      return {
        type: 'BUY_UPGRADE',
        upgradeType: chosenOpt.upgradeType,
        square: chosenOpt.square,
      };
    }
  }

  // 3) Early-game Opening Book (Turns 1–3 solid fundamentals with mandatory safety guard)
  const memory = options.memory ?? createInitialBotMemory();
  const bookMove = selectOpeningBookMove(view, 'bot-medium', memory, rng);
  if (bookMove) return bookMove;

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

  // 2) TACTICAL MARKET INTELLIGENCE (Full Utility Scoring + Radar Memory + 2c Emergency Reserve)
  // Max 1 purchase per turn; if no item clears the utility threshold (48), SAVE coins and move!
  if (!alreadyBought && !view.doubleStep && !view.inCheck) {
    const marketOptions = evaluateMarketCandidates(view, chess, candidates, memory, 'hard');
    const bestOpt = marketOptions[0];
    if (bestOpt && bestOpt.utility >= 48) {
      const topBand = marketOptions.filter((o) => bestOpt.utility - o.utility <= 2);
      const chosen = pickRandom(topBand.slice(0, Math.min(2, topBand.length)), rng);
      return {
        type: 'BUY_UPGRADE',
        upgradeType: chosen.upgradeType,
        square: chosen.square,
      };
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

  // Early-game Opening Book (Turns 1–4 competitive repertoire with mandatory safety guard)
  const bookMove = selectOpeningBookMove(view, 'bot-hard', memory, rng);
  if (bookMove) return bookMove;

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

  // 1B) Turn-1 White variety ONLY (e4 / d4 / c4 / Nf3); Black & moves 2+ go straight to Stockfish MultiPV!
  const turn1BookMove = selectOpeningBookMove(view, 'bot-extra-hard', memory, rng);
  if (turn1BookMove) return turn1BookMove;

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
