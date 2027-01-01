import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import {
  getEligibleSquaresForUpgrade,
  getLegalMovesForSquare,
} from '../logic/upgradeEngine';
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
}

export interface BotDecisionOptions {
  alreadyBoughtThisTurn?: boolean;
  rng?: () => number;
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
const SAFE_BLACK_MINE_PAWN_FILES = new Set<string>(['a', 'b', 'g', 'h', 'c', 'f']);

/**
 * Returns whether `mode` has an active bot implementation in this milestone.
 * Step 1/4 enabled `bot-easy`; Step 2/4 adds `bot-medium`; steps 3/4–4/4 will add hard & extra-hard.
 */
export function isBotModeActive(mode: GameMode): boolean {
  return mode === 'bot-easy' || mode === 'bot-medium';
}

/** Natural thinking delay (650ms – 1150ms) so prior animations and SFX finish cleanly. */
export function getBotThinkDelayMs(
  _mode: GameMode,
  rng: () => number = Math.random,
): number {
  return 650 + Math.floor(rng() * 501);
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
 * Evaluates a chess position strictly from `botColor`'s perspective using:
 *  - Material (P=100, N/B=300, R=500, Q=900)
 *  - Center control (d4/e4/d5/e5 + extended center) & minor piece development
 *  - Public / known tactical modifiers (bot's own shields/mines)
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

      // Center control bonus
      if (INNER_CENTER.has(sq)) {
        val += cell.type === 'p' || cell.type === 'n' || cell.type === 'b' ? 28 : 14;
      } else if (EXTENDED_CENTER.has(sq)) {
        val += cell.type === 'p' || cell.type === 'n' || cell.type === 'b' ? 12 : 6;
      }

      // Gentle development bonus for minor pieces off starting rank
      const rank = Number(sq[1]);
      if (cell.type === 'n' || cell.type === 'b') {
        const homeRank = cell.color === 'w' ? 1 : 8;
        if (rank !== homeRank) val += 10;
      }

      // Slight pawn advancement bonus (encourages active play)
      if (cell.type === 'p') {
        const advance = cell.color === 'w' ? rank - 2 : 7 - rank;
        if (advance > 0) val += advance * 4;
      }

      // Value bot's own active shield/gold_mine if still on square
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

  // Small check pressure bonus
  if (chess.inCheck()) {
    score += chess.turn() === botColor ? -20 : 20;
  }

  return score;
}

/** Move ordering heuristic (MVV-LVA captures first) for crisp alpha-beta pruning. */
function orderMovesForSearch(moves: Move[]): Move[] {
  return [...moves].sort((a, b) => {
    const scoreOf = (m: Move): number => {
      let s = 0;
      if (m.captured) {
        s += 10 * PIECE_VALUES[m.captured] - PIECE_VALUES[m.piece] + 1000;
      }
      if (m.promotion) s += 800;
      if (m.san.includes('+')) s += 120;
      if (INNER_CENTER.has(m.to)) s += 25;
      return s;
    };
    return scoreOf(b) - scoreOf(a);
  });
}

/**
 * Computes which squares are currently attacked by `attackerColor` on `chess`.
 * Used strictly on public board state to judge safe pawns & critical pieces.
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

/**
 * 2-Ply Alpha-Beta Minimax search for `BOT: ORTA`:
 *  - Ply 1 (Maximizer): Bot's rule-filtered legal moves (`view.legalMoves`)
 *  - Ply 2 (Minimizer): Opponent's legal replies (respecting publicly frozen enemy pieces)
 * Finds free captures, protects valuable Queen/Rooks, and spots 1-move checkmates & mate threats.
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

    // Tactical overlay awareness using ONLY fair-play known info
    let tacticalAdjust = 0;
    if (
      rootMove.piece !== 'k' &&
      view.radarRevealedEnemyLandmines.includes(rootMove.to)
    ) {
      tacticalAdjust -= 220;
    }
    if (rootMove.captured) {
      if (view.radarRevealedEnemyDecoys.includes(rootMove.to)) {
        tacticalAdjust -= 110;
      } else if (view.enemyPublicGoldMines.includes(rootMove.to)) {
        tacticalAdjust += 35;
      }
      // Avoid throwing a piece blindly into a Radar-revealed enemy Shield unless bot has Armor Piercing
      const knownEnemyMods = view.radarRevealedEnemyModifiers[rootMove.to] ?? [];
      const botHasAP = (view.ownModifiers[rootMove.from] ?? []).some(
        (m) => m.type === 'armor_piercing',
      );
      if (knownEnemyMods.some((m) => m.type === 'shield') && !botHasAP) {
        tacticalAdjust -= 180;
      }
    }

    let moveScore: number;

    if (board.isCheckmate()) {
      moveScore = 100000;
    } else if (board.isDraw() || board.isStalemate()) {
      moveScore = 0;
    } else {
      // Ply 2: Opponent's best reply (respecting publicly frozen enemy pieces)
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
            break; // Alpha-beta cutoff
          }
        }
        moveScore = worstReplyScore;
      }
    }

    // Small tie-break jitter (±3cp) for natural variety among equal moves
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

  // If stuck in checkmateDanger against a shielded checking piece (easy bot doesn't buy Sword)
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

  // Market: mostly forgets (~78%); ~22% chance to buy a single `gold_mine` (1c) on a random pawn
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

  // Chess move selection: 30% simple 1-move capture, 70% random legal move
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
 * - Chess: 2-ply Minimax with material + center control (takes free pieces, protects Q/R, spots mates).
 * - Market:
 *   1) HEROIC MOVE! rescue: buys `armor_piercing` (2c) when in checkmateDanger & captures shielded attacker.
 *   2) `shield` (5c): equips a critical piece (Q/R/B/N) when 5+ coins & shield unused.
 *   3) `freeze` (3c): freezes an active enemy Rook/Bishop/Knight.
 *   4) `landmine` (2c): places a hidden landmine on a strategic empty square in bot's half.
 *   5) `gold_mine` (1c) on a safe/unmined pawn (with occasional `decoyGoldMine` bluff).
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

  // -------------------------------------------------------------------------
  // 1) HEROIC MOVE! CHECKMATE DANGER RESCUE (`armor_piercing`, 2c)
  // -------------------------------------------------------------------------
  if (view.checkmateDanger?.defenderColor === botColor) {
    const targetSq = view.checkmateDanger.targetSquare;
    const captureAttackers = candidates.filter((m) => m.to === targetSq);

    // Already have Armor Piercing on an attacker? Strike immediately -> HEROIC MOVE!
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

    // Buy Armor Piercing (2c) for an eligible attacker that can capture targetSq!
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

    // Otherwise try any safe escape move, or concede if none exist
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

  // -------------------------------------------------------------------------
  // 2) TACTICAL MARKET DECISIONS (At most 1 purchase per turn, skipped during Double Step or Check)
  // -------------------------------------------------------------------------
  if (!alreadyBought && !view.doubleStep && !view.inCheck) {
    const enemyAttacked = getAttackedSquaresBy(chess, enemyColor);

    // 2A) SHIELD (5c, once per match): Protect most critical piece (Q > R > B/N, preferring threatened/active pieces)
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
          if (enemyAttacked.has(sq)) priority += 260; // threatened high-value piece!
          if (Number(sq[1]) <= 6) priority += 60; // active piece in the fight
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

    // 2B) FREEZE TRAP (3c): Freeze an active enemy Rook / Bishop / Knight
    if (view.botCoins >= 3 && view.eligibleFreezeTargets.length > 0 && rng() < 0.65) {
      const freezeCandidates = view.eligibleFreezeTargets
        .map((sq) => {
          const p = chess.get(sq);
          if (!p || (p.type !== 'r' && p.type !== 'b' && p.type !== 'n')) {
            return { sq, priority: -1 };
          }
          let priority = PIECE_VALUES[p.type];
          const rank = Number(sq[1]);
          if (rank >= 4) priority += 120; // advanced into center or bot's half!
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

    // 2C) LANDMINE (2c): Plant a hidden landmine on a strategic empty square in bot's half (ranks 5-8)
    if (
      view.botCoins >= 2 &&
      view.ownLandmines.length < 2 &&
      view.eligibleLandmineSquares.length > 0 &&
      rng() < 0.45
    ) {
      const eligibleSet = new Set(view.eligibleLandmineSquares);
      const preferred = STRATEGIC_BLACK_MINE_SQUARES.filter((sq) => eligibleSet.has(sq));
      const pool = preferred.length > 0 ? preferred : view.eligibleLandmineSquares;
      const targetSq = pickRandom(pool.slice(0, Math.min(4, pool.length)), rng);
      return {
        type: 'BUY_UPGRADE',
        upgradeType: 'landmine',
        square: targetSq,
      };
    }

    // 2D) GOLD MINE (1c) or occasional bluff DECOY GOLD MINE (1c) on a safe, unmined own pawn
    if (
      view.botCoins >= 1 &&
      view.eligibleGoldMinePawns.length > 0 &&
      rng() < 0.55
    ) {
      const safePawns = view.eligibleGoldMinePawns.filter((sq) => !enemyAttacked.has(sq));
      const bluffRoll = rng();

      // ~25% bluff as decoyGoldMine (prefers forward/tempting pawns); ~75% real gold_mine (prefers safe flank pawns)
      if (bluffRoll < 0.25 && view.eligibleDecoyGoldMinePawns.length > 0) {
        const tempting = view.eligibleDecoyGoldMinePawns.filter(
          (sq) => Number(sq[1]) <= 6 || enemyAttacked.has(sq),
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
        const flankSafe = safePawns.filter((sq) => SAFE_BLACK_MINE_PAWN_FILES.has(sq[0]));
        const minePool = flankSafe.length > 0 ? flankSafe : safePawns;
        return {
          type: 'BUY_UPGRADE',
          upgradeType: 'gold_mine',
          square: pickRandom(minePool, rng),
        };
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3) 2-PLY MINIMAX CHESS MOVE SELECTION
  // -------------------------------------------------------------------------
  const bestMove = findBestMoveMinimax2Ply(view, candidates, rng);
  if (!bestMove) return null;

  return {
    type: 'MAKE_MOVE',
    from: bestMove.from,
    to: bestMove.to,
    ...(bestMove.promotion ? { promotion: 'q' as PromotionPiece } : {}),
  };
}

/** Main entry point for choosing the next bot action based on the active `GameMode`. */
export function chooseBotAction(
  state: GameState,
  mode: GameMode,
  options: BotDecisionOptions = {},
): BotAction | null {
  if (state.gameOver || !isBotModeActive(mode)) return null;
  if (state.turn !== 'b') return null;

  const visibleView = buildBotVisibleView(state, 'b');

  if (mode === 'bot-easy') {
    return chooseEasyBotAction(visibleView, options);
  }
  if (mode === 'bot-medium') {
    return chooseMediumBotAction(visibleView, options);
  }
  return null;
}
