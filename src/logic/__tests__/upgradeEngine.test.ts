import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  applyMove,
  canApplyUpgrade,
  createInitialGameState,
  getLegalMovesForSquare,
  hasModifier,
  purchaseUpgrade,
  skipDoubleStep,
} from '../upgradeEngine';
import { gameReducer } from '../aiAdapter';

describe('Tactical Upgrade Chess Engine', () => {
  describe('Economy & Capture Points', () => {
    it('awards correct capture points for pawn (+1), knight/bishop (+3), rook (+5), queen (+9)', () => {
      // Custom position where White can capture each black piece type cleanly
      const pawnFen = '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1';
      let state = createInitialGameState({ fen: pawnFen });
      state = applyMove(state, 'e4', 'd5');
      expect(state.scores.w).toBe(1);
      expect(state.capturedBy.w).toEqual(['p']);

      const knightFen = '4k3/8/8/3n4/4Q3/8/8/4K3 w - - 0 1';
      state = createInitialGameState({ fen: knightFen });
      state = applyMove(state, 'e4', 'd5');
      expect(state.scores.w).toBe(3);

      const bishopFen = '4k3/8/8/3b4/4Q3/8/8/4K3 w - - 0 1';
      state = createInitialGameState({ fen: bishopFen });
      state = applyMove(state, 'e4', 'd5');
      expect(state.scores.w).toBe(3);

      const rookFen = '4k3/8/8/3r4/4Q3/8/8/4K3 w - - 0 1';
      state = createInitialGameState({ fen: rookFen });
      state = applyMove(state, 'e4', 'd5');
      expect(state.scores.w).toBe(5);

      const queenFen = '4k3/8/8/3q4/4R3/8/8/4K3 w - - 0 1';
      state = createInitialGameState({ fen: queenFen });
      state = applyMove(state, 'e4', 'd5'); // not diagonal, use rook on d4
      const queenFen2 = '4k3/8/8/3q4/3R4/8/8/4K3 w - - 0 1';
      state = createInitialGameState({ fen: queenFen2 });
      state = applyMove(state, 'd4', 'd5');
      expect(state.scores.w).toBe(9);
    });
  });

  describe('Market Rules & Modifier Relocation', () => {
    it('enforces point cost, piece eligibility, ownership, and no duplicate buffs', () => {
      let state = createInitialGameState({ startingScores: { w: 10, b: 10 } });

      // Cannot put Armor Piercing on a pawn
      expect(canApplyUpgrade(state, 'e2', 'armor_piercing').ok).toBe(false);
      // Cannot put Shield on King
      expect(canApplyUpgrade(state, 'e1', 'shield').ok).toBe(false);
      // Cannot upgrade enemy piece
      expect(canApplyUpgrade(state, 'e7', 'shield').ok).toBe(false);
      // Can put Shield on Queen (d1)
      expect(canApplyUpgrade(state, 'd1', 'shield').ok).toBe(true);

      state = purchaseUpgrade(state, 'd1', 'shield');
      expect(state.scores.w).toBe(7);
      expect(hasModifier(state.pieceModifiers, 'd1', 'shield')).toBe(true);

      // Cannot buy duplicate Shield on d1
      expect(canApplyUpgrade(state, 'd1', 'shield').ok).toBe(false);
    });

    it('relocates modifiers when a piece moves and when castling', () => {
      // Castling position with shielded rook on h1 and double-step-less king on e1
      const castleFen = '4k3/8/8/8/8/8/8/4K2R w K - 0 1';
      let state = createInitialGameState({
        fen: castleFen,
        startingScores: { w: 10, b: 0 },
      });
      state = purchaseUpgrade(state, 'h1', 'shield');
      expect(hasModifier(state.pieceModifiers, 'h1', 'shield')).toBe(true);

      // Castle kingside: King e1->g1, Rook h1->f1
      state = applyMove(state, 'e1', 'g1');
      expect(hasModifier(state.pieceModifiers, 'h1', 'shield')).toBe(false);
      expect(hasModifier(state.pieceModifiers, 'f1', 'shield')).toBe(true);
    });
  });

  describe('Shield vs Armor Piercing Collision Interceptor', () => {
    it('breaks shield, keeps defender on board, bounces attacker back, and passes turn', () => {
      // White Rook on d4 can capture Black Queen on d5
      const fen = '4k3/8/8/3q4/3R4/8/8/4K3 w - - 0 1';
      let state = createInitialGameState({
        fen,
        initialModifiers: {
          d5: [{ id: 's1', type: 'shield', charges: 1, purchasedOnTurn: 1 }],
        },
      });

      // White attacks shielded Black Queen on d5
      state = applyMove(state, 'd4', 'd5');

      const board = new Chess(state.fen);
      // Black Queen MUST remain on d5
      expect(board.get('d5')).toEqual({ color: 'b', type: 'q' });
      // White Rook MUST bounce back to d4
      expect(board.get('d4')).toEqual({ color: 'w', type: 'r' });
      // Shield is removed
      expect(hasModifier(state.pieceModifiers, 'd5', 'shield')).toBe(false);
      // No capture points awarded
      expect(state.scores.w).toBe(0);
      // Turn passed to Black
      expect(state.turn).toBe('b');
      expect(state.stats.shieldsBroken).toBe(1);
      expect(state.lastMove?.intercepted).toBe(true);

      // Black makes a neutral King move, then White captures now-unshielded Queen
      state = applyMove(state, 'e8', 'f8');
      state = applyMove(state, 'd4', 'd5');
      const boardAfter = new Chess(state.fen);
      expect(boardAfter.get('d5')).toEqual({ color: 'w', type: 'r' });
      expect(state.scores.w).toBe(9);
    });

    it('Armor Piercing ignores Shield and captures immediately', () => {
      // White Queen on d1 attacks shielded Black Rook on d5
      const fen = '4k3/8/8/3r4/8/8/8/3QK3 w - - 0 1';
      let state = createInitialGameState({
        fen,
        startingScores: { w: 5, b: 0 },
        initialModifiers: {
          d5: [{ id: 's1', type: 'shield', charges: 1, purchasedOnTurn: 1 }],
        },
      });

      // Buy Armor Piercing on White Queen (d1)
      state = purchaseUpgrade(state, 'd1', 'armor_piercing');
      expect(state.scores.w).toBe(0);
      expect(hasModifier(state.pieceModifiers, 'd1', 'armor_piercing')).toBe(true);

      // Capture shielded Black Rook directly
      state = applyMove(state, 'd1', 'd5');
      const board = new Chess(state.fen);
      expect(board.get('d5')).toEqual({ color: 'w', type: 'q' });
      expect(board.get('d1')).toBeUndefined();
      // Earned +5 points for Rook
      expect(state.scores.w).toBe(5);
      // Armor Piercing moved with Queen to d5 and shield is gone
      expect(hasModifier(state.pieceModifiers, 'd5', 'armor_piercing')).toBe(true);
      expect(hasModifier(state.pieceModifiers, 'd5', 'shield')).toBe(false);
      expect(state.stats.armorPierces).toBe(1);
      expect(state.turn).toBe('b');
    });

    it('handles Shield intercept safely when attacker is already in check (no invalid FEN)', () => {
      // White King on e1 is in check from shielded Black Rook on e4; White Rook on a4 attacks e4
      const fen = '4k3/8/8/8/R3r3/8/8/4K3 w - - 0 1';
      let state = createInitialGameState({
        fen,
        initialModifiers: {
          e4: [{ id: 's1', type: 'shield', charges: 1, purchasedOnTurn: 1 }],
        },
      });

      state = applyMove(state, 'a4', 'e4');
      // Shield shattered, valid FEN preserved, still White's turn to answer check
      expect(hasModifier(state.pieceModifiers, 'e4', 'shield')).toBe(false);
      expect(state.inCheck).toBe(true);
      expect(state.turn).toBe('w');
      expect(() => new Chess(state.fen)).not.toThrow();
    });
  });

  describe('Double Step Mechanic', () => {
    it('allows a Rook with Double Step to make two consecutive moves in one turn', () => {
      const fen = '4k3/8/8/8/8/8/8/R3K3 w - - 0 1';
      let state = createInitialGameState({
        fen,
        startingScores: { w: 4, b: 0 },
      });

      state = purchaseUpgrade(state, 'a1', 'double_step');
      expect(state.scores.w).toBe(0);

      // Step 1: a1 -> a4 (not giving check)
      state = applyMove(state, 'a1', 'a4');
      expect(state.turn).toBe('w');
      expect(state.doubleStep?.activeSquare).toBe('a4');

      // Other pieces (King e1) cannot move during Double Step 2/2
      expect(getLegalMovesForSquare(state, 'e1')).toHaveLength(0);
      expect(getLegalMovesForSquare(state, 'a4').length).toBeGreaterThan(0);

      // Step 2: a4 -> d4
      state = applyMove(state, 'a4', 'd4');
      expect(state.turn).toBe('b');
      expect(state.doubleStep).toBeNull();
      // Double step consumed
      expect(hasModifier(state.pieceModifiers, 'd4', 'double_step')).toBe(false);
      expect(new Chess(state.fen).get('d4')).toEqual({ color: 'w', type: 'r' });
    });

    it('lets player skip step 2 and preserves Double Step for later', () => {
      const fen = '4k3/8/8/8/8/8/8/R3K3 w - - 0 1';
      let state = createInitialGameState({ fen, startingScores: { w: 4, b: 0 } });
      state = purchaseUpgrade(state, 'a1', 'double_step');
      state = applyMove(state, 'a1', 'a3');
      expect(state.doubleStep?.activeSquare).toBe('a3');

      state = skipDoubleStep(state);
      expect(state.doubleStep).toBeNull();
      expect(state.turn).toBe('b');
      expect(hasModifier(state.pieceModifiers, 'a3', 'double_step')).toBe(true);
    });

    it('ends turn immediately if Double Step step 1 delivers check', () => {
      // Rook on a1 moves to e1? Wait King is on h1; Rook a1->a8 delivers check to Black King on e8
      const fen = '4k3/8/8/8/8/8/8/R6K w - - 0 1';
      let state = createInitialGameState({ fen, startingScores: { w: 4, b: 0 } });
      state = purchaseUpgrade(state, 'a1', 'double_step');

      state = applyMove(state, 'a1', 'a8');
      expect(state.inCheck).toBe(true);
      expect(state.turn).toBe('b');
      expect(state.doubleStep).toBeNull();
      // Preserved since 2nd step couldn't be taken
      expect(hasModifier(state.pieceModifiers, 'a8', 'double_step')).toBe(true);
    });
  });

  describe('Gold Mine Mechanic', () => {
    it('awards +1 KP every 2 full turns the upgraded pawn survives', () => {
      let state = createInitialGameState({ startingScores: { w: 2, b: 0 } });
      state = purchaseUpgrade(state, 'a2', 'gold_mine');
      expect(state.scores.w).toBe(0);

      // Turn 1: White moves, Black moves -> White's turn starts (survived 1)
      state = applyMove(state, 'e2', 'e4');
      state = applyMove(state, 'e7', 'e5');
      expect(state.scores.w).toBe(0);
      expect(state.pieceModifiers['a2']?.[0]?.turnsSurvived).toBe(1);

      // Turn 2: White moves, Black moves -> White's turn starts (survived 2 -> +1 KP!)
      state = applyMove(state, 'd2', 'd3');
      state = applyMove(state, 'd7', 'd6');
      expect(state.scores.w).toBe(1);
      expect(state.stats.goldMinePayouts).toBe(1);
      expect(state.pieceModifiers['a2']?.[0]?.turnsSurvived).toBe(2);

      // Turn 3: survived 3 (no payout yet)
      state = applyMove(state, 'a2', 'a3'); // pawn moves with its Gold Mine!
      expect(hasModifier(state.pieceModifiers, 'a3', 'gold_mine')).toBe(true);
      state = applyMove(state, 'h7', 'h6');
      expect(state.scores.w).toBe(1);

      // Turn 4: survived 4 -> +1 KP! (total 2)
      state = applyMove(state, 'h2', 'h3');
      state = applyMove(state, 'g7', 'g6');
      expect(state.scores.w).toBe(2);
      expect(state.stats.goldMinePayouts).toBe(2);
    });
  });

  describe('Game Over & Reducer Reset', () => {
    it('detects checkmate and resets cleanly via gameReducer', () => {
      // Fool's mate setup: Black Qh4#
      let state = createInitialGameState();
      state = gameReducer(state, { type: 'MAKE_MOVE', from: 'f2', to: 'f3' });
      state = gameReducer(state, { type: 'MAKE_MOVE', from: 'e7', to: 'e5' });
      state = gameReducer(state, { type: 'MAKE_MOVE', from: 'g2', to: 'g4' });
      state = gameReducer(state, { type: 'MAKE_MOVE', from: 'd8', to: 'h4' });

      expect(state.gameOver).not.toBeNull();
      expect(state.gameOver?.reason).toBe('checkmate');
      expect(state.gameOver?.winner).toBe('b');

      // Reset game
      const resetState = gameReducer(state, { type: 'RESET_GAME' });
      expect(resetState.gameOver).toBeNull();
      expect(resetState.scores).toEqual({ w: 0, b: 0 });
      expect(resetState.turn).toBe('w');
    });
  });
});
