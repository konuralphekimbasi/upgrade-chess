import { describe, expect, it } from 'vitest';
import {
  applyMove,
  createInitialGameState,
  purchaseUpgrade,
} from '../../logic/upgradeEngine';
import {
  buildBotVisibleView,
  chooseBotAction,
  chooseEasyBotAction,
  getBotThinkDelayMs,
} from '../botAI';

describe('Bot AI Foundation & BOT: KOLAY (Step 1/4)', () => {
  it('enforces fair-play visibility: strips unrevealed enemy shield, armor_piercing, landmine, and decoyGoldMine', () => {
    let state = createInitialGameState({
      fen: '4k3/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1',
      startingScores: { w: 12, b: 0 },
    });

    // White secretly equips Shield, Armor Piercing, Landmine, real Gold Mine, and Decoy Gold Mine
    state = purchaseUpgrade(state, 'd1', 'shield');
    state = purchaseUpgrade(state, 'b1', 'armor_piercing');
    state = purchaseUpgrade(state, 'e4', 'landmine');
    state = purchaseUpgrade(state, 'a2', 'gold_mine');
    state = purchaseUpgrade(state, 'b2', 'decoyGoldMine');
    state = applyMove(state, 'e2', 'e3'); // pass turn to Black

    const view = buildBotVisibleView(state, 'b');

    // Hidden enemy buffs and landmines MUST NOT leak into BotVisibleView
    expect(view.radarRevealedEnemyModifiers['d1']).toBeUndefined();
    expect(view.radarRevealedEnemyModifiers['b1']).toBeUndefined();
    expect(view.radarRevealedEnemyLandmines).toHaveLength(0);
    expect(view.radarRevealedEnemyDecoys).toHaveLength(0);

    // Real Gold Mine (a2) and unrevealed Decoy Gold Mine (b2) appear identically as public mines
    expect(view.enemyPublicGoldMines).toContain('a2');
    expect(view.enemyPublicGoldMines).toContain('b2');
  });

  it('filters frozen and landmine-stunned bot pieces out of legalMoves', () => {
    let state = createInitialGameState({
      fen: '4k3/8/5n2/8/4P3/8/P7/4K3 w - - 0 1',
      startingScores: { w: 5, b: 0 },
    });

    // White freezes Black Knight on f6 and passes turn
    state = purchaseUpgrade(state, 'f6', 'freeze');
    state = applyMove(state, 'e1', 'd1');

    const view = buildBotVisibleView(state, 'b');
    expect(view.legalMoves.some((m) => m.from === 'f6')).toBe(false);
    expect(view.legalMoves.some((m) => m.from === 'e8')).toBe(true);
  });

  it('produces natural thinking delays strictly within 650ms – 1150ms', () => {
    expect(getBotThinkDelayMs('bot-easy', () => 0)).toBe(650);
    expect(getBotThinkDelayMs('bot-easy', () => 0.999999)).toBe(1150);
    for (let i = 0; i < 30; i++) {
      const ms = getBotThinkDelayMs('bot-easy');
      expect(ms).toBeGreaterThanOrEqual(650);
      expect(ms).toBeLessThanOrEqual(1150);
    }
  });

  it('returns null in 2p mode and never runs bot logic on White turn', () => {
    const startWhite = createInitialGameState();
    expect(chooseBotAction(startWhite, '2p')).toBeNull();
    expect(chooseBotAction(startWhite, 'bot-easy')).toBeNull();

    const blackTurn = applyMove(startWhite, 'e2', 'e4');
    expect(chooseBotAction(blackTurn, '2p')).toBeNull();
    expect(chooseBotAction(blackTurn, 'bot-easy')).not.toBeNull();
  });

  it('BOT: KOLAY chooses ~30% simple captures and ~70% random moves, and only occasionally buys gold_mine (never decoy/radar/shield/freeze)', () => {
    const state = createInitialGameState({
      fen: '4k3/ppp5/8/3q4/4P3/8/8/4K3 b - - 0 1',
      startingScores: { w: 0, b: 10 },
    });
    const view = buildBotVisibleView(state, 'b');

    // Low roll (< 0.22) with coins -> buys gold_mine (1c) ONLY on an eligible own pawn
    const marketAction = chooseEasyBotAction(view, {
      alreadyBoughtThisTurn: false,
      rng: () => 0.1,
    });
    expect(marketAction?.type).toBe('BUY_UPGRADE');
    if (marketAction?.type === 'BUY_UPGRADE') {
      expect(marketAction.upgradeType).toBe('gold_mine');
      expect(['a7', 'b7', 'c7']).toContain(marketAction.square);
    }

    // Never buys a second upgrade in the same turn; low capture roll (< 0.30) picks capture (Qxe4)
    const captureAction = chooseEasyBotAction(view, {
      alreadyBoughtThisTurn: true,
      rng: () => 0.15,
    });
    expect(captureAction).toEqual({
      type: 'MAKE_MOVE',
      from: 'd5',
      to: 'e4',
    });

    // High roll (>= 0.30) picks from all legal moves (70% random branch)
    const randomAction = chooseEasyBotAction(view, {
      alreadyBoughtThisTurn: true,
      rng: () => 0.99,
    });
    expect(randomAction?.type).toBe('MAKE_MOVE');

    // Sample 200 decisions: NEVER buys shield, freeze, radar, decoyGoldMine, landmine, double_step, or armor_piercing
    let boughtCount = 0;
    for (let i = 0; i < 200; i++) {
      const act = chooseEasyBotAction(view, { alreadyBoughtThisTurn: false });
      if (act?.type === 'BUY_UPGRADE') {
        expect(act.upgradeType).toBe('gold_mine');
        boughtCount += 1;
      }
    }
    expect(boughtCount).toBeGreaterThan(10);
    expect(boughtCount).toBeLessThan(95);
  });
});
