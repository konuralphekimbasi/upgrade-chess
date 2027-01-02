import {
  acceptMutualDraw,
  applyMove,
  concedeCheckmateDanger,
  createInitialGameState,
  purchaseUpgrade,
  skipDoubleStep,
} from './upgradeEngine';
import type { GameAction, GameState } from '../types/game';

/**
 * Pure reducer entrypoint for both Human (Pass & Play) and future AI players.
 * Any AI controller simply inspects `GameState` and dispatches a `GameAction`.
 */
export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'MAKE_MOVE':
      return applyMove(state, action.from, action.to, action.promotion);
    case 'BUY_UPGRADE':
      return purchaseUpgrade(state, action.square, action.upgradeType);
    case 'SKIP_DOUBLE_STEP':
      return skipDoubleStep(state);
    case 'CONCEDE_CHECKMATE_DANGER':
      return concedeCheckmateDanger(state);
    case 'ACCEPT_DRAW':
      return acceptMutualDraw(state, action.offeredBy);
    case 'RESET_GAME':
      return createInitialGameState(action.options);
    default:
      return state;
  }
}

/**
 * Contract for plugging in future AI bots (Minimax, MCTS, Stockfish-hybrid, or LLM).
 */
export interface ChessAIStrategy {
  readonly id: string;
  readonly name: string;
  readonly difficulty: 'easy' | 'medium' | 'hard';
  chooseAction(state: GameState): Promise<GameAction> | GameAction;
}
