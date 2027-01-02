import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  applyMove,
  canApplyUpgrade,
  createInitialGameState,
  detectValuablePieceFork,
  getDrawReasonLabel,
  getEligibleSquaresForUpgrade,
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

      // Cannot put Gold Mine on a Queen (pawn-only)
      expect(canApplyUpgrade(state, 'd1', 'gold_mine').ok).toBe(false);
      // Cannot put Shield on King
      expect(canApplyUpgrade(state, 'e1', 'shield').ok).toBe(false);
      // Cannot upgrade enemy piece
      expect(canApplyUpgrade(state, 'e7', 'shield').ok).toBe(false);
      // Can put Shield on Queen (d1) for 5 Coin
      expect(canApplyUpgrade(state, 'd1', 'shield').ok).toBe(true);

      state = purchaseUpgrade(state, 'd1', 'shield');
      expect(state.scores.w).toBe(5);
      expect(hasModifier(state.pieceModifiers, 'd1', 'shield')).toBe(true);
      expect(state.shieldPurchasedBy.w).toBe(true);
      expect(state.shieldPurchasedBy.b).toBe(false);

      // Cannot buy a second Shield for White in the same match (1 per player per match!), even with enough Coins
      expect(canApplyUpgrade(state, 'a1', 'shield').ok).toBe(false);
      expect(getEligibleSquaresForUpgrade(state, 'shield')).toHaveLength(0);

      // Armor Piercing (2 Coin) is now usable by ALL pieces including King (e1), Rook (a1), and Pawn (a2)
      expect(canApplyUpgrade(state, 'e1', 'armor_piercing').ok).toBe(true);
      expect(canApplyUpgrade(state, 'a1', 'armor_piercing').ok).toBe(true);
      expect(canApplyUpgrade(state, 'a2', 'armor_piercing').ok).toBe(true);
      state = purchaseUpgrade(state, 'e1', 'armor_piercing');
      expect(state.scores.w).toBe(3);
      expect(hasModifier(state.pieceModifiers, 'e1', 'armor_piercing')).toBe(true);

      // Resetting the game resets the 1-per-match Shield allowance for both players
      const fresh = gameReducer(state, { type: 'RESET_GAME' });
      expect(fresh.shieldPurchasedBy).toEqual({ w: false, b: false });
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
      // Turn passed to Black and FEN en passant is reset & halfmove incremented
      expect(state.turn).toBe('b');
      const fenParts = state.fen.split(' ');
      expect(fenParts[1]).toBe('b');
      expect(fenParts[3]).toBe('-');
      expect(Number(fenParts[4])).toBe(1);
      expect(state.logs[0].message).toContain('Kalkan kırıldı! Sıra geçti.');
      expect(state.stats.shieldsBroken).toBe(1);
      expect(state.lastMove?.intercepted).toBe(true);

      // Black makes a neutral King move, then White captures now-unshielded Queen
      state = applyMove(state, 'e8', 'f8');
      state = applyMove(state, 'd4', 'd5');
      const boardAfter = new Chess(state.fen);
      expect(boardAfter.get('d5')).toEqual({ color: 'w', type: 'r' });
      expect(state.scores.w).toBe(9);
    });

    it('clears pending en passant square in FEN and passes turn to White when Black breaks White shield', () => {
      // White just pushed e2->e4 (en passant square e3 active), Black bishop on d4 attacks White shielded knight on c3
      let state = createInitialGameState({
        fen: '4k3/8/8/8/3bP3/2N5/8/4K3 b - e3 0 1',
        initialModifiers: {
          c3: [{ id: 's2', type: 'shield', charges: 1, purchasedOnTurn: 1 }],
        },
      });

      state = applyMove(state, 'd4', 'c3');
      expect(state.turn).toBe('w');
      const parts = state.fen.split(' ');
      expect(parts[1]).toBe('w');
      expect(parts[3]).toBe('-');
      expect(Number(parts[5])).toBe(2);
      expect(hasModifier(state.pieceModifiers, 'c3', 'shield')).toBe(false);
      expect(new Chess(state.fen).get('c3')).toEqual({ color: 'w', type: 'n' });
      expect(new Chess(state.fen).get('d4')).toEqual({ color: 'b', type: 'b' });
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

      // Buy Armor Piercing (2 Coin) on White Queen (d1)
      state = purchaseUpgrade(state, 'd1', 'armor_piercing');
      expect(state.scores.w).toBe(3);
      expect(hasModifier(state.pieceModifiers, 'd1', 'armor_piercing')).toBe(true);

      // Capture shielded Black Rook directly (+5 Coin -> 8)
      state = applyMove(state, 'd1', 'd5');
      const board = new Chess(state.fen);
      expect(board.get('d5')).toEqual({ color: 'w', type: 'q' });
      expect(board.get('d1')).toBeUndefined();
      // Earned +5 points for Rook (3 + 5 = 8)
      expect(state.scores.w).toBe(8);
      // Armor Piercing moved with Queen to d5 and shield is gone
      expect(hasModifier(state.pieceModifiers, 'd5', 'armor_piercing')).toBe(true);
      expect(hasModifier(state.pieceModifiers, 'd5', 'shield')).toBe(false);
      expect(state.stats.armorPierces).toBe(1);
      expect(state.turn).toBe('b');
    });

    it('immediately triggers CHECKMATE when in check, bouncing off a Shield with < 2 Coin for Armor Piercing (no 2nd move)', () => {
      // White King on e1 is in check from shielded Black Rook on e4; White has 1 Coin (< 2)
      const fen = '4k3/8/8/8/R3r3/8/8/4K3 w - - 0 1';
      let state = createInitialGameState({
        fen,
        startingScores: { w: 1, b: 0 },
        initialModifiers: {
          e4: [{ id: 's1', type: 'shield', charges: 1, purchasedOnTurn: 1 }],
        },
      });

      state = applyMove(state, 'a4', 'e4');
      expect(state.gameOver).not.toBeNull();
      expect(state.gameOver?.reason).toBe('checkmate');
      expect(state.gameOver?.winner).toBe('b');
      expect(state.gameOver?.checkmatedKingSquare).toBe('e1');
      expect(() => new Chess(state.fen)).not.toThrow();

      // Further moves are completely blocked after checkmate (no free 2nd move!)
      const afterRetry = applyMove(state, 'a4', 'e4');
      expect(afterRetry).toBe(state);
    });

    it('grants a last-chance Armor Piercing (2 Coin) rescue even for King or Rook, triggering HEROIC MOVE! on capture', () => {
      // White King on e1 is in check from shielded Black Queen on e2; White has 2 Coin and ONLY King can capture e2!
      const fen = '4k3/p7/8/8/8/8/4q3/4K3 w - - 0 1';
      let state = createInitialGameState({
        fen,
        startingScores: { w: 2, b: 0 },
        initialModifiers: {
          e2: [{ id: 's1', type: 'shield', charges: 1, purchasedOnTurn: 1 }],
        },
      });

      // Attempting Kxe2 without Armor Piercing bounces, sets checkmateDanger (NO premature checkmate!)
      state = applyMove(state, 'e1', 'e2');
      expect(state.gameOver).toBeNull();
      expect(state.turn).toBe('w');
      expect(state.checkmateDanger).toEqual({ defenderColor: 'w', targetSquare: 'e2' });
      expect(hasModifier(state.pieceModifiers, 'e2', 'shield')).toBe(true);

      // White buys Armor Piercing (2 Coin) on White KING (e1) and captures shielded Queen on e2 -> HEROIC MOVE!
      state = purchaseUpgrade(state, 'e1', 'armor_piercing');
      expect(state.scores.w).toBe(0);
      state = applyMove(state, 'e1', 'e2');
      expect(state.gameOver).toBeNull();
      expect(state.checkmateDanger).toBeNull();
      expect(state.heroicMoveAlert?.square).toBe('e2');
      expect(state.scores.w).toBe(9);
      expect(new Chess(state.fen).get('e2')).toEqual({ color: 'w', type: 'k' });
    });

    it('grants a last-chance Armor Piercing (2 Coin) rescue for Queen in check, triggering HEROIC MOVE! on capture', () => {
      // White King on e1 is in check from shielded Black Queen on e4; White has 2 Coin and a Queen on a4
      const fen = '4k3/8/8/8/Q3q3/8/8/4K3 w - - 0 1';
      let state = createInitialGameState({
        fen,
        startingScores: { w: 2, b: 0 },
        initialModifiers: {
          e4: [{ id: 's1', type: 'shield', charges: 1, purchasedOnTurn: 1 }],
        },
      });

      // Attempting capture without Armor Piercing bounces, sets checkmateDanger (NO premature checkmate!), keeps Shield intact
      state = applyMove(state, 'a4', 'e4');
      expect(state.gameOver).toBeNull();
      expect(state.turn).toBe('w');
      expect(state.inCheck).toBe(true);
      expect(state.checkmateDanger).toEqual({ defenderColor: 'w', targetSquare: 'e4' });
      expect(hasModifier(state.pieceModifiers, 'e4', 'shield')).toBe(true);

      // Now White buys Armor Piercing (2 Coin) on Queen (a4) — checkmateDanger stays active until capture
      state = purchaseUpgrade(state, 'a4', 'armor_piercing');
      expect(state.scores.w).toBe(0);
      expect(state.checkmateDanger).toEqual({ defenderColor: 'w', targetSquare: 'e4' });

      // White pierces Black Queen on e4 -> HEROIC MOVE! triggers and checkmateDanger clears!
      state = applyMove(state, 'a4', 'e4');
      expect(state.gameOver).toBeNull();
      expect(state.checkmateDanger).toBeNull();
      expect(state.heroicMoveAlert).not.toBeNull();
      expect(state.heroicMoveAlert?.color).toBe('w');
      expect(state.heroicMoveAlert?.square).toBe('e4');
      expect(state.effects.some((e) => e.kind === 'armor_pierce' && e.capturedPiece === 'q')).toBe(true);
      expect(state.logs[0].message).toContain('HEROIC MOVE!');
      expect(state.turn).toBe('b');
      expect(state.scores.w).toBe(9);
      expect(state.stats.armorPierces).toBe(1);
      expect(new Chess(state.fen).get('e4')).toEqual({ color: 'w', type: 'q' });
    });

    it('does NOT trigger HEROIC MOVE! when Armor Piercing captures a shielded piece outside checkmate danger', () => {
      // Normal non-check position: White Queen (d1) with Armor Piercing captures shielded Black Rook (d5)
      const fen = '4k3/8/8/3r4/8/8/8/3QK3 w - - 0 1';
      let state = createInitialGameState({
        fen,
        startingScores: { w: 5, b: 0 },
        initialModifiers: {
          d5: [{ id: 's1', type: 'shield', charges: 1, purchasedOnTurn: 1 }],
        },
      });

      state = purchaseUpgrade(state, 'd1', 'armor_piercing');
      state = applyMove(state, 'd1', 'd5');
      expect(state.effects.some((e) => e.kind === 'armor_pierce' && e.capturedPiece === 'r')).toBe(true);
      expect(state.heroicMoveAlert).toBeNull();
      expect(state.logs[0].message).not.toContain('HEROIC MOVE!');
    });

    it('awards CHECKMATE to opponent if player concedes/passes during checkmateDanger', () => {
      const fen = '4k3/8/8/8/Q3q3/8/8/4K3 w - - 0 1';
      let state = createInitialGameState({
        fen,
        startingScores: { w: 5, b: 0 },
        initialModifiers: {
          e4: [{ id: 's1', type: 'shield', charges: 1, purchasedOnTurn: 1 }],
        },
      });

      state = applyMove(state, 'a4', 'e4');
      expect(state.checkmateDanger).not.toBeNull();
      state = gameReducer(state, { type: 'CONCEDE_CHECKMATE_DANGER' });
      expect(state.gameOver?.reason).toBe('checkmate');
      expect(state.gameOver?.winner).toBe('b');
      expect(state.gameOver?.checkmatedKingSquare).toBe('e1');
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

  describe('Gold Mine 4-Turn Vault, Revert & Raid Mechanic', () => {
    it('locks coins 0->1->2->3, pays +4 on turn 4, and reverts back to a normal movable/shieldable pawn', () => {
      let state = createInitialGameState({ startingScores: { w: 10, b: 0 } });
      state = purchaseUpgrade(state, 'a2', 'gold_mine');
      // Gold Mine now costs 1 Coin (10 -> 9)
      expect(state.scores.w).toBe(9);
      expect(state.pieceModifiers['a2']?.[0]?.storedCoins).toBe(0);
      expect(state.pieceModifiers['a2']?.[0]?.maxCoins).toBe(4);

      // Gold Mine pawn cannot move and cannot receive Shield
      expect(getLegalMovesForSquare(state, 'a2')).toHaveLength(0);
      expect(canApplyUpgrade(state, 'a2', 'shield')).toEqual({
        ok: false,
        reason: 'Altın madenine kalkan eklenemez!',
      });

      // Turn 1 -> storedCoins becomes 1 (still locked, balance stays 9)
      state = applyMove(state, 'e2', 'e4');
      state = applyMove(state, 'e7', 'e5');
      expect(state.scores.w).toBe(9);
      expect(state.pieceModifiers['a2']?.[0]?.storedCoins).toBe(1);

      // Turn 2 -> storedCoins becomes 2 (still locked, balance stays 9)
      state = applyMove(state, 'd2', 'd3');
      state = applyMove(state, 'd7', 'd6');
      expect(state.scores.w).toBe(9);
      expect(state.pieceModifiers['a2']?.[0]?.storedCoins).toBe(2);

      // Turn 3 -> storedCoins becomes 3 (still locked, balance stays 9)
      state = applyMove(state, 'h2', 'h3');
      state = applyMove(state, 'h7', 'h6');
      expect(state.scores.w).toBe(9);
      expect(state.pieceModifiers['a2']?.[0]?.storedCoins).toBe(3);

      // Turn 4 -> reaches 4/4! Pays +4 Coin (9 -> 13), clears gold_mine, reverts to normal pawn!
      state = applyMove(state, 'g2', 'g3');
      state = applyMove(state, 'g7', 'g6');
      expect(state.scores.w).toBe(13);
      expect(state.stats.goldMinePayouts).toBe(1);
      expect(hasModifier(state.pieceModifiers, 'a2', 'gold_mine')).toBe(false);
      expect(
        state.effects.some(
          (e) => e.kind === 'gold_mine_complete' && e.label === 'MINE COMPLETE! +4',
        ),
      ).toBe(true);

      // Reverted pawn can now move AND can now receive Shield!
      expect(getLegalMovesForSquare(state, 'a2').length).toBeGreaterThan(0);
      expect(canApplyUpgrade(state, 'a2', 'shield').ok).toBe(true);
      state = applyMove(state, 'a2', 'a4');
      expect(new Chess(state.fen).get('a4')).toEqual({ color: 'w', type: 'p' });
    });

    it('awards 1 + storedCoins bounty (RAIDED!) when enemy captures a Gold Mine before completion', () => {
      // Black Queen on b3 captures White Gold Mine pawn on a2 with 3 storedCoins -> 1 + 3 = +4 Coin!
      const fen = '4k3/8/8/8/8/1q6/P7/4K3 b - - 0 1';
      let state = createInitialGameState({
        fen,
        initialModifiers: {
          a2: [
            {
              id: 'gm1',
              type: 'gold_mine',
              storedCoins: 3,
              maxCoins: 4,
              purchasedOnTurn: 1,
            },
          ],
        },
      });
      state = applyMove(state, 'b3', 'a2');
      expect(state.scores.b).toBe(4);
      expect(new Chess(state.fen).get('a2')).toEqual({ color: 'b', type: 'q' });
      expect(hasModifier(state.pieceModifiers, 'a2', 'gold_mine')).toBe(false);
      expect(
        state.effects.some((e) => e.kind === 'gold_mine_raid' && e.label === 'RAIDED! +4'),
      ).toBe(true);
      expect(state.logs[0].message).toContain('RAIDED!');
    });

    it('does NOT increment Gold Mine storedCoins when opponent move is cancelled by a Shield Break', () => {
      // Black Rook on d4 attacks Shielded White Queen on d5; White also has a 1/4 Gold Mine on a2
      const fen = '4k3/8/8/3Q4/3r4/8/P7/4K3 b - - 0 1';
      let state = createInitialGameState({
        fen,
        initialModifiers: {
          d5: [{ id: 's1', type: 'shield', charges: 1, purchasedOnTurn: 1 }],
          a2: [
            {
              id: 'gm1',
              type: 'gold_mine',
              storedCoins: 1,
              maxCoins: 4,
              purchasedOnTurn: 1,
            },
          ],
        },
      });

      // Black attacks shielded White Queen -> cancelled/intercepted -> turn returns to White
      state = applyMove(state, 'd4', 'd5');
      expect(state.turn).toBe('w');
      expect(state.stats.shieldsBroken).toBe(1);
      // Gold Mine on a2 MUST still be at 1/4 (not incremented on a cancelled move!)
      expect(state.pieceModifiers['a2']?.[0]?.storedCoins).toBe(1);
    });
  });

  describe('En Passant Special Reward (+2 Coin)', () => {
    it('awards +2 Coin and emits en_passant effect on en passant capture', () => {
      // White pawn on e5, Black pawn double-pushes d7->d5, White captures exd6 en passant
      const fen = '4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1';
      let state = createInitialGameState({ fen });
      state = applyMove(state, 'd7', 'd5');
      state = applyMove(state, 'e5', 'd6');

      expect(state.scores.w).toBe(2);
      expect(state.capturedBy.w).toEqual(['p']);
      expect(state.effects.some((e) => e.kind === 'en_passant' && e.label === 'EN PASSANT!!!')).toBe(true);
      expect(state.logs[0].message).toContain('EN PASSANT!!!');
    });
  });

  describe('Secret Buff Logs (Bluffing)', () => {
    it('does not leak square, piece name, or upgrade type in event log for Shield, Armor Piercing, or Double Step', () => {
      let state = createInitialGameState({ startingScores: { w: 15, b: 0 } });
      state = purchaseUpgrade(state, 'd1', 'shield');
      expect(state.logs[0].message).toBe('Beyaz gizli bir güçlendirme satın aldı.');
      expect(state.logs[0].message).not.toContain('D1');
      expect(state.logs[0].message).not.toContain('Kalkan');
      expect(state.toasts[0].secretForColor).toBe('w');

      state = purchaseUpgrade(state, 'd1', 'armor_piercing');
      expect(state.logs[0].message).toBe('Beyaz gizli bir güçlendirme satın aldı.');
      expect(state.logs[0].message).not.toContain('Zırh Delici');
      expect(state.toasts[0].secretForColor).toBe('w');

      state = purchaseUpgrade(state, 'a1', 'double_step');
      expect(state.logs[0].message).toBe('Beyaz gizli bir güçlendirme satın aldı.');
      expect(state.logs[0].message).not.toContain('A1');
      expect(state.logs[0].message).not.toContain('Çift Adım');
      expect(state.toasts[0].secretForColor).toBe('w');
    });
  });

  describe('Knight Fork Detection (FORK!!! Taunt)', () => {
    it('detects a Royal Fork (King + Rook) and includes Gold Mine / Shielded targets', () => {
      // White Knight on b5 jumps to c7 forking Black King (e8) and Black Rook (a8)
      const fen = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
      let state = createInitialGameState({
        fen,
        initialModifiers: {
          a8: [{ id: 's1', type: 'shield', charges: 1, purchasedOnTurn: 1 }],
        },
      });
      state = applyMove(state, 'b5', 'c7');

      expect(state.forkAlert).not.toBeNull();
      expect(state.forkAlert?.knightSquare).toBe('c7');
      expect(state.forkAlert?.color).toBe('w');
      expect(state.forkAlert?.targets.sort()).toEqual(['a8', 'e8']);
      // Turn passed normally to Black (fork detection never alters turn/coins)
      expect(state.turn).toBe('b');

      // Once Black moves out of check (e8 -> d7), White's forkAlert clears
      state = applyMove(state, 'e8', 'd7');
      expect(state.forkAlert).toBeNull();
    });

    it('returns null forkAlert when Knight threatens fewer than 2 enemy pieces', () => {
      const fen = '4k3/8/8/8/8/8/8/1N2K3 w - - 0 1';
      let state = createInitialGameState({ fen });
      state = applyMove(state, 'b1', 'c3');
      expect(state.forkAlert).toBeNull();
    });

    it('detectValuablePieceFork triggers strictly for Knights (both White and Black) attacking 2+ valuable pieces and ignores all non-Knight pieces and 2-pawn attacks', () => {
      // 1) White Knight Royal Fork (King e8 + Rook a8) -> triggers!
      const whiteKnightFork = detectValuablePieceFork(
        'r3k3/2N5/8/8/8/8/8/4K3 b - - 1 1',
        'w',
        'c7',
      );
      expect(whiteKnightFork).not.toBeNull();
      expect(whiteKnightFork?.knightSquare).toBe('c7');
      expect(whiteKnightFork?.color).toBe('w');
      expect(whiteKnightFork?.targets.sort()).toEqual(['a8', 'e8']);

      // 2) Black Knight Fork (White Queen d1 + White Rook h1 via Knight on f2) -> triggers!
      const blackKnightFork = detectValuablePieceFork(
        '4k3/8/8/8/8/8/5n2/K2Q3R w - - 1 1',
        'b',
        'f2',
      );
      expect(blackKnightFork).not.toBeNull();
      expect(blackKnightFork?.color).toBe('b');
      expect(blackKnightFork?.targets.sort()).toEqual(['d1', 'h1']);

      // 3) Non-Knight pieces (Pawn, Bishop, Rook, Queen, King) attacking 2+ valuable pieces -> MUST return null!
      const pawnFork = detectValuablePieceFork(
        '4k3/8/2n1b3/3P4/8/8/8/4K3 b - - 1 1',
        'w',
        'd5',
      );
      expect(pawnFork).toBeNull();

      const queenRoyalFork = detectValuablePieceFork(
        '4k3/8/8/n7/Q7/8/8/4K3 b - - 1 1',
        'w',
        'a4',
      );
      expect(queenRoyalFork).toBeNull();

      const bishopFork = detectValuablePieceFork(
        'r3k2r/8/8/3B4/8/8/8/4K3 b - - 1 1',
        'w',
        'd5',
      );
      expect(bishopFork).toBeNull();

      const rookFork = detectValuablePieceFork(
        '4k3/8/8/n2R2b1/8/8/8/4K3 b - - 1 1',
        'w',
        'd5',
      );
      expect(rookFork).toBeNull();

      const kingFork = detectValuablePieceFork(
        '4k3/8/8/2r1n3/3K4/8/8/8 b - - 1 1',
        'w',
        'd4',
      );
      expect(kingFork).toBeNull();

      // 4) Knight only attacking two Pawns (e5 + g5) is NOT a valuable fork -> null!
      const twoPawnsOnly = detectValuablePieceFork(
        '4k3/8/8/4p1p1/8/5N2/8/4K3 b - - 1 1',
        'w',
        'f3',
      );
      expect(twoPawnsOnly).toBeNull();
    });
  });

  describe('Check Alert & Bishop Laser Detection', () => {
    it('detects direct Bishop check (non-capture) and sets bishopLaserFrom', () => {
      // White Bishop on c4 moves to b5 giving diagonal check to Black King on e8 (h7 pawn avoids K+B vs K draw)
      const fen = '4k3/7p/8/8/2B5/8/8/4K3 w - - 0 1';
      let state = createInitialGameState({ fen });
      state = applyMove(state, 'c4', 'b5');

      expect(state.inCheck).toBe(true);
      expect(state.checkAlert).not.toBeNull();
      expect(state.checkAlert?.kingSquare).toBe('e8');
      expect(state.checkAlert?.checkedColor).toBe('b');
      expect(state.checkAlert?.bishopLaserFrom).toBe('b5');
    });

    it('detects discovered Bishop check when a blocking piece moves off the diagonal', () => {
      // White Bishop on a4, White Knight on c6 blocking diagonal to Black King on e8
      const fen = '4k3/8/2N5/8/B7/8/8/4K3 w - - 0 1';
      let state = createInitialGameState({ fen });
      state = applyMove(state, 'c6', 'd4');

      expect(state.checkAlert).not.toBeNull();
      expect(state.checkAlert?.kingSquare).toBe('e8');
      expect(state.checkAlert?.bishopLaserFrom).toBe('a4');
    });

    it('detects non-Bishop check (Rook) without bishopLaserFrom, and omits checkAlert on checkmate', () => {
      const rookCheckFen = '4k3/8/8/8/8/8/8/R3K3 w - - 0 1';
      let state = createInitialGameState({ fen: rookCheckFen });
      state = applyMove(state, 'a1', 'a8');
      expect(state.checkAlert).not.toBeNull();
      expect(state.checkAlert?.kingSquare).toBe('e8');
      expect(state.checkAlert?.bishopLaserFrom).toBeUndefined();

      // Fool's mate -> checkmate must NOT trigger CHECK!!! checkAlert
      let mateState = createInitialGameState();
      mateState = applyMove(mateState, 'f2', 'f3');
      mateState = applyMove(mateState, 'e7', 'e5');
      mateState = applyMove(mateState, 'g2', 'g4');
      mateState = applyMove(mateState, 'd8', 'h4');
      expect(mateState.gameOver?.reason).toBe('checkmate');
      expect(mateState.gameOver?.checkmatedKingSquare).toBe('e1');
      expect(mateState.checkAlert).toBeNull();
    });
  });

  describe('Down-Promotion Economy Bonuses', () => {
    it('awards +1 (Queen), +4 (Rook), +6 (Knight), +6 (Bishop) Coin on promotion', () => {
      const fen = '7k/P7/8/8/8/8/8/4K3 w - - 0 1';

      const qState = applyMove(createInitialGameState({ fen }), 'a7', 'a8', 'q');
      expect(qState.scores.w).toBe(1);
      expect(new Chess(qState.fen).get('a8')).toEqual({ color: 'w', type: 'q' });

      const rState = applyMove(createInitialGameState({ fen }), 'a7', 'a8', 'r');
      expect(rState.scores.w).toBe(4);
      expect(new Chess(rState.fen).get('a8')).toEqual({ color: 'w', type: 'r' });

      const nState = applyMove(createInitialGameState({ fen }), 'a7', 'a8', 'n');
      expect(nState.scores.w).toBe(6);
      expect(new Chess(nState.fen).get('a8')).toEqual({ color: 'w', type: 'n' });

      const bState = applyMove(createInitialGameState({ fen }), 'a7', 'a8', 'b');
      expect(bState.scores.w).toBe(6);
      expect(new Chess(bState.fen).get('a8')).toEqual({ color: 'w', type: 'b' });
    });

    it('combines capture reward + down-promotion bonus when capturing on promotion square', () => {
      // White pawn on a7 captures Black Rook on b8 (+5) and underpromotes to Knight (+6) = +11 Coin!
      const fen = '1r5k/P7/8/8/8/8/8/4K3 w - - 0 1';
      const state = applyMove(createInitialGameState({ fen }), 'a7', 'b8', 'n');
      expect(state.scores.w).toBe(11);
      expect(state.stats.pointsEarned.w).toBe(11);
    });
  });

  describe('New Market Upgrades: Landmine (2c), Freeze Trap (3c), and Spy/Radar (1c)', () => {
    it('places a secret landmine on an empty own-half square, detonates on enemy non-King, stuns 1 turn, and ignores enemy King', () => {
      let state = createInitialGameState({
        fen: '4k3/8/8/5n2/8/8/4P3/4K3 w - - 0 1',
        startingScores: { w: 4, b: 0 },
      });

      // Cannot place on enemy half (rank 5) or occupied square (e2)
      expect(canApplyUpgrade(state, 'e5', 'landmine').ok).toBe(false);
      expect(canApplyUpgrade(state, 'e2', 'landmine').ok).toBe(false);
      // Can place on empty White half square d4 (rank 4)
      expect(canApplyUpgrade(state, 'd4', 'landmine').ok).toBe(true);

      state = purchaseUpgrade(state, 'd4', 'landmine');
      expect(state.scores.w).toBe(2);
      expect(state.landmines['d4']?.owner).toBe('w');
      // Secret log must not leak square name
      expect(state.logs[0].message.toLowerCase()).not.toContain('d4');

      // White plays a waiting move e2 -> e3
      state = applyMove(state, 'e2', 'e3');
      // Black Knight steps onto White's hidden mine at d4 (f5 -> d4)
      state = applyMove(state, 'f5', 'd4');
      expect(state.landmines['d4']).toBeUndefined(); // mine consumed
      expect(state.effects.some((e) => e.kind === 'mine_explosion' && e.square === 'd4')).toBe(
        true,
      );
      expect(state.frozenByTrap['d4']?.owner).toBe('b');
      expect(state.frozenByTrap['d4']?.turnsRemaining).toBe(1);

      // White makes another move -> Black's turn: Knight on d4 is stunned and cannot move!
      state = applyMove(state, 'e1', 'd1');
      expect(getLegalMovesForSquare(state, 'd4').length).toBe(0);

      // Black moves King instead (e8 -> d8) -> Knight on d4 thaws after Black's turn completes!
      state = applyMove(state, 'e8', 'd8');
      expect(state.frozenByTrap['d4']).toBeUndefined();
      expect(state.effects.some((e) => e.kind === 'ice_thaw' && e.square === 'd4')).toBe(true);

      // Enemy King stepping on a mine must NOT detonate it
      let kingMineState = createInitialGameState({
        fen: '8/p7/8/4k3/8/8/P7/4K3 w - - 0 1',
        startingScores: { w: 2, b: 0 },
      });
      kingMineState = purchaseUpgrade(kingMineState, 'e4', 'landmine');
      kingMineState = applyMove(kingMineState, 'e1', 'd1');
      kingMineState = applyMove(kingMineState, 'e5', 'e4');
      expect(kingMineState.landmines['e4']).toBeDefined();
      expect(kingMineState.frozenByTrap['e4']).toBeUndefined();
    });

    it('freezes an enemy non-King/Queen piece for 1 turn, allows capturing it, and never deadlocks check escapes', () => {
      let state = createInitialGameState({
        fen: '3qk3/8/5n2/8/8/8/8/4K2R w - - 0 1',
        startingScores: { w: 6, b: 0 },
      });

      // Rejects enemy King and Queen; accepts enemy Knight on f6
      expect(canApplyUpgrade(state, 'e8', 'freeze').ok).toBe(false);
      expect(canApplyUpgrade(state, 'd8', 'freeze').ok).toBe(false);
      expect(canApplyUpgrade(state, 'f6', 'freeze').ok).toBe(true);

      state = purchaseUpgrade(state, 'f6', 'freeze');
      expect(state.scores.w).toBe(3);
      expect(state.frozenByTrap['f6']?.owner).toBe('b');
      expect(state.effects.some((e) => e.kind === 'freeze_trap' && e.square === 'f6')).toBe(true);

      // White plays e1 -> f1 -> Black's turn: Knight on f6 is blocked while Queen/King can move
      state = applyMove(state, 'e1', 'f1');
      expect(getLegalMovesForSquare(state, 'f6').length).toBe(0);

      // Black moves Queen instead -> f6 thaws cleanly!
      state = applyMove(state, 'd8', 'd7');
      expect(state.frozenByTrap['f6']).toBeUndefined();

      // Check-safety: if a frozen piece is the ONLY legal escape from check, it MUST be allowed to move
      // Black King on h8, pawns g7/h7, White Rook on a8 delivers check, only Black Rook on c6 can block on c8!
      let checkLockTest = createInitialGameState({
        fen: '7k/6pp/2r5/8/8/8/8/R6K w - - 0 1',
        startingScores: { w: 3, b: 0 },
      });
      checkLockTest = purchaseUpgrade(checkLockTest, 'c6', 'freeze');
      checkLockTest = applyMove(checkLockTest, 'a1', 'a8'); // Check! Only c6->c8 saves Black!
      expect(checkLockTest.inCheck).toBe(true);
      expect(getLegalMovesForSquare(checkLockTest, 'c6').some((m) => m.to === 'c8')).toBe(true);
      checkLockTest = applyMove(checkLockTest, 'c6', 'c8');
      expect(new Chess(checkLockTest.fen).get('c8')).toEqual({ color: 'b', type: 'r' });
    });

    it('scans an enemy piece with Radar (1c) and reveals secret buffs & adjacent enemy mines ONLY to the scanner', () => {
      let state = createInitialGameState({
        fen: '4k3/p7/4n3/8/8/8/P7/4K3 b - - 0 1',
        startingScores: { w: 2, b: 8 },
      });

      // Black secretly buys Shield on Knight (e6) and places hidden landmine on adjacent square d5 (Black half!)
      state = purchaseUpgrade(state, 'e6', 'shield');
      state = purchaseUpgrade(state, 'd5', 'landmine');
      // Black passes turn via e8 -> d8
      state = applyMove(state, 'e8', 'd8');

      // White scans Black Knight on e6 with Radar (1 Coin)
      expect(canApplyUpgrade(state, 'e6', 'radar').ok).toBe(true);
      state = purchaseUpgrade(state, 'e6', 'radar');
      expect(state.scores.w).toBe(1);
      expect(state.effects.some((e) => e.kind === 'radar_scan' && e.square === 'e6')).toBe(true);
      // White's radarReveals includes e6 (Shield) AND adjacent Black landmine d5
      expect(state.radarReveals.w.squares).toContain('e6');
      expect(state.radarReveals.w.mines).toContain('d5');
      // Black's radarReveals stays empty
      expect(state.radarReveals.b.squares).toHaveLength(0);
      expect(state.radarReveals.b.mines).toHaveLength(0);

      // When scanned Black Knight moves (e6 -> f4), White's radar tracking relocates e6 -> f4!
      state = applyMove(state, 'e1', 'd1');
      state = applyMove(state, 'e6', 'f4');
      expect(state.radarReveals.w.squares).toContain('f4');
      expect(state.radarReveals.w.squares).not.toContain('e6');
    });

    it('places a bluff decoyGoldMine (1c) ONLY on a friendly pawn, exposes it via Radar, and yields +0 Coin with SAHTE! when raided', () => {
      let state = createInitialGameState({
        fen: '4k3/p7/5n2/8/4P3/8/8/4K3 w - - 0 1',
        startingScores: { w: 6, b: 2 },
      });

      // Empty squares, enemy pieces, and non-pawns MUST be rejected (identical to real gold_mine!)
      expect(canApplyUpgrade(state, 'd4', 'decoyGoldMine').ok).toBe(false);
      expect(canApplyUpgrade(state, 'e1', 'decoyGoldMine').ok).toBe(false);
      expect(canApplyUpgrade(state, 'a7', 'decoyGoldMine').ok).toBe(false);
      // Friendly pawn on e4 IS eligible
      expect(canApplyUpgrade(state, 'e4', 'decoyGoldMine').ok).toBe(true);

      // White transforms e4 pawn into a Decoy Gold Mine (1 Coin)
      state = purchaseUpgrade(state, 'e4', 'decoyGoldMine');
      expect(state.scores.w).toBe(5);
      expect(state.decoyGoldMines['e4']?.owner).toBe('w');
      expect(state.decoyGoldMines['e4']?.fakeStoredCoins).toBe(0);
      // Immobile and cannot receive Shield (identical to real gold_mine)
      expect(getLegalMovesForSquare(state, 'e4').length).toBe(0);
      expect(canApplyUpgrade(state, 'e4', 'shield').ok).toBe(false);
      expect(canApplyUpgrade(state, 'e4', 'gold_mine').ok).toBe(false);

      // White plays e1 -> d1 -> Black's turn
      state = applyMove(state, 'e1', 'd1');

      // Black uses Radar (1 Coin) on White's decoy pawn e4 -> detects it as fake!
      expect(canApplyUpgrade(state, 'e4', 'radar').ok).toBe(true);
      state = purchaseUpgrade(state, 'e4', 'radar');
      expect(state.scores.b).toBe(1);
      expect(state.radarReveals.b.decoys).toContain('e4');
      expect(state.radarReveals.w.decoys).not.toContain('e4');

      // Black Knight raids e4 (f6 -> e4) -> +0 Coin (NOT +1 pawn!), decoy removed, "SAHTE!" emitted!
      state = applyMove(state, 'f6', 'e4');
      expect(state.scores.b).toBe(1); // Zero Coin gained!
      expect(state.decoyGoldMines['e4']).toBeUndefined();
      expect(state.radarReveals.b.decoys).not.toContain('e4');
      expect(
        state.effects.some(
          (e) => e.kind === 'decoy_triggered' && e.square === 'e4' && e.label === 'SAHTE!',
        ),
      ).toBe(true);
    });

    it('strictly forbids placing decoyGoldMine or gold_mine on any pawn that already has a mine (and excludes it from eligible highlights)', () => {
      let state = createInitialGameState({
        fen: '4k3/p7/8/8/8/8/PPP5/4K3 w - - 0 1',
        startingScores: { w: 5, b: 0 },
      });

      // Place real gold_mine on a2
      state = purchaseUpgrade(state, 'a2', 'gold_mine');
      // Place decoyGoldMine on b2
      state = purchaseUpgrade(state, 'b2', 'decoyGoldMine');

      // Neither gold_mine nor decoyGoldMine may be placed on a2 or b2; only c2 remains eligible!
      expect(canApplyUpgrade(state, 'a2', 'gold_mine').ok).toBe(false);
      expect(canApplyUpgrade(state, 'a2', 'decoyGoldMine').ok).toBe(false);
      expect(canApplyUpgrade(state, 'b2', 'decoyGoldMine').ok).toBe(false);
      expect(canApplyUpgrade(state, 'b2', 'gold_mine').ok).toBe(false);
      expect(canApplyUpgrade(state, 'c2', 'gold_mine').ok).toBe(true);
      expect(canApplyUpgrade(state, 'c2', 'decoyGoldMine').ok).toBe(true);

      expect(getEligibleSquaresForUpgrade(state, 'decoyGoldMine')).toEqual(['c2']);
      expect(getEligibleSquaresForUpgrade(state, 'gold_mine')).toEqual(['c2']);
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

    it('detects all draw reasons with exact retro drawReason labels ending in "..." (PAT, YETERSİZ TAŞ, 3 HAMLE TEKRARI, 50 HAMLE, BERABERE)', () => {
      // 1) Stalemate -> PAT...
      // Black King trapped on h8; White Queen moves f7->g6 leaving Black no legal moves and not in check!
      let stalemate = createInitialGameState({
        fen: '7k/5Q2/5K2/8/8/8/8/8 w - - 0 1',
      });
      stalemate = applyMove(stalemate, 'f7', 'g6');
      expect(stalemate.gameOver?.reason).toBe('stalemate');
      expect(stalemate.gameOver?.winner).toBeNull();
      expect(stalemate.gameOver?.drawReason).toBe('PAT...');

      // 2) Insufficient Material -> YETERSİZ TAŞ...
      // White King captures Black's last Rook leaving K vs K!
      let insuff = createInitialGameState({
        fen: '7k/8/8/8/8/8/4r3/4K3 w - - 0 1',
      });
      insuff = applyMove(insuff, 'e1', 'e2');
      expect(insuff.gameOver?.reason).toBe('draw_insufficient');
      expect(insuff.gameOver?.winner).toBeNull();
      expect(insuff.gameOver?.drawReason).toBe('YETERSİZ TAŞ...');

      // 3) Threefold Repetition -> 3 HAMLE TEKRARI...
      let rep = createInitialGameState();
      // Cycle 1: Nf3 Nf6 Ng1 Ng8 (position count = 2)
      rep = applyMove(rep, 'g1', 'f3');
      rep = applyMove(rep, 'g8', 'f6');
      rep = applyMove(rep, 'f3', 'g1');
      rep = applyMove(rep, 'f6', 'g8');
      expect(rep.gameOver).toBeNull();
      // Cycle 2: Nf3 Nf6 Ng1 Ng8 (position count = 3 -> Threefold Repetition!)
      rep = applyMove(rep, 'g1', 'f3');
      rep = applyMove(rep, 'g8', 'f6');
      rep = applyMove(rep, 'f3', 'g1');
      rep = applyMove(rep, 'f6', 'g8');
      expect(rep.gameOver?.reason).toBe('draw_threefold');
      expect(rep.gameOver?.winner).toBeNull();
      expect(rep.gameOver?.drawReason).toBe('3 HAMLE TEKRARI...');

      // 4) Fifty-Move Rule -> 50 HAMLE... (halfmove clock = 99 -> 100 after quiet move)
      let fifty = createInitialGameState({
        fen: '4k2r/8/8/8/8/8/8/4K2R w - - 99 60',
      });
      fifty = applyMove(fifty, 'h1', 'g1');
      expect(fifty.gameOver?.reason).toBe('draw_fifty_move');
      expect(fifty.gameOver?.winner).toBeNull();
      expect(fifty.gameOver?.drawReason).toBe('50 HAMLE...');

      // 5) Fallback generic draw label -> BERABERE...
      expect(getDrawReasonLabel('draw')).toBe('BERABERE...');

      // 6) Mutual draw via ACCEPT_DRAW reducer action -> ANLAŞMALI BERABERE...
      const mutualStart = createInitialGameState();
      const mutualEnd = gameReducer(mutualStart, { type: 'ACCEPT_DRAW', offeredBy: 'w' });
      expect(mutualEnd.gameOver?.reason).toBe('draw_mutual');
      expect(mutualEnd.gameOver?.winner).toBeNull();
      expect(mutualEnd.gameOver?.drawReason).toBe('ANLAŞMALI BERABERE...');
    });
  });
});
