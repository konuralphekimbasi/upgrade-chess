import { Chess, type Move, type Square } from 'chess.js';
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
  /** Eligible friendly pawns that can legally receive `gold_mine` right now */
  eligibleGoldMinePawns: Square[];
}

export interface BotDecisionOptions {
  alreadyBoughtThisTurn?: boolean;
  rng?: () => number;
}

/**
 * Returns whether `mode` has an active bot implementation in this milestone.
 * Step 1/4 enables `bot-easy`; steps 2/4–4/4 will enable medium, hard, and extra-hard.
 */
export function isBotModeActive(mode: GameMode): boolean {
  return mode === 'bot-easy';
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

  const eligibleGoldMinePawns =
    state.turn === botColor ? getEligibleSquaresForUpgrade(state, 'gold_mine') : [];

  return {
    fen: state.fen,
    turn: state.turn,
    turnNumber: state.turnNumber,
    botColor,
    botCoins: state.scores[botColor],
    enemyCoins: state.scores[enemyColor],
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
    eligibleGoldMinePawns,
  };
}

/** Deduplicates promotion variants (`from+to`) so random move selection stays evenly weighted. */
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
  return null;
}
