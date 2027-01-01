import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import {
  ARMOR_PIERCING_COST,
  CAPTURE_POINTS,
  COLOR_NAMES_TR,
  GOLD_MINE_MAX_COINS,
  PIECE_NAMES_TR,
  PROMOTION_BONUS_COINS,
  UPGRADE_CATALOG,
  type BoardEffect,
  type CheckAlert,
  type CheckmateDangerState,
  type Color,
  type CreateGameOptions,
  type DecoyGoldMineEntry,
  type ForkAlert,
  type FrozenTrapEntry,
  type GameEventLog,
  type GameOverState,
  type GameState,
  type HeroicMoveAlert,
  type LandmineEntry,
  type PieceModifiersMap,
  type PieceUpgrade,
  type PromotionPiece,
  type RadarRevealState,
  type ToastNotification,
  type UpgradeType,
} from '../types/game';

let uidCounter = 0;
function nextId(prefix: string): string {
  uidCounter += 1;
  return `${prefix}_${Date.now()}_${uidCounter}`;
}

/** Deep-clones the PieceModifiersMap so engine transitions remain purely immutable. */
export function cloneModifiers(modifiers: PieceModifiersMap): PieceModifiersMap {
  const copy: PieceModifiersMap = {};
  for (const [sq, list] of Object.entries(modifiers)) {
    if (list && list.length > 0) {
      copy[sq] = list.map((u) => ({ ...u }));
    }
  }
  return copy;
}

export function hasModifier(
  modifiers: PieceModifiersMap,
  square: string,
  type: UpgradeType,
): boolean {
  return (modifiers[square] ?? []).some((u) => u.type === type);
}

/** Returns true if `square` already holds a real Gold Mine (`gold_mine`) or Decoy Gold Mine (`decoyGoldMine`). */
export function hasAnyGoldMineOnSquare(state: GameState, square: Square): boolean {
  return (
    hasModifier(state.pieceModifiers, square, 'gold_mine') ||
    Boolean(state.decoyGoldMines[square])
  );
}

function cloneLandmines(
  landmines: Record<string, LandmineEntry>,
): Record<string, LandmineEntry> {
  const copy: Record<string, LandmineEntry> = {};
  for (const [sq, entry] of Object.entries(landmines)) {
    if (entry) copy[sq] = { ...entry };
  }
  return copy;
}

function cloneDecoyGoldMines(
  decoys: Record<string, DecoyGoldMineEntry>,
): Record<string, DecoyGoldMineEntry> {
  const copy: Record<string, DecoyGoldMineEntry> = {};
  for (const [sq, entry] of Object.entries(decoys)) {
    if (entry) copy[sq] = { ...entry };
  }
  return copy;
}

function cloneFrozenByTrap(
  frozen: Record<string, FrozenTrapEntry>,
): Record<string, FrozenTrapEntry> {
  const copy: Record<string, FrozenTrapEntry> = {};
  for (const [sq, entry] of Object.entries(frozen)) {
    if (entry) copy[sq] = { ...entry };
  }
  return copy;
}

function cloneRadarReveals(
  reveals: Record<Color, RadarRevealState>,
): Record<Color, RadarRevealState> {
  return {
    w: {
      squares: [...reveals.w.squares],
      mines: [...reveals.w.mines],
      decoys: [...reveals.w.decoys],
    },
    b: {
      squares: [...reveals.b.squares],
      mines: [...reveals.b.mines],
      decoys: [...reveals.b.decoys],
    },
  };
}

export function isOwnHalfSquare(color: Color, square: Square): boolean {
  const rankNum = Number(square[1]);
  return color === 'w' ? rankNum >= 1 && rankNum <= 4 : rankNum >= 5 && rankNum <= 8;
}

function getAdjacentSquares(square: Square): Square[] {
  const fIdx = FILE_CHARS.indexOf(square[0]);
  const rNum = Number(square[1]);
  const result: Square[] = [];
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (df === 0 && dr === 0) continue;
      const nf = fIdx + df;
      const nr = rNum + dr;
      if (nf >= 0 && nf <= 7 && nr >= 1 && nr <= 8) {
        result.push(`${FILE_CHARS[nf]}${nr}` as Square);
      }
    }
  }
  return result;
}

/**
 * Checks whether a frozen/stunned piece on `square` is blocked from moving.
 * Never deadlocks the game: if the active player has NO other legal moves
 * (e.g. in check and only the frozen piece can save the King), movement is allowed.
 */
export function isFrozenMoveBlocked(state: GameState, square: Square): boolean {
  const entry = state.frozenByTrap[square];
  if (!entry || entry.owner !== state.turn) return false;

  const chess = new Chess(state.fen);
  const allLegal = chess.moves({ verbose: true });
  const hasUnfrozenAlternative = allLegal.some(
    (m) =>
      !hasModifier(state.pieceModifiers, m.from, 'gold_mine') &&
      !state.decoyGoldMines[m.from] &&
      !state.frozenByTrap[m.from],
  );
  return hasUnfrozenAlternative;
}

function thawFrozenPiecesForColor(
  frozen: Record<string, FrozenTrapEntry>,
  color: Color,
): { frozen: Record<string, FrozenTrapEntry>; effects: BoardEffect[] } {
  const next = cloneFrozenByTrap(frozen);
  const effects: BoardEffect[] = [];

  for (const [sq, entry] of Object.entries(next)) {
    if (entry.owner !== color) continue;
    const remaining = entry.turnsRemaining - 1;
    if (remaining <= 0) {
      delete next[sq];
      effects.push({
        id: nextId('fx'),
        kind: 'ice_thaw',
        square: sq as Square,
        createdAt: Date.now(),
      });
    } else {
      entry.turnsRemaining = remaining;
    }
  }

  return { frozen: next, effects };
}

function relocateRadarRevealsAfterMove(
  reveals: Record<Color, RadarRevealState>,
  move: Move,
  capturedSquare: Square | null,
): Record<Color, RadarRevealState> {
  const next = cloneRadarReveals(reveals);
  const colors: Color[] = ['w', 'b'];

  for (const c of colors) {
    let squares = next[c].squares;
    if (capturedSquare) {
      squares = squares.filter((sq) => sq !== capturedSquare);
    }
    if (squares.includes(move.from)) {
      squares = squares.map((sq) => (sq === move.from ? move.to : sq));
    }
    if (move.flags.includes('k') || move.flags.includes('q')) {
      const rookMoves: Record<string, [Square, Square]> = {
        g1: ['h1', 'f1'],
        c1: ['a1', 'd1'],
        g8: ['h8', 'f8'],
        c8: ['a8', 'd8'],
      };
      const pair = rookMoves[move.to];
      if (pair && squares.includes(pair[0])) {
        squares = squares.map((sq) => (sq === pair[0] ? pair[1] : sq));
      }
    }
    next[c].squares = Array.from(new Set(squares));
  }

  return next;
}

/**
 * Flips the active side in a FEN string while clearing the en passant square
 * and advancing clocks cleanly.
 */
export function flipTurnInFen(fen: string, advanceClocks = true): string {
  const parts = fen.split(' ');
  const currentTurn = parts[1] as Color;
  const nextTurn: Color = currentTurn === 'w' ? 'b' : 'w';
  parts[1] = nextTurn;
  parts[3] = '-'; // En passant is only valid immediately after a double pawn push

  if (advanceClocks) {
    parts[4] = String(Number(parts[4] || 0) + 1);
    if (currentTurn === 'b') {
      parts[5] = String(Number(parts[5] || 1) + 1);
    }
  }
  return parts.join(' ');
}

function findKingSquare(chess: Chess, color: Color): Square | undefined {
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.type === 'k' && cell.color === color) {
        return cell.square;
      }
    }
  }
  return undefined;
}

/**
 * Checks whether `color` can legally capture `targetSquare` with Armor Piercing
 * (Zırh Delici — 2 Coin) to save themselves from checkmate danger:
 *  1) Either `color` already has a friendly piece with `armor_piercing` that can
 *     legally capture `targetSquare`, OR
 *  2) `color` has enough Coin (>= ARMOR_PIERCING_COST) AND at least one eligible
 *     non-Gold-Mine piece (all pieces including King) that can legally capture `targetSquare`.
 */
function canSaveWithArmorPiercing(
  state: GameState,
  chess: Chess,
  color: Color,
  targetSquare: Square,
): boolean {
  const apDef = UPGRADE_CATALOG.armor_piercing;
  const legalMoves = chess.moves({ verbose: true });

  // Already equipped with Armor Piercing on a piece that can capture targetSquare
  const alreadyEquippedCanCapture = legalMoves.some(
    (m) =>
      m.to === targetSquare &&
      hasModifier(state.pieceModifiers, m.from, 'armor_piercing') &&
      !hasModifier(state.pieceModifiers, m.from, 'gold_mine') &&
      !state.decoyGoldMines[m.from],
  );
  if (alreadyEquippedCanCapture) return true;

  // Or has enough Coin to buy Armor Piercing for any eligible attacking piece (including King!)
  if (state.scores[color] < ARMOR_PIERCING_COST) return false;

  return legalMoves.some((m) => {
    if (m.to !== targetSquare) return false;
    if (!apDef.eligiblePieces.includes(m.piece)) return false;
    if (hasModifier(state.pieceModifiers, m.from, 'gold_mine')) return false;
    if (state.decoyGoldMines[m.from]) return false;
    return true;
  });
}

function detectGameOver(chess: Chess): GameOverState | null {
  if (!chess.isGameOver()) return null;

  if (chess.isCheckmate()) {
    const loser: Color = chess.turn();
    const winner: Color = loser === 'w' ? 'b' : 'w';
    const checkmatedKingSquare = findKingSquare(chess, loser);

    return {
      reason: 'checkmate',
      winner,
      headline: `${COLOR_NAMES_TR[winner]} Kazandı!`,
      detail: `Şah Mat — ${COLOR_NAMES_TR[winner]} taktiksel üstünlükle oyunu bitirdi.`,
      checkmatedKingSquare,
    };
  }
  if (chess.isStalemate()) {
    return {
      reason: 'stalemate',
      winner: null,
      headline: 'Beraberlik (Pat)',
      detail: `${COLOR_NAMES_TR[chess.turn()]} için yasal hamle kalmadı.`,
    };
  }
  if (chess.isThreefoldRepetition()) {
    return {
      reason: 'draw_threefold',
      winner: null,
      headline: 'Beraberlik',
      detail: 'Üç kez konum tekrarı nedeniyle oyun berabere bitti.',
    };
  }
  if (chess.isInsufficientMaterial()) {
    return {
      reason: 'draw_insufficient',
      winner: null,
      headline: 'Beraberlik',
      detail: 'Mat için yetersiz taş materyali kaldı.',
    };
  }
  return {
    reason: 'draw_fifty_move',
    winner: null,
    headline: 'Beraberlik',
    detail: '50 hamle kuralı veya beraberlik koşulu nedeniyle oyun sona erdi.',
  };
}

/**
 * Advances Gold Mine vaults for all surviving Gold Mine pawns belonging to
 * `activeColor` at the start of their turn (only after a valid move completed).
 * Accumulates +1 locked Coin per turn (0 -> 1 -> 2 -> 3 -> 4).
 * At 4/4, pays out +4 COIN to owner and reverts the piece back to a normal pawn!
 */
function tickGoldMinesForTurn(
  fen: string,
  modifiers: PieceModifiersMap,
  activeColor: Color,
  turnNumber: number,
): {
  modifiers: PieceModifiersMap;
  goldEarned: number;
  logs: GameEventLog[];
  toasts: ToastNotification[];
  effects: BoardEffect[];
  payoutCount: number;
} {
  const chess = new Chess(fen);
  const nextModifiers = cloneModifiers(modifiers);
  const logs: GameEventLog[] = [];
  const toasts: ToastNotification[] = [];
  const effects: BoardEffect[] = [];
  let goldEarned = 0;
  let payoutCount = 0;

  for (const [sq, upgrades] of Object.entries(nextModifiers)) {
    const piece = chess.get(sq as Square);
    if (!piece || piece.color !== activeColor || piece.type !== 'p') continue;

    let completedMine = false;
    for (const upgrade of upgrades) {
      if (upgrade.type !== 'gold_mine') continue;
      const maxCoins = upgrade.maxCoins ?? GOLD_MINE_MAX_COINS;
      const nextStored = (upgrade.storedCoins ?? 0) + 1;

      if (nextStored >= maxCoins) {
        completedMine = true;
        goldEarned += maxCoins;
        payoutCount += 1;

        effects.push({
          id: nextId('fx'),
          kind: 'gold_mine_complete',
          square: sq as Square,
          label: `MINE COMPLETE! +${maxCoins}`,
          coinsAmount: maxCoins,
          createdAt: Date.now(),
        });
        logs.push({
          id: nextId('log'),
          turnNumber,
          actor: activeColor,
          kind: 'gold_mine',
          message: `MINE COMPLETE! ${COLOR_NAMES_TR[activeColor]} Altın Madeni (${sq.toUpperCase()}) ${maxCoins}/${maxCoins} tamamlandı (+${maxCoins} Coin) ve normal piyona dönüştü!`,
          pointsDelta: maxCoins,
          timestamp: Date.now(),
        });
        toasts.push({
          id: nextId('toast'),
          title: `MINE COMPLETE! +${maxCoins} COIN`,
          subtitle: `${sq.toUpperCase()} madeni tamamlandı ve tekrar normal piyona dönüştü!`,
          variant: 'gold',
        });
      } else {
        upgrade.storedCoins = nextStored;
        upgrade.maxCoins = maxCoins;
      }
    }

    // Revert completed Gold Mine back to a normal pawn by stripping the gold_mine modifier
    if (completedMine) {
      const remaining = upgrades.filter((u) => u.type !== 'gold_mine');
      if (remaining.length > 0) {
        nextModifiers[sq] = remaining;
      } else {
        delete nextModifiers[sq];
      }
    }
  }

  return { modifiers: nextModifiers, goldEarned, logs, toasts, effects, payoutCount };
}

const KNIGHT_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
];

const FILE_CHARS = 'abcdefgh';

/**
 * Checks whether any Knight belonging to `attackerColor` currently threatens
 * 2 or more enemy pieces (including King, shielded pieces, and Gold Mine pawns).
 * Prioritizes `preferredSquare` (the Knight that just moved) when provided.
 */
export function detectKnightFork(
  fen: string,
  attackerColor: Color,
  preferredSquare?: Square,
): ForkAlert | null {
  const chess = new Chess(fen);
  const enemyColor: Color = attackerColor === 'w' ? 'b' : 'w';

  const getEnemyTargetsFrom = (sq: Square): Square[] => {
    const fileIdx = FILE_CHARS.indexOf(sq[0]);
    const rankNum = Number(sq[1]);
    const targets: Square[] = [];

    for (const [df, dr] of KNIGHT_OFFSETS) {
      const nf = fileIdx + df;
      const nr = rankNum + dr;
      if (nf < 0 || nf > 7 || nr < 1 || nr > 8) continue;
      const targetSq = `${FILE_CHARS[nf]}${nr}` as Square;
      const occupant = chess.get(targetSq);
      if (occupant && occupant.color === enemyColor) {
        targets.push(targetSq);
      }
    }
    return targets;
  };

  // 1. Check the just-moved Knight first
  if (preferredSquare) {
    const piece = chess.get(preferredSquare);
    if (piece && piece.color === attackerColor && piece.type === 'n') {
      const targets = getEnemyTargetsFrom(preferredSquare);
      if (targets.length >= 2) {
        return {
          id: nextId('fork'),
          knightSquare: preferredSquare,
          targets,
          color: attackerColor,
        };
      }
    }
  }

  // 2. Check all friendly Knights on the board, picking the strongest fork if any
  let bestSquare: Square | null = null;
  let bestTargets: Square[] = [];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== attackerColor || cell.type !== 'n') continue;
      const targets = getEnemyTargetsFrom(cell.square);
      if (targets.length >= 2 && targets.length > bestTargets.length) {
        bestSquare = cell.square;
        bestTargets = targets;
      }
    }
  }

  if (bestSquare) {
    return {
      id: nextId('fork'),
      knightSquare: bestSquare,
      targets: bestTargets,
      color: attackerColor,
    };
  }
  return null;
}

const DIAGONAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const ORTHOGONAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const ALL_RAY_DIRS: ReadonlyArray<readonly [number, number]> = [
  ...ORTHOGONAL_DIRS,
  ...DIAGONAL_DIRS,
];

const FORK_PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

/** Pure board-geometry attack check (strictly visible FEN only — never reads hidden traps/buffs). */
function isSquareAttackedByColor(chess: Chess, targetSq: Square, byColor: Color): boolean {
  const tf = FILE_CHARS.indexOf(targetSq[0]);
  const tr = Number(targetSq[1]);

  // 1. Enemy Pawns attacking targetSq
  const pawnRank = tr + (byColor === 'w' ? -1 : 1);
  if (pawnRank >= 1 && pawnRank <= 8) {
    for (const df of [-1, 1]) {
      const pf = tf + df;
      if (pf >= 0 && pf <= 7) {
        const occ = chess.get(`${FILE_CHARS[pf]}${pawnRank}` as Square);
        if (occ && occ.color === byColor && occ.type === 'p') return true;
      }
    }
  }

  // 2. Knights
  for (const [df, dr] of KNIGHT_OFFSETS) {
    const nf = tf + df;
    const nr = tr + dr;
    if (nf < 0 || nf > 7 || nr < 1 || nr > 8) continue;
    const occ = chess.get(`${FILE_CHARS[nf]}${nr}` as Square);
    if (occ && occ.color === byColor && occ.type === 'n') return true;
  }

  // 3. King (adjacent squares)
  for (const [df, dr] of ALL_RAY_DIRS) {
    const kf = tf + df;
    const kr = tr + dr;
    if (kf < 0 || kf > 7 || kr < 1 || kr > 8) continue;
    const occ = chess.get(`${FILE_CHARS[kf]}${kr}` as Square);
    if (occ && occ.color === byColor && occ.type === 'k') return true;
  }

  // 4. Sliding pieces: Rooks/Queens on orthogonal rays, Bishops/Queens on diagonal rays
  for (const [df, dr] of ORTHOGONAL_DIRS) {
    let f = tf + df;
    let r = tr + dr;
    while (f >= 0 && f <= 7 && r >= 1 && r <= 8) {
      const occ = chess.get(`${FILE_CHARS[f]}${r}` as Square);
      if (occ) {
        if (occ.color === byColor && (occ.type === 'r' || occ.type === 'q')) return true;
        break;
      }
      f += df;
      r += dr;
    }
  }

  for (const [df, dr] of DIAGONAL_DIRS) {
    let f = tf + df;
    let r = tr + dr;
    while (f >= 0 && f <= 7 && r >= 1 && r <= 8) {
      const occ = chess.get(`${FILE_CHARS[f]}${r}` as Square);
      if (occ) {
        if (occ.color === byColor && (occ.type === 'b' || occ.type === 'q')) return true;
        break;
      }
      f += df;
      r += dr;
    }
  }

  return false;
}

/**
 * Checks whether the just-moved piece at `movedToSquare` forks at least 2 valuable enemy pieces
 * (King, Queen, Rook, Bishop, or Knight — excluding pawns) using strictly visible board positions.
 * Used for automatic FORK!!! triggers in VS BOT modes (never reads hidden traps or buffs).
 */
export function detectValuablePieceFork(
  fen: string,
  attackerColor: Color,
  movedToSquare: Square,
): ForkAlert | null {
  const chess = new Chess(fen);
  const attacker = chess.get(movedToSquare);
  if (!attacker || attacker.color !== attackerColor) return null;

  const enemyColor: Color = attackerColor === 'w' ? 'b' : 'w';
  const af = FILE_CHARS.indexOf(movedToSquare[0]);
  const ar = Number(movedToSquare[1]);

  const attackedValuable: Array<{ square: Square; type: PieceSymbol }> = [];

  const pushIfValuableEnemy = (f: number, r: number): boolean => {
    if (f < 0 || f > 7 || r < 1 || r > 8) return true; // out of bounds stops rays
    const sq = `${FILE_CHARS[f]}${r}` as Square;
    const occ = chess.get(sq);
    if (!occ) return false;
    if (occ.color === enemyColor && occ.type !== 'p') {
      attackedValuable.push({ square: sq, type: occ.type });
    }
    return true; // occupied square stops sliding rays
  };

  if (attacker.type === 'n') {
    for (const [df, dr] of KNIGHT_OFFSETS) {
      pushIfValuableEnemy(af + df, ar + dr);
    }
  } else if (attacker.type === 'p') {
    const dir = attackerColor === 'w' ? 1 : -1;
    pushIfValuableEnemy(af - 1, ar + dir);
    pushIfValuableEnemy(af + 1, ar + dir);
  } else if (attacker.type === 'k') {
    for (const [df, dr] of ALL_RAY_DIRS) {
      pushIfValuableEnemy(af + df, ar + dr);
    }
  } else {
    const dirs =
      attacker.type === 'b'
        ? DIAGONAL_DIRS
        : attacker.type === 'r'
          ? ORTHOGONAL_DIRS
          : ALL_RAY_DIRS;
    for (const [df, dr] of dirs) {
      let f = af + df;
      let r = ar + dr;
      while (f >= 0 && f <= 7 && r >= 1 && r <= 8) {
        if (pushIfValuableEnemy(f, r)) break;
        f += df;
        r += dr;
      }
    }
  }

  if (attackedValuable.length < 2) return null;

  // Filter out false-positive "stares" for King/Rook/Queen while keeping all real tactical forks
  const attackerVal = FORK_PIECE_VALUE[attacker.type];
  let qualifiedTargets = attackedValuable;

  if (attacker.type === 'k') {
    qualifiedTargets = attackedValuable.filter(
      (t) => !isSquareAttackedByColor(chess, t.square, enemyColor),
    );
  } else if (attacker.type === 'r' || attacker.type === 'q') {
    const hasKingTarget = attackedValuable.some((t) => t.type === 'k');
    if (!hasKingTarget) {
      qualifiedTargets = attackedValuable.filter(
        (t) =>
          FORK_PIECE_VALUE[t.type] >= attackerVal ||
          !isSquareAttackedByColor(chess, t.square, enemyColor),
      );
    }
  }

  if (qualifiedTargets.length < 2) return null;

  return {
    id: nextId('fork_auto'),
    knightSquare: movedToSquare,
    targets: qualifiedTargets.map((t) => t.square),
    color: attackerColor,
  };
}

/**
 * Detects a non-checkmate Check state (`chess.inCheck() && !chess.isCheckmate()`),
 * and ray-casts along all 4 diagonals from the checked King to find if an enemy
 * Bishop is actively delivering check (direct OR discovered!).
 */
export function detectCheckAlert(
  fen: string,
  preferredAttackerSquare?: Square,
): CheckAlert | null {
  const chess = new Chess(fen);
  if (!chess.inCheck() || chess.isCheckmate()) {
    return null;
  }

  const checkedColor: Color = chess.turn();
  const attackerColor: Color = checkedColor === 'w' ? 'b' : 'w';

  let kingSquare: Square | null = null;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.type === 'k' && cell.color === checkedColor) {
        kingSquare = cell.square;
        break;
      }
    }
    if (kingSquare) break;
  }
  if (!kingSquare) return null;

  const kingFile = FILE_CHARS.indexOf(kingSquare[0]);
  const kingRank = Number(kingSquare[1]);

  const checkingBishops: Square[] = [];
  for (const [df, dr] of DIAGONAL_DIRS) {
    let f = kingFile + df;
    let r = kingRank + dr;
    while (f >= 0 && f <= 7 && r >= 1 && r <= 8) {
      const sq = `${FILE_CHARS[f]}${r}` as Square;
      const occupant = chess.get(sq);
      if (occupant) {
        if (occupant.color === attackerColor && occupant.type === 'b') {
          checkingBishops.push(sq);
        }
        break; // Blocked by first occupied square along this diagonal
      }
      f += df;
      r += dr;
    }
  }

  const bishopLaserFrom =
    preferredAttackerSquare && checkingBishops.includes(preferredAttackerSquare)
      ? preferredAttackerSquare
      : checkingBishops[0];

  return {
    id: nextId('check'),
    kingSquare,
    checkedColor,
    ...(bishopLaserFrom ? { bishopLaserFrom } : {}),
  };
}

export function createInitialGameState(options: CreateGameOptions = {}): GameState {
  const chess = options.fen ? new Chess(options.fen) : new Chess();
  const startingScores = options.startingScores ?? { w: 0, b: 0 };

  return {
    fen: chess.fen(),
    turn: chess.turn(),
    turnNumber: chess.moveNumber(),
    scores: { w: startingScores.w, b: startingScores.b },
    shieldPurchasedBy: { w: false, b: false },
    pieceModifiers: options.initialModifiers ? cloneModifiers(options.initialModifiers) : {},
    landmines: {},
    decoyGoldMines: {},
    frozenByTrap: {},
    radarReveals: {
      w: { squares: [], mines: [], decoys: [] },
      b: { squares: [], mines: [], decoys: [] },
    },
    capturedBy: { w: [], b: [] },
    lastMove: null,
    doubleStep: null,
    checkmateDanger: null,
    forkAlert: null,
    checkAlert: null,
    heroicMoveAlert: null,
    logs: [
      {
        id: nextId('log'),
        turnNumber: 1,
        actor: chess.turn(),
        kind: 'move',
        message: 'Yeni Tactical Upgrade Chess oyunu başladı. İyi şanslar!',
        timestamp: Date.now(),
      },
    ],
    toasts: [],
    effects: [],
    inCheck: chess.inCheck(),
    gameOver: detectGameOver(chess),
    stats: {
      totalMoves: 0,
      pointsEarned: { w: 0, b: 0 },
      pointsSpent: { w: 0, b: 0 },
      upgradesBought: { w: 0, b: 0 },
      shieldsBroken: 0,
      armorPierces: 0,
      goldMinePayouts: 0,
    },
    players: options.players ?? { w: 'human', b: 'human' },
  };
}

export function canApplyUpgrade(
  state: GameState,
  square: Square,
  upgradeType: UpgradeType,
): { ok: boolean; reason?: string } {
  if (state.gameOver) {
    return { ok: false, reason: 'Oyun sona erdi.' };
  }
  if (state.doubleStep) {
    return {
      ok: false,
      reason: 'Çift Adım devam ederken market kullanılamaz.',
    };
  }

  if (upgradeType === 'shield' && state.shieldPurchasedBy[state.turn]) {
    return { ok: false, reason: 'Kalkan her oyuncu için maçta yalnızca 1 kez satın alınabilir.' };
  }

  const def = UPGRADE_CATALOG[upgradeType];
  if (state.scores[state.turn] < def.cost) {
    return { ok: false, reason: `Yetersiz Coin (${def.cost} COIN gerekli).` };
  }

  const chess = new Chess(state.fen);
  const piece = chess.get(square);

  // 1) LANDMINE (`landmine`, 2 Coin): Empty square in active player's own half
  if (upgradeType === 'landmine') {
    if (piece) {
      return { ok: false, reason: 'Mayın sadece boş bir kareye kurulabilir.' };
    }
    if (!isOwnHalfSquare(state.turn, square)) {
      return { ok: false, reason: 'Mayın sadece kendi yarı sahana kurulabilir.' };
    }
    if (state.landmines[square]) {
      return { ok: false, reason: 'Bu karede zaten bir mayın var.' };
    }
    return { ok: true };
  }

  // 1B) DECOY GOLD MINE (`decoyGoldMine`, 1 Coin): Friendly pawn with NO existing mine (`gold_mine` or `decoyGoldMine`)
  if (upgradeType === 'decoyGoldMine') {
    if (!piece) {
      return { ok: false, reason: 'Sahte Maden sadece kendi piyonunun üzerine kurulabilir.' };
    }
    if (piece.color !== state.turn) {
      return { ok: false, reason: 'Sadece kendi piyonunu Sahte Madene dönüştürebilirsin.' };
    }
    if (piece.type !== 'p') {
      return { ok: false, reason: 'Sahte Maden sadece Piyon için kullanılabilir.' };
    }
    if (hasAnyGoldMineOnSquare(state, square) || Boolean(state.landmines[square])) {
      return { ok: false, reason: 'Bu karede zaten bir maden var!' };
    }
    if (hasModifier(state.pieceModifiers, square, 'shield')) {
      return { ok: false, reason: 'Kalkanlı piyona maden kurulamaz!' };
    }
    return { ok: true };
  }

  // 2) FREEZE TRAP (`freeze`): Enemy piece (excluding King and Queen), not already frozen
  if (upgradeType === 'freeze') {
    if (!piece || piece.color === state.turn) {
      return { ok: false, reason: 'Dondurmak için bir rakip taşı seçmelisin.' };
    }
    if (piece.type === 'k' || piece.type === 'q') {
      return { ok: false, reason: 'Şah ve Vezir dondurulamaz.' };
    }
    if (state.frozenByTrap[square]) {
      return { ok: false, reason: 'Bu taş zaten donmuş durumda.' };
    }
    return { ok: true };
  }

  // 3) SPY / RADAR (`radar`): Any enemy piece on the board (includes enemy real & decoy Gold Mine pawns)
  if (upgradeType === 'radar') {
    if (!piece || piece.color === state.turn) {
      return { ok: false, reason: 'Taramak için bir rakip taşı seçmelisin.' };
    }
    return { ok: true };
  }

  // Standard friendly-piece upgrades (shield, double_step, armor_piercing, gold_mine)
  if (!piece) {
    return { ok: false, reason: 'Bu karede taş yok.' };
  }
  if (piece.color !== state.turn) {
    return { ok: false, reason: 'Sadece kendi taşlarını güçlendirebilirsin.' };
  }
  if (!def.eligiblePieces.includes(piece.type)) {
    return {
      ok: false,
      reason: `${def.name} sadece ${def.eligibleLabel} için kullanılabilir.`,
    };
  }
  if (hasModifier(state.pieceModifiers, square, upgradeType)) {
    return { ok: false, reason: `Bu taşta zaten ${def.name} var.` };
  }
  // Gold Mine & Decoy Gold Mine restrictions: immobile structure, cannot overlap or receive Shield/Double Step/Armor Piercing
  const isAnyGoldMine = hasAnyGoldMineOnSquare(state, square);
  if (upgradeType === 'shield' && isAnyGoldMine) {
    return { ok: false, reason: 'Altın madenine kalkan eklenemez!' };
  }
  if (upgradeType === 'gold_mine' && hasModifier(state.pieceModifiers, square, 'shield')) {
    return { ok: false, reason: 'Kalkanlı piyona altın madeni kurulamaz!' };
  }
  if (upgradeType === 'gold_mine' && (isAnyGoldMine || Boolean(state.landmines[square]))) {
    return { ok: false, reason: 'Bu karede zaten bir maden var!' };
  }
  if (upgradeType === 'double_step' && isAnyGoldMine) {
    return { ok: false, reason: 'Altın madeni hareket edemez!' };
  }
  if (upgradeType === 'armor_piercing' && isAnyGoldMine) {
    return { ok: false, reason: 'Altın madeni saldıramaz!' };
  }

  return { ok: true };
}

export function getEligibleSquaresForUpgrade(
  state: GameState,
  upgradeType: UpgradeType,
): Square[] {
  if (state.gameOver || state.doubleStep) return [];
  if (upgradeType === 'shield' && state.shieldPurchasedBy[state.turn]) return [];
  const def = UPGRADE_CATALOG[upgradeType];
  if (state.scores[state.turn] < def.cost) return [];

  const eligible: Square[] = [];

  if (upgradeType === 'landmine') {
    const startRank = state.turn === 'w' ? 1 : 5;
    const endRank = state.turn === 'w' ? 4 : 8;
    for (let r = startRank; r <= endRank; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = `${FILE_CHARS[f]}${r}` as Square;
        if (canApplyUpgrade(state, sq, 'landmine').ok) {
          eligible.push(sq);
        }
      }
    }
    return eligible;
  }

  const chess = new Chess(state.fen);
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      if (canApplyUpgrade(state, cell.square, upgradeType).ok) {
        eligible.push(cell.square);
      }
    }
  }
  return eligible;
}

export function purchaseUpgrade(
  state: GameState,
  square: Square,
  upgradeType: UpgradeType,
): GameState {
  const check = canApplyUpgrade(state, square, upgradeType);
  if (!check.ok) {
    return {
      ...state,
      toasts: [
        {
          id: nextId('toast'),
          title: 'Satın Alma Başarısız',
          subtitle: check.reason,
          variant: 'warning',
        },
      ],
    };
  }

  const def = UPGRADE_CATALOG[upgradeType];
  const chess = new Chess(state.fen);
  const actor = state.turn;
  const enemy: Color = actor === 'w' ? 'b' : 'w';

  // 1) LANDMINE (`landmine`, 2 Coin): Secret mine on empty own-half square
  if (upgradeType === 'landmine') {
    const nextLandmines = cloneLandmines(state.landmines);
    nextLandmines[square] = {
      id: nextId('landmine'),
      owner: actor,
      square,
      placedOnTurn: state.turnNumber,
    };

    const logEntry: GameEventLog = {
      id: nextId('log'),
      turnNumber: state.turnNumber,
      actor,
      kind: 'landmine',
      message: `${COLOR_NAMES_TR[actor]} gizli bir mayın kurdu.`,
      timestamp: Date.now(),
    };

    const toast: ToastNotification = {
      id: nextId('toast'),
      title: 'GİZLİ MAYIN KURULDU!',
      subtitle: `${square.toUpperCase()} karesine kara mayını yerleştirildi (-${def.cost} Coin).`,
      variant: 'warning',
      secretForColor: actor,
    };

    const effect: BoardEffect = {
      id: nextId('fx'),
      kind: 'upgrade_applied',
      square,
      upgradeType: 'landmine',
      label: def.name,
      createdAt: Date.now(),
    };

    return {
      ...state,
      scores: { ...state.scores, [actor]: state.scores[actor] - def.cost },
      landmines: nextLandmines,
      heroicMoveAlert: null,
      logs: [logEntry, ...state.logs].slice(0, 120),
      toasts: [toast],
      effects: [effect],
      stats: {
        ...state.stats,
        pointsSpent: { ...state.stats.pointsSpent, [actor]: state.stats.pointsSpent[actor] + def.cost },
        upgradesBought: { ...state.stats.upgradesBought, [actor]: state.stats.upgradesBought[actor] + 1 },
      },
    };
  }

  // 1B) DECOY GOLD MINE (`decoyGoldMine`, 1 Coin): Transforms a friendly pawn identically to real gold_mine!
  if (upgradeType === 'decoyGoldMine') {
    const nextDecoys = cloneDecoyGoldMines(state.decoyGoldMines);
    nextDecoys[square] = {
      id: nextId('decoy'),
      owner: actor,
      square,
      placedOnTurn: state.turnNumber,
      fakeStoredCoins: 0,
    };

    // Identical log format to real gold_mine so opponent gets zero clue from the Combat Log!
    const logEntry: GameEventLog = {
      id: nextId('log'),
      turnNumber: state.turnNumber,
      actor,
      kind: 'gold_mine',
      message: `${COLOR_NAMES_TR[actor]} ${square.toUpperCase()} piyonunu Altın Madenine dönüştürdü (-${def.cost} Coin).`,
      pointsDelta: -def.cost,
      timestamp: Date.now(),
    };

    const toast: ToastNotification = {
      id: nextId('toast'),
      title: 'SAHTE MADEN KURULDU!',
      subtitle: `${square.toUpperCase()} piyonu blöf madenine dönüştürüldü (-${def.cost} Coin).`,
      variant: 'gold',
      secretForColor: actor,
    };

    const effect: BoardEffect = {
      id: nextId('fx'),
      kind: 'upgrade_applied',
      square,
      upgradeType: 'decoyGoldMine',
      label: 'Altın Madeni',
      createdAt: Date.now(),
    };

    return {
      ...state,
      scores: { ...state.scores, [actor]: state.scores[actor] - def.cost },
      decoyGoldMines: nextDecoys,
      heroicMoveAlert: null,
      logs: [logEntry, ...state.logs].slice(0, 120),
      toasts: [toast],
      effects: [effect],
      stats: {
        ...state.stats,
        pointsSpent: { ...state.stats.pointsSpent, [actor]: state.stats.pointsSpent[actor] + def.cost },
        upgradesBought: { ...state.stats.upgradesBought, [actor]: state.stats.upgradesBought[actor] + 1 },
      },
    };
  }

  // 2) FREEZE TRAP (`freeze`, 3 Coin): Freeze enemy piece (not K/Q) for 1 turn
  if (upgradeType === 'freeze') {
    const targetPiece = chess.get(square)!;
    const pieceName = PIECE_NAMES_TR[targetPiece.type];
    const nextFrozen = cloneFrozenByTrap(state.frozenByTrap);
    nextFrozen[square] = {
      id: nextId('freeze'),
      owner: enemy,
      turnsRemaining: 1,
      source: 'freeze',
    };

    const logEntry: GameEventLog = {
      id: nextId('log'),
      turnNumber: state.turnNumber,
      actor,
      kind: 'freeze',
      message: `${COLOR_NAMES_TR[actor]} ${square.toUpperCase()} ${pieceName} taşını 1 tur dondurdu (-${def.cost} Coin).`,
      pointsDelta: -def.cost,
      timestamp: Date.now(),
    };

    const toast: ToastNotification = {
      id: nextId('toast'),
      title: 'DONDURMA AKTİF!',
      subtitle: `${square.toUpperCase()} ${pieceName} 1 tur buz kalıbına hapsoldu (-${def.cost} Coin).`,
      variant: 'shield',
    };

    const effects: BoardEffect[] = [
      {
        id: nextId('fx'),
        kind: 'freeze_trap',
        square,
        upgradeType: 'freeze',
        label: 'FROZEN!',
        createdAt: Date.now(),
      },
      {
        id: nextId('fx'),
        kind: 'upgrade_applied',
        square,
        upgradeType: 'freeze',
        createdAt: Date.now(),
      },
    ];

    return {
      ...state,
      scores: { ...state.scores, [actor]: state.scores[actor] - def.cost },
      frozenByTrap: nextFrozen,
      heroicMoveAlert: null,
      logs: [logEntry, ...state.logs].slice(0, 120),
      toasts: [toast],
      effects,
      stats: {
        ...state.stats,
        pointsSpent: { ...state.stats.pointsSpent, [actor]: state.stats.pointsSpent[actor] + def.cost },
        upgradesBought: { ...state.stats.upgradesBought, [actor]: state.stats.upgradesBought[actor] + 1 },
      },
    };
  }

  // 3) SPY / RADAR (`radar`, 1 Coin): Reveal secret buffs, decoyGoldMine, & adjacent enemy landmines
  if (upgradeType === 'radar') {
    const targetPiece = chess.get(square);
    const targetDecoy = state.decoyGoldMines[square];
    const targetLabel = targetPiece
      ? PIECE_NAMES_TR[targetPiece.type]
      : targetDecoy
        ? 'Maden'
        : 'Kare';
    const nextReveals = cloneRadarReveals(state.radarReveals);

    if (targetPiece && !nextReveals[actor].squares.includes(square)) {
      nextReveals[actor].squares.push(square);
    }

    const secretMods = (state.pieceModifiers[square] ?? []).filter(
      (u) => u.type === 'shield' || u.type === 'double_step' || u.type === 'armor_piercing',
    );

    const isExposedDecoy = Boolean(targetDecoy && targetDecoy.owner === enemy);
    if (isExposedDecoy && !nextReveals[actor].decoys.includes(square)) {
      nextReveals[actor].decoys.push(square);
    }

    const scanArea: Square[] = [square, ...getAdjacentSquares(square)];
    const foundMines: Square[] = [];
    for (const sq of scanArea) {
      const mine = state.landmines[sq];
      if (mine && mine.owner === enemy) {
        foundMines.push(sq);
        if (!nextReveals[actor].mines.includes(sq)) {
          nextReveals[actor].mines.push(sq);
        }
      }
    }

    const findings: string[] = [];
    if (isExposedDecoy) {
      findings.push('SAHTE MADEN!');
    }
    if (secretMods.length > 0) {
      findings.push(secretMods.map((m) => UPGRADE_CATALOG[m.type].name).join(', '));
    }
    if (foundMines.length > 0) {
      findings.push(`${foundMines.length} Mayın (${foundMines.map((s) => s.toUpperCase()).join(', ')})`);
    }

    const logEntry: GameEventLog = {
      id: nextId('log'),
      turnNumber: state.turnNumber,
      actor,
      kind: 'radar',
      message: `${COLOR_NAMES_TR[actor]} ${square.toUpperCase()} (${targetLabel}) için Radar taraması yaptı (-${def.cost} Coin).`,
      pointsDelta: -def.cost,
      timestamp: Date.now(),
    };

    const toast: ToastNotification = {
      id: nextId('toast'),
      title: findings.length > 0 ? 'RADAR TESPİTİ!' : 'RADAR: TEMİZ',
      subtitle:
        findings.length > 0
          ? `${square.toUpperCase()} taramasında bulundu: ${findings.join(' + ')}`
          : `${square.toUpperCase()} karesinde gizli özellik, sahte maden veya komşu mayın yok.`,
      variant: findings.length > 0 ? 'gold' : 'info',
      secretForColor: actor,
    };

    const effects: BoardEffect[] = [
      {
        id: nextId('fx'),
        kind: 'radar_scan',
        square,
        upgradeType: 'radar',
        label: 'RADAR!',
        createdAt: Date.now(),
      },
      {
        id: nextId('fx'),
        kind: 'upgrade_applied',
        square,
        upgradeType: 'radar',
        createdAt: Date.now(),
      },
    ];

    return {
      ...state,
      scores: { ...state.scores, [actor]: state.scores[actor] - def.cost },
      radarReveals: nextReveals,
      heroicMoveAlert: null,
      logs: [logEntry, ...state.logs].slice(0, 120),
      toasts: [toast],
      effects,
      stats: {
        ...state.stats,
        pointsSpent: { ...state.stats.pointsSpent, [actor]: state.stats.pointsSpent[actor] + def.cost },
        upgradesBought: { ...state.stats.upgradesBought, [actor]: state.stats.upgradesBought[actor] + 1 },
      },
    };
  }

  const piece = chess.get(square)!;

  const newUpgrade: PieceUpgrade = {
    id: nextId('upg'),
    type: upgradeType,
    purchasedOnTurn: state.turnNumber,
    ...(upgradeType === 'shield' || upgradeType === 'double_step' ? { charges: 1 } : {}),
    ...(upgradeType === 'gold_mine'
      ? { storedCoins: 0, maxCoins: GOLD_MINE_MAX_COINS }
      : {}),
  };

  const nextModifiers = cloneModifiers(state.pieceModifiers);
  nextModifiers[square] = [...(nextModifiers[square] ?? []), newUpgrade];

  const pieceName = PIECE_NAMES_TR[piece.type];
  const isSecretUpgrade =
    upgradeType === 'shield' ||
    upgradeType === 'armor_piercing' ||
    upgradeType === 'double_step';

  const logEntry: GameEventLog = {
    id: nextId('log'),
    turnNumber: state.turnNumber,
    actor,
    kind: 'upgrade',
    message: isSecretUpgrade
      ? `${COLOR_NAMES_TR[actor]} gizli bir güçlendirme satın aldı.`
      : upgradeType === 'gold_mine'
        ? `${COLOR_NAMES_TR[actor]} ${square.toUpperCase()} piyonunu Altın Madenine dönüştürdü (-${def.cost} Coin).`
        : `${COLOR_NAMES_TR[actor]} ${pieceName} (${square.toUpperCase()}) için ${def.name} satın aldı (-${def.cost} Coin).`,
    ...(isSecretUpgrade ? {} : { pointsDelta: -def.cost }),
    timestamp: Date.now(),
  };

  const toast: ToastNotification = {
    id: nextId('toast'),
    title: isSecretUpgrade ? `GİZLİ ${def.name.toUpperCase()} AKTİF!` : `${def.name.toUpperCase()} AKTİF!`,
    subtitle: isSecretUpgrade
      ? `${square.toUpperCase()} ${pieceName} gizlice güçlendirildi (-${def.cost} Coin).`
      : `${square.toUpperCase()} ${pieceName} güçlendirildi (-${def.cost} Coin).`,
    variant:
      upgradeType === 'shield'
        ? 'shield'
        : upgradeType === 'armor_piercing'
          ? 'pierce'
          : upgradeType === 'gold_mine'
            ? 'gold'
            : 'success',
    ...(isSecretUpgrade ? { secretForColor: actor } : {}),
  };

  const effect: BoardEffect = {
    id: nextId('fx'),
    kind: 'upgrade_applied',
    square,
    upgradeType,
    label: def.name,
    createdAt: Date.now(),
  };

  return {
    ...state,
    scores: {
      ...state.scores,
      [actor]: state.scores[actor] - def.cost,
    },
    shieldPurchasedBy:
      upgradeType === 'shield'
        ? { ...state.shieldPurchasedBy, [actor]: true }
        : state.shieldPurchasedBy,
    pieceModifiers: nextModifiers,
    heroicMoveAlert: null,
    logs: [logEntry, ...state.logs].slice(0, 120),
    toasts: [toast],
    effects: [effect],
    stats: {
      ...state.stats,
      pointsSpent: {
        ...state.stats.pointsSpent,
        [actor]: state.stats.pointsSpent[actor] + def.cost,
      },
      upgradesBought: {
        ...state.stats.upgradesBought,
        [actor]: state.stats.upgradesBought[actor] + 1,
      },
    },
  };
}

export function getLegalMovesForSquare(state: GameState, square: Square): Move[] {
  if (state.gameOver) return [];
  // Gold Mine & Decoy Gold Mine pawns are immobile structures: cannot move or capture
  if (hasModifier(state.pieceModifiers, square, 'gold_mine') || state.decoyGoldMines[square]) {
    return [];
  }
  // Frozen / mine-stunned pieces cannot move for 1 turn (unless no other legal move exists)
  if (isFrozenMoveBlocked(state, square)) {
    return [];
  }
  if (state.doubleStep && state.doubleStep.activeSquare !== square) {
    return [];
  }
  const chess = new Chess(state.fen);
  return chess.moves({ square, verbose: true });
}

export function needsPromotion(state: GameState, from: Square, to: Square): boolean {
  const moves = getLegalMovesForSquare(state, from);
  return moves.some((m) => m.to === to && Boolean(m.promotion));
}

/**
 * Relocates modifiers for a piece moving from `from` to `to`, handling promotion
 * cleanup (removing pawn-only gold_mine) and castling rook relocation.
 */
function relocateModifiersAfterMove(
  modifiers: PieceModifiersMap,
  move: Move,
  capturedSquare: Square | null,
): PieceModifiersMap {
  const next = cloneModifiers(modifiers);

  // Remove any modifiers on the captured piece
  if (capturedSquare && next[capturedSquare]) {
    delete next[capturedSquare];
  }

  // Move attacker's modifiers from `from` to `to`
  const movingMods = next[move.from];
  delete next[move.from];
  if (movingMods && movingMods.length > 0) {
    const filtered = move.promotion
      ? movingMods.filter((u) => {
          // Promoted pawn loses gold_mine (pawn-only); keeps shield, etc.
          if (u.type === 'gold_mine') return false;
          // If promoted to non-rook/king/pawn, drop double_step unless rook
          if (u.type === 'double_step' && move.promotion !== 'r') return false;
          return true;
        })
      : movingMods;

    if (filtered.length > 0) {
      next[move.to] = filtered;
    }
  }

  // Handle castling: relocate rook's modifiers alongside the king
  if (move.flags.includes('k') || move.flags.includes('q')) {
    const rookMoves: Record<string, [Square, Square]> = {
      g1: ['h1', 'f1'],
      c1: ['a1', 'd1'],
      g8: ['h8', 'f8'],
      c8: ['a8', 'd8'],
    };
    const pair = rookMoves[move.to];
    if (pair) {
      const [rookFrom, rookTo] = pair;
      if (next[rookFrom] && next[rookFrom].length > 0) {
        next[rookTo] = next[rookFrom];
        delete next[rookFrom];
      }
    }
  }

  return next;
}

/**
 * Main move executor with Upgrade Interceptor (Shield vs Armor Piercing),
 * modifier relocation, economy payouts, Double Step chaining, and Gold Mine ticking.
 */
export function applyMove(
  state: GameState,
  from: Square,
  to: Square,
  promotion: PieceSymbol = 'q',
): GameState {
  if (state.gameOver) return state;

  // Gold Mine & Decoy Gold Mine pawns cannot move or capture
  if (hasModifier(state.pieceModifiers, from, 'gold_mine') || state.decoyGoldMines[from]) {
    return state;
  }

  // Frozen / mine-stunned pieces cannot move (unless no other legal move exists)
  if (isFrozenMoveBlocked(state, from)) {
    return state;
  }

  // During Double Step's 2nd move, only the active piece may move
  if (state.doubleStep && state.doubleStep.activeSquare !== from) {
    return state;
  }

  const chess = new Chess(state.fen);
  const legalMoves = chess.moves({ square: from, verbose: true });
  const candidate = legalMoves.find(
    (m) => m.to === to && (!m.promotion || m.promotion === promotion),
  );
  if (!candidate) {
    return state;
  }

  const mover: Color = state.turn;
  const opponent: Color = mover === 'w' ? 'b' : 'w';
  const isCapture = Boolean(candidate.captured);
  const isEnPassant = candidate.flags.includes('e');
  const capturedSquare: Square | null = isCapture
    ? isEnPassant
      ? (`${to[0]}${from[1]}` as Square)
      : to
    : null;

  const targetHasShield =
    capturedSquare !== null && hasModifier(state.pieceModifiers, capturedSquare, 'shield');
  const attackerHasArmorPiercing = hasModifier(state.pieceModifiers, from, 'armor_piercing');

  // =========================================================================
  // UPGRADE INTERCEPTOR: Target has Shield and attacker lacks Armor Piercing
  // =========================================================================
  if (targetHasShield && !attackerHasArmorPiercing && capturedSquare) {
    const nextModifiers = cloneModifiers(state.pieceModifiers);
    // Remove shield from target
    nextModifiers[capturedSquare] = (nextModifiers[capturedSquare] ?? []).filter(
      (u) => u.type !== 'shield',
    );
    if (nextModifiers[capturedSquare].length === 0) {
      delete nextModifiers[capturedSquare];
    }

    // If this bounce occurred during Double Step's 2nd step, consume double_step
    if (state.doubleStep) {
      nextModifiers[from] = (nextModifiers[from] ?? []).filter((u) => u.type !== 'double_step');
      if (nextModifiers[from].length === 0) {
        delete nextModifiers[from];
      }
    }

    const attackerName = PIECE_NAMES_TR[candidate.piece];
    const targetName = candidate.captured ? PIECE_NAMES_TR[candidate.captured] : 'Taş';

    const moverWasInCheck = chess.inCheck();
    const newLogs: GameEventLog[] = [];
    const newToasts: ToastNotification[] = [];
    const newEffects: BoardEffect[] = [
      {
        id: nextId('fx'),
        kind: 'shield_break',
        square: capturedSquare,
        secondarySquare: from,
        label: 'BLOCK! SHIELD BREAK!',
        createdAt: Date.now(),
      },
    ];

    // =======================================================================
    // CASE 1: Mover was IN CHECK when attacking a shielded piece (without Sword)
    // Bouncing off the Shield leaves mover's King exposed to check!
    //  - If mover has enough Coin (>= 5) AND an eligible N/B/Q to buy Armor
    //    Piercing (Kılıç) and capture the checking piece -> grant one last
    //    chance to buy the Sword (keep Shield intact so it cannot be broken
    //    for free without buying the Sword!).
    //  - Otherwise (insufficient Coin or no eligible Sword piece) -> NEVER
    //    grant a free second move! Immediately declare CHECKMATE for opponent!
    // =======================================================================
    if (moverWasInCheck) {
      const canSaveWithSword = canSaveWithArmorPiercing(
        state,
        chess,
        mover,
        capturedSquare,
      );

      if (canSaveWithSword) {
        const swordCost = UPGRADE_CATALOG.armor_piercing.cost;
        const dangerState: CheckmateDangerState = {
          defenderColor: mover,
          targetSquare: capturedSquare,
        };
        newLogs.unshift({
          id: nextId('log'),
          turnNumber: state.turnNumber,
          actor: mover,
          kind: 'shield_break',
          message: `Kalkan saldırıyı püskürttü! ${COLOR_NAMES_TR[mover]} Zırh Delici (${swordCost} Coin) ile ${capturedSquare.toUpperCase()} taşını kırıp matı önleyebilir!`,
          timestamp: Date.now(),
        });
        newToasts.unshift({
          id: nextId('toast'),
          title: 'KALKANLI ŞAH! KILIÇ AL!',
          subtitle: `Marketten Zırh Delici (${swordCost} Coin) alıp şah çeken taşı kırabilirsin!`,
          variant: 'warning',
        });

        return {
          ...state,
          fen: state.fen,
          turn: mover,
          turnNumber: state.turnNumber,
          scores: state.scores,
          // Keep Shield intact on capturedSquare so mover must actually use Armor Piercing
          pieceModifiers: state.pieceModifiers,
          lastMove: { from, to, intercepted: true },
          doubleStep: null,
          checkmateDanger: dangerState,
          forkAlert: null,
          checkAlert: null,
          heroicMoveAlert: null,
          logs: [...newLogs, ...state.logs].slice(0, 120),
          toasts: newToasts,
          effects: newEffects,
          inCheck: true,
          gameOver: null,
          stats: {
            ...state.stats,
            totalMoves: state.stats.totalMoves + 1,
          },
        };
      }

      // No Armor Piercing rescue possible -> Immediate CHECKMATE for opponent!
      const checkmatedKingSquare = findKingSquare(chess, mover);
      const shieldCheckmate: GameOverState = {
        reason: 'checkmate',
        winner: opponent,
        headline: `${COLOR_NAMES_TR[opponent]} Kazandı!`,
        detail: `Kalkan saldırıyı püskürttü ve ${COLOR_NAMES_TR[mover]} Şah kurtarılamadı — Şah Mat!`,
        checkmatedKingSquare,
      };

      newLogs.unshift({
        id: nextId('log'),
        turnNumber: state.turnNumber,
        actor: opponent,
        kind: 'game_over',
        message: `ŞAH MAT! ${capturedSquare.toUpperCase()} kalkanı ${attackerName} saldırısını engelledi ve kurtuluş kalmadı — ${COLOR_NAMES_TR[opponent]} kazandı!`,
        timestamp: Date.now(),
      });
      newToasts.unshift({
        id: nextId('toast'),
        title: 'CHECKMATE!',
        subtitle: `${COLOR_NAMES_TR[opponent]} kalkan korumasıyla Şah Mat yaptı!`,
        variant: 'danger',
      });

      return {
        ...state,
        fen: state.fen,
        turn: mover,
        turnNumber: state.turnNumber,
        scores: state.scores,
        pieceModifiers: nextModifiers,
        lastMove: { from, to, intercepted: true },
        doubleStep: null,
        checkmateDanger: null,
        forkAlert: null,
        checkAlert: null,
        heroicMoveAlert: null,
        logs: [...newLogs, ...state.logs].slice(0, 120),
        toasts: newToasts,
        effects: newEffects,
        inCheck: true,
        gameOver: shieldCheckmate,
        stats: {
          ...state.stats,
          totalMoves: state.stats.totalMoves + 1,
          shieldsBroken: state.stats.shieldsBroken + 1,
        },
      };
    }

    // =======================================================================
    // CASE 2: Mover was NOT in check -> Flip turn safely via FEN & re-check
    // isCheck() / isCheckmate() on the new Chess instance!
    // =======================================================================
    // Note: Do NOT tick Gold Mines on a cancelled/intercepted Shield Break move;
    // Gold Mines only advance after a valid move actually completes.
    let nextFen = state.fen;
    let nextTurn: Color = opponent;
    let nextTurnNumber = state.turnNumber;
    let nextInCheck = false;
    let nextGameOver: GameOverState | null = null;
    let nextCheckAlert: CheckAlert | null = null;

    const candidateFen = flipTurnInFen(state.fen, true);
    try {
      const flippedChess = new Chess(candidateFen);
      nextFen = flippedChess.fen();
      nextTurn = flippedChess.turn();
      nextTurnNumber = flippedChess.moveNumber();
      nextInCheck = flippedChess.inCheck();
      nextGameOver = detectGameOver(flippedChess);
      if (!nextGameOver && nextInCheck) {
        nextCheckAlert = detectCheckAlert(nextFen, from);
      }
    } catch {
      // If flipped FEN is invalid because mover's King would remain exposed,
      // treat as immediate checkmate for opponent rather than granting a 2nd move.
      nextGameOver = {
        reason: 'checkmate',
        winner: opponent,
        headline: `${COLOR_NAMES_TR[opponent]} Kazandı!`,
        detail: `Kalkan saldırıyı püskürttü ve ${COLOR_NAMES_TR[mover]} Şah kurtarılamadı — Şah Mat!`,
        checkmatedKingSquare: findKingSquare(chess, mover),
      };
      nextTurn = mover;
      nextInCheck = true;
    }

    if (nextGameOver) {
      newLogs.unshift({
        id: nextId('log'),
        turnNumber: state.turnNumber,
        actor: nextGameOver.winner ?? opponent,
        kind: 'game_over',
        message: `${nextGameOver.headline} ${nextGameOver.detail}`,
        timestamp: Date.now(),
      });
      newToasts.unshift({
        id: nextId('toast'),
        title: nextGameOver.reason === 'checkmate' ? 'CHECKMATE!' : nextGameOver.headline,
        subtitle: nextGameOver.detail,
        variant: 'danger',
      });
    } else {
      newLogs.unshift({
        id: nextId('log'),
        turnNumber: state.turnNumber,
        actor: mover,
        kind: 'shield_break',
        message: `Kalkan kırıldı! Sıra geçti. ${COLOR_NAMES_TR[mover]} ${attackerName} (${from.toUpperCase()}→${to.toUpperCase()}) saldırısı ${targetName} kalkanından sekti — sıra ${COLOR_NAMES_TR[opponent]} oyuncuda.`,
        timestamp: Date.now(),
      });

      newToasts.unshift({
        id: nextId('toast'),
        title: 'SHIELD BREAK! (BLOCK)',
        subtitle: `${capturedSquare.toUpperCase()} ${targetName} korundu. Sıra ${COLOR_NAMES_TR[opponent]} oyuncuya geçti!`,
        variant: 'shield',
      });
    }

    // Thaw mover's frozen pieces since mover spent their turn breaking the shield
    const thawedOnShield = thawFrozenPiecesForColor(state.frozenByTrap, mover);
    newEffects.push(...thawedOnShield.effects);

    return {
      ...state,
      fen: nextFen,
      turn: nextTurn,
      turnNumber: nextTurnNumber,
      scores: state.scores,
      pieceModifiers: nextModifiers,
      frozenByTrap: thawedOnShield.frozen,
      lastMove: { from, to, intercepted: true },
      doubleStep: null,
      checkmateDanger: null,
      forkAlert: null,
      checkAlert: nextCheckAlert,
      heroicMoveAlert: null,
      logs: [...newLogs, ...state.logs].slice(0, 120),
      toasts: newToasts,
      effects: newEffects,
      inCheck: nextInCheck,
      gameOver: nextGameOver,
      stats: {
        ...state.stats,
        totalMoves: state.stats.totalMoves + 1,
        shieldsBroken: state.stats.shieldsBroken + 1,
      },
    };
  }

  // Capture Gold Mine / Decoy Gold Mine info & checkmate-danger status BEFORE executing the move
  const raidedGoldMine =
    isCapture && capturedSquare
      ? (state.pieceModifiers[capturedSquare] ?? []).find((u) => u.type === 'gold_mine')
      : undefined;
  const raidedDecoyGoldMine =
    isCapture && capturedSquare && state.decoyGoldMines[capturedSquare]?.owner !== mover
      ? state.decoyGoldMines[capturedSquare]
      : undefined;

  const moverWasInCheckBeforeMove = chess.inCheck();
  const nonShieldEscapes =
    moverWasInCheckBeforeMove && capturedSquare
      ? chess.moves({ verbose: true }).filter((m) => m.to !== capturedSquare)
      : [];
  const wasInCheckmateDanger =
    (state.checkmateDanger?.defenderColor === mover &&
      state.checkmateDanger?.targetSquare === capturedSquare) ||
    (moverWasInCheckBeforeMove && targetHasShield && nonShieldEscapes.length === 0);

  // =========================================================================
  // STANDARD OR ARMOR-PIERCING MOVE EXECUTION
  // =========================================================================
  const executed = chess.move({ from, to, promotion });
  const armorPierced = targetHasShield && attackerHasArmorPiercing;
  const heroicMoveAlert: HeroicMoveAlert | null =
    armorPierced && wasInCheckmateDanger
      ? { id: nextId('heroic'), color: mover, square: to }
      : null;

  let nextModifiers = relocateModifiersAfterMove(
    state.pieceModifiers,
    executed,
    capturedSquare,
  );
  const nextLandmines = cloneLandmines(state.landmines);
  const nextDecoyGoldMines = cloneDecoyGoldMines(state.decoyGoldMines);
  let nextFrozenByTrap = cloneFrozenByTrap(state.frozenByTrap);
  const nextRadarReveals = relocateRadarRevealsAfterMove(
    state.radarReveals,
    executed,
    capturedSquare,
  );

  // Clear frozen state on captured piece or on a frozen piece forced to move to save King
  if (capturedSquare && nextFrozenByTrap[capturedSquare]) {
    delete nextFrozenByTrap[capturedSquare];
  }
  if (nextFrozenByTrap[from]) {
    delete nextFrozenByTrap[from];
  }

  const newLogs: GameEventLog[] = [];
  const newToasts: ToastNotification[] = [];
  const newEffects: BoardEffect[] = [];

  const nextScores = { ...state.scores };
  const nextCapturedBy: Record<Color, PieceSymbol[]> = {
    w: [...state.capturedBy.w],
    b: [...state.capturedBy.b],
  };

  let capturePoints = 0;
  let promoBonus = 0;
  if (executed.promotion && executed.promotion in PROMOTION_BONUS_COINS) {
    promoBonus = PROMOTION_BONUS_COINS[executed.promotion as PromotionPiece];
    nextScores[mover] += promoBonus;
  }

  const executedEnPassant = executed.flags.includes('e');
  if (executed.captured) {
    if (raidedDecoyGoldMine && capturedSquare) {
      // Raiding a Decoy Gold Mine pawn yields +0 Coin and triggers "SAHTE!" bluff feedback!
      delete nextDecoyGoldMines[capturedSquare];
      nextRadarReveals.w.decoys = nextRadarReveals.w.decoys.filter((sq) => sq !== capturedSquare);
      nextRadarReveals.b.decoys = nextRadarReveals.b.decoys.filter((sq) => sq !== capturedSquare);
      nextCapturedBy[mover].push(executed.captured);
      capturePoints = 0;

      newEffects.push({
        id: nextId('fx'),
        kind: 'decoy_triggered',
        square: to,
        label: 'SAHTE!',
        createdAt: Date.now(),
      });
      newLogs.push({
        id: nextId('log'),
        turnNumber: state.turnNumber,
        actor: mover,
        kind: 'decoyGoldMine',
        san: executed.san,
        message: `SAHTE! ${COLOR_NAMES_TR[mover]} (${executed.san}) ${capturedSquare.toUpperCase()} sahte madenine kandı (+0 Coin)!`,
        timestamp: Date.now(),
      });
      newToasts.push({
        id: nextId('toast'),
        title: 'SAHTE! (+0 COIN)',
        subtitle: `${capturedSquare.toUpperCase()} madeni boş çıktı — blöfe yakalandın!`,
        variant: 'warning',
      });
    } else {
      // En Passant special rule (+2) + Gold Mine Raid bounty (+storedCoins)
      const baseCapturePoints = executedEnPassant ? 2 : CAPTURE_POINTS[executed.captured];
      const raidedVaultCoins = raidedGoldMine ? (raidedGoldMine.storedCoins ?? 0) : 0;
      capturePoints = baseCapturePoints + raidedVaultCoins;

      nextScores[mover] += capturePoints;
      nextCapturedBy[mover].push(executed.captured);

      const totalMovePoints = capturePoints + promoBonus;
      const promoNote =
        promoBonus > 0 && executed.promotion
          ? ` + ${PIECE_NAMES_TR[executed.promotion]} terfisi (+${promoBonus})`
          : '';

      const targetName = PIECE_NAMES_TR[executed.captured];
      if (raidedGoldMine) {
        newEffects.push({
          id: nextId('fx'),
          kind: 'gold_mine_raid',
          square: to,
          label: `RAIDED! +${totalMovePoints}`,
          coinsAmount: totalMovePoints,
          createdAt: Date.now(),
        });
        newLogs.push({
          id: nextId('log'),
          turnNumber: state.turnNumber,
          actor: mover,
          kind: 'capture',
          san: executed.san,
          pointsDelta: totalMovePoints,
          message: `RAIDED! ${COLOR_NAMES_TR[mover]} (${executed.san}) Altın Madenini yağmaladı${promoNote} (+${totalMovePoints} Coin)!`,
          timestamp: Date.now(),
        });
        newToasts.push({
          id: nextId('toast'),
          title: `RAIDED! +${totalMovePoints} COIN`,
          subtitle:
            raidedVaultCoins > 0
              ? `${COLOR_NAMES_TR[mover]} maden kasasını soydu (${baseCapturePoints} piyon + ${raidedVaultCoins} biriken Coin)!`
              : `${COLOR_NAMES_TR[mover]} Altın Madenini yağmaladı (+${totalMovePoints} Coin)!`,
          variant: 'pierce',
        });
      } else if (executedEnPassant) {
        newEffects.push({
          id: nextId('fx'),
          kind: 'en_passant',
          square: to,
          label: 'EN PASSANT!!!',
          coinsAmount: capturePoints,
          createdAt: Date.now(),
        });
        newEffects.push({
          id: nextId('fx'),
          kind: 'points_gain',
          square: to,
          label: `+${capturePoints}`,
          coinsAmount: capturePoints,
          createdAt: Date.now(),
        });
        newLogs.push({
          id: nextId('log'),
          turnNumber: state.turnNumber,
          actor: mover,
          kind: 'capture',
          san: executed.san,
          pointsDelta: capturePoints,
          message: `EN PASSANT!!! ${COLOR_NAMES_TR[mover]} (${executed.san}) geçerken alma ile +${capturePoints} Coin kazandı!`,
          timestamp: Date.now(),
        });
        newToasts.push({
          id: nextId('toast'),
          title: `EN PASSANT!!! +${capturePoints} COIN`,
          subtitle: `${COLOR_NAMES_TR[mover]} özel geçerken alma hamlesi yaptı!`,
          variant: 'gold',
        });
      } else if (armorPierced) {
        newEffects.push({
          id: nextId('fx'),
          kind: 'armor_pierce',
          square: to,
          label: `PIERCE! +${totalMovePoints}`,
          coinsAmount: totalMovePoints,
          capturedPiece: executed.captured,
          capturedColor: opponent,
          createdAt: Date.now(),
        });
        newLogs.push({
          id: nextId('log'),
          turnNumber: state.turnNumber,
          actor: mover,
          kind: 'armor_pierce',
          san: executed.san,
          pointsDelta: totalMovePoints,
          message: heroicMoveAlert
            ? `HEROIC MOVE! ${COLOR_NAMES_TR[mover]} (${executed.san}) Zırh Delici ile kalkanlı ${targetName} taşını kırarak şah matı önledi${promoNote} (+${totalMovePoints} Coin)!`
            : `Zırh Delici! ${COLOR_NAMES_TR[mover]} (${executed.san}) kalkanı parçalayıp ${targetName} aldı${promoNote} (+${totalMovePoints} Coin)!`,
          timestamp: Date.now(),
        });
        newToasts.push({
          id: nextId('toast'),
          title: heroicMoveAlert
            ? `HEROIC MOVE! +${totalMovePoints} COIN`
            : `ZIRH DELİCİ! +${totalMovePoints} COIN`,
          subtitle: heroicMoveAlert
            ? `Şah mat önlendi! Kalkanlı ${targetName} kılıçla devrildi!`
            : `Kalkan parçalandı ve ${targetName} doğrudan ele geçirildi!`,
          variant: heroicMoveAlert ? 'gold' : 'pierce',
        });
      } else {
        newEffects.push({
          id: nextId('fx'),
          kind: 'points_gain',
          square: to,
          label: `+${totalMovePoints}`,
          coinsAmount: totalMovePoints,
          createdAt: Date.now(),
        });
        newLogs.push({
          id: nextId('log'),
          turnNumber: state.turnNumber,
          actor: mover,
          kind: 'capture',
          san: executed.san,
          pointsDelta: totalMovePoints,
          message: `${COLOR_NAMES_TR[mover]} ${executed.san} ile ${targetName} ele geçirdi${promoNote} (+${totalMovePoints} Coin).`,
          timestamp: Date.now(),
        });
        newToasts.push({
          id: nextId('toast'),
          title: `+${totalMovePoints} COIN KAZANILDI!`,
          subtitle: `${COLOR_NAMES_TR[mover]} ${targetName} ele geçirdi${promoNote} (${executed.san}).`,
          variant: 'success',
        });
      }
    }
  } else if (promoBonus > 0 && executed.promotion) {
    const promoName = PIECE_NAMES_TR[executed.promotion];
    newEffects.push({
      id: nextId('fx'),
      kind: 'points_gain',
      square: to,
      label: `+${promoBonus}`,
      coinsAmount: promoBonus,
      createdAt: Date.now(),
    });
    newLogs.push({
      id: nextId('log'),
      turnNumber: state.turnNumber,
      actor: mover,
      kind: 'upgrade',
      san: executed.san,
      pointsDelta: promoBonus,
      message: `${COLOR_NAMES_TR[mover]} piyonunu ${promoName} olarak terfi ettirdi (${executed.san}, +${promoBonus} Coin)!`,
      timestamp: Date.now(),
    });
    newToasts.push({
      id: nextId('toast'),
      title: `TERFİ: ${promoName.toUpperCase()} (+${promoBonus} COIN)`,
      subtitle: `${COLOR_NAMES_TR[mover]} terfi bonusu kazandı (${executed.san}).`,
      variant: 'gold',
    });
  } else {
    newLogs.push({
      id: nextId('log'),
      turnNumber: state.turnNumber,
      actor: mover,
      kind: 'move',
      san: executed.san,
      message: `${COLOR_NAMES_TR[mover]} oynadı: ${executed.san}${state.doubleStep ? ' (Çift Adım 2/2)' : ''}`,
      timestamp: Date.now(),
    });
  }

  const totalEarnedByMover = capturePoints + promoBonus;

  // =========================================================================
  // LANDMINE DETONATION CHECK (Enemy non-King steps on an armed mine)
  // =========================================================================
  const triggeredMine =
    executed.piece !== 'k' &&
    nextLandmines[to] &&
    nextLandmines[to].owner !== mover
      ? nextLandmines[to]
      : null;

  if (triggeredMine) {
    delete nextLandmines[to];
    nextRadarReveals.w.mines = nextRadarReveals.w.mines.filter((sq) => sq !== to);
    nextRadarReveals.b.mines = nextRadarReveals.b.mines.filter((sq) => sq !== to);

    newEffects.push({
      id: nextId('fx'),
      kind: 'mine_explosion',
      square: to,
      label: 'BOOM!',
      createdAt: Date.now(),
    });
    newLogs.unshift({
      id: nextId('log'),
      turnNumber: state.turnNumber,
      actor: mover,
      kind: 'landmine',
      message: `BOOM! ${COLOR_NAMES_TR[mover]} ${PIECE_NAMES_TR[executed.piece]} (${to.toUpperCase()}) gizli mayına bastı ve 1 tur sersemledi!`,
      timestamp: Date.now(),
    });
    newToasts.unshift({
      id: nextId('toast'),
      title: 'MAYIN PATLADI!',
      subtitle: `${to.toUpperCase()} taşı 1 tur boyunca hareket edemeyecek!`,
      variant: 'danger',
    });
  }

  // Check if game ended right after this move
  const gameOver = detectGameOver(chess);
  if (gameOver) {
    // Clean up double_step if we were finishing step 2
    if (state.doubleStep && nextModifiers[to]) {
      nextModifiers[to] = nextModifiers[to].filter((u) => u.type !== 'double_step');
      if (nextModifiers[to].length === 0) delete nextModifiers[to];
    }

    newLogs.unshift({
      id: nextId('log'),
      turnNumber: state.turnNumber,
      actor: mover,
      kind: 'game_over',
      message: `${gameOver.headline} — ${gameOver.detail}`,
      timestamp: Date.now(),
    });
    newToasts.unshift({
      id: nextId('toast'),
      title: gameOver.headline,
      subtitle: gameOver.detail,
      variant: gameOver.winner ? 'success' : 'info',
    });

    return {
      ...state,
      fen: chess.fen(),
      turn: chess.turn(),
      turnNumber: chess.moveNumber(),
      scores: nextScores,
      pieceModifiers: nextModifiers,
      landmines: nextLandmines,
      decoyGoldMines: nextDecoyGoldMines,
      frozenByTrap: nextFrozenByTrap,
      radarReveals: nextRadarReveals,
      capturedBy: nextCapturedBy,
      lastMove: { from, to },
      doubleStep: null,
      checkmateDanger: null,
      forkAlert: null,
      checkAlert: null,
      heroicMoveAlert,
      logs: [...newLogs, ...state.logs].slice(0, 120),
      toasts: newToasts,
      effects: newEffects,
      inCheck: chess.inCheck(),
      gameOver,
      stats: {
        ...state.stats,
        totalMoves: state.stats.totalMoves + 1,
        armorPierces: state.stats.armorPierces + (armorPierced ? 1 : 0),
        shieldsBroken: state.stats.shieldsBroken + (armorPierced ? 1 : 0),
        pointsEarned: {
          ...state.stats.pointsEarned,
          [mover]: state.stats.pointsEarned[mover] + totalEarnedByMover,
        },
      },
    };
  }

  // =========================================================================
  // DOUBLE STEP HANDLING (Blocked if the piece just hit a landmine!)
  // =========================================================================
  let nextDoubleStep = state.doubleStep;
  let finalFen = chess.fen();
  let finalTurn: Color = chess.turn();
  let finalTurnNumber = chess.moveNumber();
  let turnFinished = true;

  if (state.doubleStep) {
    // Completed 2nd step: consume double_step buff and finish turn
    if (nextModifiers[to]) {
      nextModifiers[to] = nextModifiers[to].filter((u) => u.type !== 'double_step');
      if (nextModifiers[to].length === 0) delete nextModifiers[to];
    }
    nextDoubleStep = null;
    turnFinished = true;
  } else if (hasModifier(nextModifiers, to, 'double_step') && !triggeredMine) {
    // Piece has Double Step! Check if 2nd step is legally possible (must not already be giving check)
    if (!chess.inCheck()) {
      const candidateDoubleFen = flipTurnInFen(chess.fen(), false);
      try {
        const step2Chess = new Chess(candidateDoubleFen);
        const step2Moves = step2Chess.moves({ square: to, verbose: true });
        if (step2Moves.length > 0) {
          finalFen = candidateDoubleFen;
          finalTurn = mover;
          finalTurnNumber = state.turnNumber;
          nextDoubleStep = {
            activeSquare: to,
            color: mover,
            step1From: from,
          };
          turnFinished = false;

          newEffects.push({
            id: nextId('fx'),
            kind: 'double_step_trigger',
            square: to,
            label: 'ÇİFT ADIM 2/2',
            createdAt: Date.now(),
          });
          newLogs.unshift({
            id: nextId('log'),
            turnNumber: state.turnNumber,
            actor: mover,
            kind: 'double_step',
            message: `Çift Adım tetiklendi! ${COLOR_NAMES_TR[mover]} ${to.toUpperCase()} taşıyla 2. hamlesini yapabilir.`,
            timestamp: Date.now(),
          });
          newToasts.unshift({
            id: nextId('toast'),
            title: 'Çift Adım Aktif!',
            subtitle: `${to.toUpperCase()} karesindeki taşla 2. hamleni yap veya turu bitir.`,
            variant: 'info',
          });
        }
      } catch {
        // Fallback: if FEN cannot be flipped safely, keep double_step for later
        turnFinished = true;
      }
    } else {
      // Giving check on step 1 ends turn, preserving double_step for later
      newLogs.unshift({
        id: nextId('log'),
        turnNumber: state.turnNumber,
        actor: mover,
        kind: 'check',
        message: `Şah çekildi! Sıra ${COLOR_NAMES_TR[opponent]} oyuncuya geçti (Çift Adım saklandı).`,
        timestamp: Date.now(),
      });
    }
  }

  // If check was given on a normal turn end, show a clear alert
  const finalChess = new Chess(finalFen);
  const nowInCheck = finalChess.inCheck();
  if (turnFinished && nowInCheck) {
    newToasts.unshift({
      id: nextId('toast'),
      title: 'ŞAH!',
      subtitle: `${COLOR_NAMES_TR[finalTurn]} Şah tehdit altında.`,
      variant: 'danger',
    });
  }

  // =========================================================================
  // THAW MOVER'S PREVIOUSLY FROZEN PIECES & APPLY NEW LANDMINE STUN
  // =========================================================================
  if (turnFinished) {
    const thawed = thawFrozenPiecesForColor(nextFrozenByTrap, mover);
    nextFrozenByTrap = thawed.frozen;
    newEffects.push(...thawed.effects);
  }
  if (triggeredMine) {
    nextFrozenByTrap[to] = {
      id: nextId('trap'),
      owner: mover,
      turnsRemaining: 1,
      source: 'landmine',
    };
  }

  // =========================================================================
  // GOLD MINE PASSIVE INCOME TICK + DECOY VISUAL COUNTER TICK (on turn pass)
  // =========================================================================
  let goldEarned = 0;
  let payoutCount = 0;
  if (turnFinished) {
    // Advance decoyGoldMine visual vault display (0 -> 1 -> 2 -> 3 max, never pays out!)
    for (const decoy of Object.values(nextDecoyGoldMines)) {
      if (decoy.owner === finalTurn && decoy.fakeStoredCoins < GOLD_MINE_MAX_COINS - 1) {
        decoy.fakeStoredCoins += 1;
      }
    }

    const goldTick = tickGoldMinesForTurn(finalFen, nextModifiers, finalTurn, finalTurnNumber);
    nextModifiers = goldTick.modifiers;
    goldEarned = goldTick.goldEarned;
    payoutCount = goldTick.payoutCount;
    if (goldEarned > 0) {
      nextScores[finalTurn] += goldEarned;
    }
    newLogs.unshift(...goldTick.logs);
    newToasts.push(...goldTick.toasts);
    newEffects.push(...goldTick.effects);
  }

  const nextPointsEarned = { ...state.stats.pointsEarned };
  nextPointsEarned[mover] += totalEarnedByMover;
  if (goldEarned > 0) {
    nextPointsEarned[finalTurn] += goldEarned;
  }

  // Detect whether mover's Knight(s) now fork 2+ enemy pieces (pure visual taunt trigger)
  const forkAlert = detectKnightFork(
    finalFen,
    mover,
    executed.piece === 'n' ? to : undefined,
  );

  // Detect non-checkmate Check + optional diagonal Bishop laser source
  const checkAlert =
    turnFinished && nowInCheck ? detectCheckAlert(finalFen, to) : null;

  return {
    ...state,
    fen: finalFen,
    turn: finalTurn,
    turnNumber: finalTurnNumber,
    scores: nextScores,
    pieceModifiers: nextModifiers,
    landmines: nextLandmines,
    decoyGoldMines: nextDecoyGoldMines,
    frozenByTrap: nextFrozenByTrap,
    radarReveals: nextRadarReveals,
    capturedBy: nextCapturedBy,
    lastMove: { from, to },
    doubleStep: nextDoubleStep,
    checkmateDanger: null,
    forkAlert,
    checkAlert,
    heroicMoveAlert,
    logs: [...newLogs, ...state.logs].slice(0, 120),
    toasts: newToasts,
    effects: newEffects,
    inCheck: nowInCheck,
    gameOver: null,
    stats: {
      ...state.stats,
      totalMoves: state.stats.totalMoves + 1,
      armorPierces: state.stats.armorPierces + (armorPierced ? 1 : 0),
      shieldsBroken: state.stats.shieldsBroken + (armorPierced ? 1 : 0),
      goldMinePayouts: state.stats.goldMinePayouts + payoutCount,
      pointsEarned: nextPointsEarned,
    },
  };
}

/**
 * Allows the player in checkmateDanger (facing a shielded checking piece) to
 * concede / pass instead of buying Armor Piercing, awarding Checkmate to opponent.
 */
export function concedeCheckmateDanger(state: GameState): GameState {
  if (!state.checkmateDanger || state.gameOver) return state;

  const loser = state.checkmateDanger.defenderColor;
  const winner: Color = loser === 'w' ? 'b' : 'w';
  const chess = new Chess(state.fen);
  const checkmatedKingSquare = findKingSquare(chess, loser);

  const gameOver: GameOverState = {
    reason: 'checkmate',
    winner,
    headline: `${COLOR_NAMES_TR[winner]} Kazandı!`,
    detail: `${COLOR_NAMES_TR[loser]} kalkanlı şahı kırmadan pas geçti — Şah Mat!`,
    checkmatedKingSquare,
  };

  const mateLog: GameEventLog = {
    id: nextId('log'),
    turnNumber: state.turnNumber,
    actor: winner,
    kind: 'game_over',
    message: `ŞAH MAT! ${gameOver.detail}`,
    timestamp: Date.now(),
  };

  return {
    ...state,
    checkmateDanger: null,
    heroicMoveAlert: null,
    gameOver,
    logs: [mateLog, ...state.logs].slice(0, 120),
    toasts: [
      {
        id: nextId('toast'),
        title: 'CHECKMATE!',
        subtitle: gameOver.detail,
        variant: 'danger',
      },
    ],
  };
}

/**
 * Allows the player to skip the optional 2nd step of Double Step and pass the turn,
 * preserving the Double Step buff for a future turn since only 1 move was made.
 */
export function skipDoubleStep(state: GameState): GameState {
  if (!state.doubleStep || state.gameOver) return state;

  const actor = state.turn;
  const nextFen = flipTurnInFen(state.fen, false);
  const nextChess = new Chess(nextFen);
  const nextTurn = nextChess.turn();
  const nextTurnNumber = nextChess.moveNumber();

  const goldTick = tickGoldMinesForTurn(
    nextFen,
    state.pieceModifiers,
    nextTurn,
    nextTurnNumber,
  );

  const nextScores = { ...state.scores };
  if (goldTick.goldEarned > 0) {
    nextScores[nextTurn] += goldTick.goldEarned;
  }

  const skipLog: GameEventLog = {
    id: nextId('log'),
    turnNumber: state.turnNumber,
    actor,
    kind: 'double_step',
    message: `${COLOR_NAMES_TR[actor]} 2. adımı pas geçti (Çift Adım korundu). Sıra ${COLOR_NAMES_TR[nextTurn]} oyuncuda.`,
    timestamp: Date.now(),
  };

  const thawedOnSkip = thawFrozenPiecesForColor(state.frozenByTrap, actor);

  return {
    ...state,
    fen: nextFen,
    turn: nextTurn,
    turnNumber: nextTurnNumber,
    scores: nextScores,
    pieceModifiers: goldTick.modifiers,
    frozenByTrap: thawedOnSkip.frozen,
    doubleStep: null,
    logs: [...goldTick.logs, skipLog, ...state.logs].slice(0, 120),
    toasts:
      goldTick.toasts.length > 0
        ? goldTick.toasts
        : [
            {
              id: nextId('toast'),
              title: '2. Adım Pas Geçildi',
              subtitle: 'Çift Adım özelliği bir sonraki tur için saklandı.',
              variant: 'info',
            },
          ],
    effects: [...goldTick.effects, ...thawedOnSkip.effects],
    inCheck: nextChess.inCheck(),
    stats: {
      ...state.stats,
      goldMinePayouts: state.stats.goldMinePayouts + goldTick.payoutCount,
      pointsEarned: {
        ...state.stats.pointsEarned,
        ...(goldTick.goldEarned > 0
          ? { [nextTurn]: state.stats.pointsEarned[nextTurn] + goldTick.goldEarned }
          : {}),
      },
    },
  };
}
