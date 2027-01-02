import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  applyMove,
  createInitialGameState,
  purchaseUpgrade,
} from '../../logic/upgradeEngine';
import {
  buildBotVisibleView,
  chooseBotAction,
  chooseBotActionAsync,
  chooseEasyBotAction,
  chooseHardBotAction,
  chooseMediumBotAction,
  computeEmergencyReserve,
  createInitialBotMemory,
  evaluateMarketCandidates,
  evaluatePositionHard,
  getBotThinkDelayMs,
  selectBestStockfishCandidate,
  selectOpeningBookMove,
} from '../botAI';
import { parseStockfishInfoLine, type StockfishCandidate } from '../stockfishEngine';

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

describe('BOT: ORTA (2-Ply Minimax + Tactical Market — Step 2/4)', () => {
  it('spots immediate 1-move checkmate via 2-ply Minimax', () => {
    // Black Rook on a2 delivers immediate back-rank checkmate Ra1#
    const state = createInitialGameState({
      fen: '6k1/5ppp/8/8/8/8/r4PPP/6K1 b - - 0 1',
      startingScores: { w: 0, b: 0 },
    });

    const action = chooseBotAction(state, 'bot-medium', { rng: () => 0.5 });
    expect(action).toEqual({
      type: 'MAKE_MOVE',
      from: 'a2',
      to: 'a1',
    });
  });

  it('captures undefended high-value pieces and refuses to hang its own Queen', () => {
    // Black Queen on d5 can either take a FREE White Rook on h5 or a DEFENDED White Pawn on d4 (guarded by e3 pawn!)
    const state = createInitialGameState({
      fen: '4k3/8/8/3q3R/3P4/4P3/8/4K3 b - - 0 1',
      startingScores: { w: 0, b: 0 },
    });

    const action = chooseBotAction(state, 'bot-medium', { rng: () => 0.5 });
    expect(action).toEqual({
      type: 'MAKE_MOVE',
      from: 'd5',
      to: 'h5',
    });
  });

  it('executes HEROIC MOVE! rescue by buying armor_piercing (2c) when facing shielded checkmateDanger', () => {
    // White Rook on a7 (with Shield!) moves a7->a8 checking Black King on h8 (trapped by g7/h7).
    // Black Rook on a2 can capture a8; bouncing off Shield puts Black into checkmateDanger!
    let state = createInitialGameState({
      fen: '7k/R5pp/8/8/8/8/r7/7K w - - 0 1',
      startingScores: { w: 5, b: 2 },
    });
    state = purchaseUpgrade(state, 'a7', 'shield');
    state = applyMove(state, 'a7', 'a8'); // Shielded Rook checks Black King!
    state = applyMove(state, 'a2', 'a8'); // Black tries to capture -> bounces off Shield -> checkmateDanger!

    expect(state.checkmateDanger?.defenderColor).toBe('b');
    expect(state.checkmateDanger?.targetSquare).toBe('a8');

    // Step 1: BOT: ORTA buys armor_piercing (2c) for its Rook on a2!
    const buyAction = chooseBotAction(state, 'bot-medium', { alreadyBoughtThisTurn: false });
    expect(buyAction).toEqual({
      type: 'BUY_UPGRADE',
      upgradeType: 'armor_piercing',
      square: 'a2',
    });

    // Step 2: After buying armor_piercing, BOT: ORTA immediately strikes a8 -> HEROIC MOVE!
    state = purchaseUpgrade(state, 'a2', 'armor_piercing');
    const rescueMove = chooseBotAction(state, 'bot-medium', { alreadyBoughtThisTurn: true });
    expect(rescueMove).toEqual({
      type: 'MAKE_MOVE',
      from: 'a2',
      to: 'a8',
    });

    state = applyMove(state, 'a2', 'a8');
    expect(state.heroicMoveAlert?.color).toBe('b');
    expect(state.gameOver).toBeNull();
  });

  it('buys shield (5c) for a critical piece, freezes active enemy pieces (3c), plants landmines (2c), and builds real/decoy mines (1c)', () => {
    // 1) Shield (5c) on threatened Black Queen
    const shieldState = createInitialGameState({
      fen: '4k3/pppppppp/8/3q4/8/8/PPPPPPPP/3RK2R b - - 0 1',
      startingScores: { w: 0, b: 5 },
    });
    const shieldAct = chooseMediumBotAction(buildBotVisibleView(shieldState, 'b'), {
      rng: () => 0.1,
    });
    expect(shieldAct).toEqual({
      type: 'BUY_UPGRADE',
      upgradeType: 'shield',
      square: 'd5',
    });

    // 2) Freeze (3c) on an active enemy Rook when bot has 3 coins
    const freezeState = createInitialGameState({
      fen: '4k3/pppppppp/8/8/3R4/8/PPPPPPPP/4K3 b - - 0 1',
      startingScores: { w: 0, b: 3 },
    });
    const freezeAct = chooseMediumBotAction(buildBotVisibleView(freezeState, 'b'), {
      rng: () => 0.2,
    });
    expect(freezeAct).toEqual({
      type: 'BUY_UPGRADE',
      upgradeType: 'freeze',
      square: 'd4',
    });

    // 3) Landmine (2c) on an enemy entry corridor in Black's half when bot has 2 coins
    const mineState = createInitialGameState({
      fen: '4k3/pppppppp/8/8/2B5/8/PPPPPPPP/4K3 b - - 0 1',
      startingScores: { w: 0, b: 2 },
    });
    const mineAct = chooseMediumBotAction(buildBotVisibleView(mineState, 'b'), {
      rng: () => 0.2,
    });
    expect(mineAct?.type).toBe('BUY_UPGRADE');
    if (mineAct?.type === 'BUY_UPGRADE') {
      expect(mineAct.upgradeType).toBe('landmine');
      expect(Number(mineAct.square[1])).toBeGreaterThanOrEqual(5);
    }

    // 4) Gold Mine / Decoy Gold Mine (1c) on a safe unmined pawn when bot has 1 coin
    const goldState = createInitialGameState({
      fen: '4k3/pppppppp/8/8/8/8/PPPPPPPP/4K3 b - - 0 1',
      startingScores: { w: 0, b: 1 },
    });
    const realMineAct = chooseMediumBotAction(buildBotVisibleView(goldState, 'b'), {
      rng: () => 0.4,
    });
    expect(realMineAct?.type).toBe('BUY_UPGRADE');
    if (realMineAct?.type === 'BUY_UPGRADE') {
      expect(realMineAct.upgradeType).toBe('gold_mine');
    }

    const decoyAct = chooseMediumBotAction(buildBotVisibleView(goldState, 'b'), {
      rng: () => 0.1,
    });
    expect(decoyAct?.type).toBe('BUY_UPGRADE');
    if (decoyAct?.type === 'BUY_UPGRADE') {
      expect(decoyAct.upgradeType).toBe('decoyGoldMine');
    }
  });
});

describe('BOT: ZOR (3-Ply Alpha-Beta Minimax + PST + Radar Memory — Step 3/4)', () => {
  it('finds a forced 2-move checkmate (mate in 3 plies) via 3-ply Alpha-Beta Minimax', () => {
    // Black Queen on h4 + Rook on a2 vs White King boxed on g1 with pawns f2,g2,h2:
    // Wait: Queen on c5 + Rook on a2 -> 1...Rxa1+ or simpler:
    // Black Queen on b4, Black Rook on a2, White King on h1, pawns g2/h2:
    // 1...Qb1+ forces 2. Rxb1 (none) -> better: White has Rook on e1:
    // 1...Ra1! 2. Rxa1 (or Qc1) -> clean forced 2-move mate:
    // White King h1, pawns g2/h2, White Rook f1; Black Queen b6, Black Rook e2 -> 1...Qg1+ 2. Rxg1 Nf2# (or 1...Rxg2 2. Kxg2...)
    // Super clean 2-move forced mate: White King h1, pawns f2/g2/h2, Rook c1; Black Rook e1+ forces 2. Rxe1 and then Black Rook d1 -> 2...Rxe1#!
    const state = createInitialGameState({
      fen: '6k1/5ppp/8/8/8/8/5PPP/2R1r1K1 b - - 0 1', // 1...Rxc1# is mate in 1; let's test true mate-in-2 (3 plies):
      startingScores: { w: 0, b: 0 },
    });
    // True mate-in-2: Black Rooks on e2 & d8, White King g1, White Rook c1, pawns f2/g2/h2:
    // 1...Re1+ 2. Rxe1 (forced) Rxe1#? No, d8 Rook isn't on e-file! Put Black Rooks on e2 & e8:
    // 1...Re1+! -> only legal reply is 2. Rxe1 -> 2...Rxe1#!
    const mateIn2State = createInitialGameState({
      fen: '4r1k1/5ppp/8/8/8/8/4rPPP/2R3K1 b - - 0 1',
      startingScores: { w: 0, b: 0 },
    });
    const memory = createInitialBotMemory();
    const action = chooseBotAction(mateIn2State, 'bot-hard', {
      memory,
      rng: () => 0.5,
    });
    expect(action).toEqual({
      type: 'MAKE_MOVE',
      from: 'e2',
      to: 'e1',
    });
    expect(state.turn).toBe('b');
  });

  it('scans an unscanned enemy mine with Radar (1c), remembers if it is a Decoy, and refuses to raid the fake mine', () => {
    // White has a decoyGoldMine pawn on d4 (temptingly undefended!) and a real free pawn on a4
    let state = createInitialGameState({
      fen: '4k3/7p/8/3q4/3P4/8/7P/4K3 w - - 0 1',
      startingScores: { w: 2, b: 1 },
    });
    state = purchaseUpgrade(state, 'd4', 'decoyGoldMine');
    state = applyMove(state, 'e1', 'd1'); // pass to Black (1 Coin)

    const memory = createInitialBotMemory();

    // Step 1: BOT: ZOR spots unscanned enemy mine on d4 -> uses Radar (1c) to inspect it first!
    const scanAction = chooseBotAction(state, 'bot-hard', {
      alreadyBoughtThisTurn: false,
      memory,
      rng: () => 0.5,
    });
    expect(scanAction).toEqual({
      type: 'BUY_UPGRADE',
      upgradeType: 'radar',
      square: 'd4',
    });

    // Execute Radar scan -> engine reveals d4 as decoyGoldMine!
    state = purchaseUpgrade(state, 'd4', 'radar');
    const moveAction = chooseBotAction(state, 'bot-hard', {
      alreadyBoughtThisTurn: true,
      memory,
      rng: () => 0.5,
    });

    // Bot memory now knows d4 is a FAKE decoy -> MUST NOT raid d4!
    expect(memory.knownFakeEnemyDecoys.has('d4')).toBe(true);
    expect(moveAction?.type).toBe('MAKE_MOVE');
    if (moveAction?.type === 'MAKE_MOVE') {
      expect(moveAction.to).not.toBe('d4');
    }
  });

  it('uses Radar memory to raid a confirmed REAL enemy Gold Mine and buys armor_piercing (2c) against a Radar-revealed Shielded Queen', () => {
    // 1) Confirmed REAL enemy Gold Mine on d4 -> Radar confirms NOT a decoy -> Bot raids d4!
    let realMineState = createInitialGameState({
      fen: '4k3/7p/8/3q4/3P4/8/7P/4K3 w - - 0 1',
      startingScores: { w: 2, b: 1 },
    });
    realMineState = purchaseUpgrade(realMineState, 'd4', 'gold_mine');
    realMineState = applyMove(realMineState, 'e1', 'd1');
    realMineState = purchaseUpgrade(realMineState, 'd4', 'radar');

    const memory = createInitialBotMemory();
    const raidMove = chooseBotAction(realMineState, 'bot-hard', {
      alreadyBoughtThisTurn: true,
      memory,
      rng: () => 0.5,
    });
    expect(memory.knownRealEnemyGoldMines.has('d4')).toBe(true);
    expect(raidMove).toEqual({
      type: 'MAKE_MOVE',
      from: 'd5',
      to: 'd4',
    });

    // 2) Radar-revealed Shielded White Queen on d4 -> Bot has 2 Coin -> buys armor_piercing (2c) for its Rook on d8!
    let shieldedQueenState = createInitialGameState({
      fen: '3rk3/7p/8/8/3Q4/8/7P/4K3 w - - 0 1',
      startingScores: { w: 5, b: 3 },
    });
    shieldedQueenState = purchaseUpgrade(shieldedQueenState, 'd4', 'shield');
    shieldedQueenState = applyMove(shieldedQueenState, 'e1', 'f1');
    shieldedQueenState = purchaseUpgrade(shieldedQueenState, 'd4', 'radar'); // Black Radar reveals White Queen Shield!

    const apMemory = createInitialBotMemory();
    const apBuy = chooseHardBotAction(buildBotVisibleView(shieldedQueenState, 'b'), {
      alreadyBoughtThisTurn: false,
      memory: apMemory,
      rng: () => 0.5,
    });
    expect(apMemory.knownEnemyShields.has('d4')).toBe(true);
    expect(apBuy).toEqual({
      type: 'BUY_UPGRADE',
      upgradeType: 'armor_piercing',
      square: 'd8',
    });
  });

  it('places landmine (2c) directly on enemy attack lanes in bot half', () => {
    // White Bishop on c4 attacks d5, e6, f7 (Black half!)
    const state = createInitialGameState({
      fen: '4k3/pppppppp/8/8/2B5/8/PPPPPPPP/4K3 b - - 0 1',
      startingScores: { w: 0, b: 2 },
    });
    const memory = createInitialBotMemory();
    const mineAction = chooseHardBotAction(buildBotVisibleView(state, 'b'), {
      alreadyBoughtThisTurn: false,
      memory,
      rng: () => 0.1,
    });
    expect(mineAction?.type).toBe('BUY_UPGRADE');
    if (mineAction?.type === 'BUY_UPGRADE') {
      expect(mineAction.upgradeType).toBe('landmine');
      // Must target an empty square on White's attack lane in Black's half (ranks 5-6)
      expect(['b5', 'd5', 'e6']).toContain(mineAction.square);
    }
  });
});

describe('BOT: EKSTRA ZOR (Hybrid Stockfish MultiPV=5 + Fair-Play Reranker — Step 4/4)', () => {
  it('parses Stockfish MultiPV UCI info lines (centipawn, mate, and promotions)', () => {
    const cpLine =
      'info depth 14 seldepth 19 multipv 2 score cp 68 nodes 12345 pv g8f6 d2d4 d7d5';
    const cpParsed = parseStockfishInfoLine(cpLine);
    expect(cpParsed).toEqual({
      uci: 'g8f6',
      from: 'g8',
      to: 'f6',
      scoreCp: 68,
      depth: 14,
      multipv: 2,
    });

    const mateLine = 'info depth 10 multipv 1 score mate 2 pv e2e1 c1e1 e8e1';
    const mateParsed = parseStockfishInfoLine(mateLine);
    expect(mateParsed?.mateIn).toBe(2);
    expect(mateParsed?.scoreCp).toBe(99800);
    expect(mateParsed?.from).toBe('e2');
    expect(mateParsed?.to).toBe('e1');

    const promoLine = 'info depth 11 multipv 1 score cp 850 pv a2a1q';
    const promoParsed = parseStockfishInfoLine(promoLine);
    expect(promoParsed?.promotion).toBe('q');
  });

  it('filters frozen/illegal Stockfish candidates and avoids Radar-known decoyGoldMine while boosting confirmed real gold_mine raids', () => {
    // Black Knight on f6 is FROZEN! Black Queen on d5 can raid fake decoy on d4 OR real mine on f3 OR play safe d5->e6.
    let state = createInitialGameState({
      fen: '4k3/7p/5n2/3q4/3P4/5P2/8/4K3 w - - 0 1',
      startingScores: { w: 5, b: 2 },
    });
    state = purchaseUpgrade(state, 'd4', 'decoyGoldMine');
    state = purchaseUpgrade(state, 'f3', 'gold_mine');
    state = purchaseUpgrade(state, 'f6', 'freeze'); // freezes Black Knight f6!
    state = applyMove(state, 'e1', 'd1');
    // Black scans both d4 (FAKE decoy!) and f3 (REAL gold_mine!) with Radar
    state = purchaseUpgrade(state, 'd4', 'radar');
    state = purchaseUpgrade(state, 'f3', 'radar');

    const view = buildBotVisibleView(state, 'b');
    const memory = createInitialBotMemory();

    // Sync via chooseBotActionAsync with mocked MultiPV=5 candidates:
    // #1: f6->e4 (+300cp) -> MUST BE REJECTED because f6 is frozen!
    // #2: d5->d4 (+120cp) -> MUST BE PENALIZED (-450cp) because Radar exposed d4 as decoyGoldMine!
    // #3: d5->f3 (+40cp)  -> BOOSTED (+165cp) because Radar confirmed f3 is a REAL gold_mine!
    // #4: d5->e6 (+90cp)  -> solid normal move (+90cp < 40+165 = 205cp)
    const mockTopMoves: StockfishCandidate[] = [
      { uci: 'f6e4', from: 'f6', to: 'e4', scoreCp: 300, depth: 12, multipv: 1 },
      { uci: 'd5d4', from: 'd5', to: 'd4', scoreCp: 120, depth: 12, multipv: 2 },
      { uci: 'd5e6', from: 'd5', to: 'e6', scoreCp: 90, depth: 12, multipv: 3 },
      { uci: 'd5f3', from: 'd5', to: 'f3', scoreCp: 40, depth: 12, multipv: 4 },
    ];

    // Manually sync memory from view
    memory.scannedEnemySquares.add('d4');
    memory.scannedEnemySquares.add('f3');
    memory.knownFakeEnemyDecoys.add('d4');
    memory.knownRealEnemyGoldMines.add('f3');

    const chosen = selectBestStockfishCandidate(view, mockTopMoves, memory);
    expect(chosen).toEqual({
      type: 'MAKE_MOVE',
      from: 'd5',
      to: 'f3',
    });
  });

  it('safely falls back to BOT: ZOR (3-ply Minimax) when Stockfish worker returns empty or throws', async () => {
    // Forced 2-move checkmate position (Re2->e1+ then Rxe1#)
    const mateIn2State = createInitialGameState({
      fen: '4r1k1/5ppp/8/8/8/8/4rPPP/2R3K1 b - - 0 1',
      startingScores: { w: 0, b: 0 },
    });

    // Case 1: Worker times out / unavailable -> returns []
    const fallbackEmpty = await chooseBotActionAsync(mateIn2State, 'bot-extra-hard', {
      alreadyBoughtThisTurn: true,
      topMovesProvider: async () => [],
      rng: () => 0.5,
    });
    expect(fallbackEmpty).toEqual({
      type: 'MAKE_MOVE',
      from: 'e2',
      to: 'e1',
    });

    // Case 2: Worker throws error -> still cleanly falls back to BOT: ZOR!
    const fallbackError = await chooseBotActionAsync(mateIn2State, 'bot-extra-hard', {
      alreadyBoughtThisTurn: true,
      topMovesProvider: async () => {
        throw new Error('Worker blocked');
      },
      rng: () => 0.5,
    });
    expect(fallbackError).toEqual({
      type: 'MAKE_MOVE',
      from: 'e2',
      to: 'e1',
    });
  });

  it('supports White Bot (botColor: "w") when the human chooses Black: plays opening move and enforces fair-play visibility', async () => {
    // 1) White Bot plays legal opening move on turn 1 when player chooses Black
    const initial = createInitialGameState();
    const whiteOpening = chooseBotAction(initial, 'bot-medium', {
      botColor: 'w',
      rng: () => 0.5,
    });
    expect(whiteOpening?.type).toBe('MAKE_MOVE');

    // 2) White Bot fair-play: strips unrevealed Black hidden shield, landmine, and decoyGoldMine
    let state = createInitialGameState({
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b - - 0 1',
      startingScores: { w: 2, b: 12 },
    });
    state = purchaseUpgrade(state, 'd8', 'shield');
    state = purchaseUpgrade(state, 'e5', 'landmine');
    state = purchaseUpgrade(state, 'a7', 'decoyGoldMine');
    state = applyMove(state, 'e7', 'e6'); // pass to White Bot

    const whiteView = buildBotVisibleView(state, 'w');
    expect(whiteView.botColor).toBe('w');
    expect(whiteView.radarRevealedEnemyModifiers['d8']).toBeUndefined();
    expect(whiteView.radarRevealedEnemyLandmines).toHaveLength(0);
    expect(whiteView.radarRevealedEnemyDecoys).toHaveLength(0);
    expect(whiteView.enemyPublicGoldMines).toContain('a7');

    // 3) White Bot in BOT: EKSTRA ZOR also works with botColor: 'w'
    const asyncWhiteAction = await chooseBotActionAsync(state, 'bot-extra-hard', {
      botColor: 'w',
      alreadyBoughtThisTurn: true,
      topMovesProvider: async () => [],
      rng: () => 0.5,
    });
    expect(asyncWhiteAction?.type).toBe('MAKE_MOVE');
  });
});

describe('Bot Color Symmetry, Emergency Reserve & Utility Market Intelligence', () => {
  it('evaluates mirror-symmetric White and Black positions with exact equal PST scores and plays active White opening moves', () => {
    // Mirror pair: White pawn e4 + Knight f3 vs Black pawn e5 + Knight f6
    const whiteAdvantageFen = 'rnbqkbnr/pppppppp/8/8/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1';
    const blackAdvantageFen = 'rnbqkb1r/pppp1ppp/5n2/4p3/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1';

    const whiteScore = evaluatePositionHard(new Chess(whiteAdvantageFen), 'w');
    const blackScore = evaluatePositionHard(new Chess(blackAdvantageFen), 'b');
    expect(whiteScore).toBeGreaterThan(0);
    expect(whiteScore).toBe(blackScore);

    // White Bot on turn 1 plays an active opening move (e4, d4, Nf3, Nc3, or c4)
    const startState = createInitialGameState();
    const mediumOpening = chooseBotAction(startState, 'bot-medium', {
      botColor: 'w',
      rng: () => 0.5,
    });
    const hardOpening = chooseBotAction(startState, 'bot-hard', {
      botColor: 'w',
      rng: () => 0.5,
    });
    expect(mediumOpening?.type).toBe('MAKE_MOVE');
    expect(hardOpening?.type).toBe('MAKE_MOVE');
    if (hardOpening?.type === 'MAKE_MOVE') {
      expect(['e4', 'd4', 'f3', 'c3', 'c4']).toContain(hardOpening.to);
    }
  });

  it('does NOT waste shield (5c) or freeze (3c) on passive back-rank opening pieces in turns 1-3', () => {
    // Standard opening board on Turn 1, White Bot given 5c: all pieces passive on back rank -> MUST NOT waste shield or freeze!
    const earlyWhite = createInitialGameState({
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      startingScores: { w: 5, b: 0 },
    });
    const view = buildBotVisibleView(earlyWhite, 'w');
    const options = evaluateMarketCandidates(
      view,
      new Chess(view.fen),
      view.legalMoves,
      createInitialBotMemory(),
      'hard',
    );
    expect(options.some((o) => o.upgradeType === 'shield')).toBe(false);
    expect(options.some((o) => o.upgradeType === 'freeze')).toBe(false);
  });

  it('places White Bot landmine strictly on White half (rank <= 4) guarding enemy corridors', () => {
    // Black Bishop on c5 attacks b4, d4, e3 in White's half!
    const state = createInitialGameState({
      fen: '4k3/pppppppp/8/2b5/8/8/PPPPPPPP/4K3 w - - 0 1',
      startingScores: { w: 2, b: 0 },
    });
    const action = chooseBotAction(state, 'bot-hard', {
      botColor: 'w',
      rng: () => 0.5,
    });
    expect(action?.type).toBe('BUY_UPGRADE');
    if (action?.type === 'BUY_UPGRADE') {
      expect(action.upgradeType).toBe('landmine');
      expect(Number(action.square[1])).toBeLessThanOrEqual(4);
      expect(['b4', 'd4', 'e3']).toContain(action.square);
    }
  });

  it('holds a 2-Coin emergency reserve in mid-game under King pressure instead of blindly spending on mines', () => {
    // Turn 6: White Queen on h5 + Bishop on c4 pressure Black's King zone (f7/g7); Black has exactly 2 Coin!
    const base = createInitialGameState({
      fen: '4k3/pppppppp/8/7Q/2B5/8/PPPPPPPP/4K3 b - - 0 6',
      startingScores: { w: 4, b: 2 },
    });
    const state = { ...base, turnNumber: 6 };
    const view = buildBotVisibleView(state, 'b');

    expect(computeEmergencyReserve(new Chess(view.fen), view)).toBe(2);

    // Must NOT blow its last 2c on gold_mine or landmine -> saves coins and makes a chess move!
    const action = chooseBotAction(state, 'bot-hard', {
      botColor: 'b',
      rng: () => 0.5,
    });
    expect(action?.type).toBe('MAKE_MOVE');
  });

  it('saves coins (no blind spending) when no market upgrade clears the utility threshold', () => {
    // Calm position with passive back-rank pieces, no pawns, and no threats reaching Black's half -> save all 5c!
    const state = createInitialGameState({
      fen: 'r3k3/8/8/8/8/8/8/1N2K3 b - - 0 5',
      startingScores: { w: 0, b: 5 },
    });
    const turn5 = { ...state, turnNumber: 5 };
    const action = chooseBotAction(turn5, 'bot-hard', {
      botColor: 'b',
      rng: () => 0.5,
    });
    expect(action?.type).toBe('MAKE_MOVE');
  });

  it('targets freeze (3c) surgically onto an enemy defender whose freeze unlocks a free capture', () => {
    // White Rook on d4 defends White Knight on d5 (Black Rook on d8 can capture d5 for free once d4 is frozen!)
    const state = createInitialGameState({
      fen: '3rk3/8/8/3N4/3R4/8/8/4K3 b - - 0 5',
      startingScores: { w: 0, b: 5 },
    });
    const turn5 = { ...state, turnNumber: 5 };
    const action = chooseBotAction(turn5, 'bot-hard', {
      botColor: 'b',
      rng: () => 0.5,
    });
    expect(action).toEqual({
      type: 'BUY_UPGRADE',
      upgradeType: 'freeze',
      square: 'd4',
    });
  });

  it('builds gold_mine on a protected passive flank pawn (avoiding attacked/King-shield pawns) and deploys decoyGoldMine bait after owning a real mine', () => {
    // Black King on g8 (shielded by f7/g7/h7), Black Rook on a8 defends a7! d7 is center, c5 is attacked by White Bishop on b4.
    const mineState = createInitialGameState({
      fen: 'r5k1/p2p1ppp/8/2p5/1B6/8/8/4K3 b - - 0 3',
      startingScores: { w: 0, b: 1 },
    });
    const mineAct = chooseBotAction(mineState, 'bot-hard', {
      botColor: 'b',
      rng: () => 0.5,
    });
    expect(mineAct).toEqual({
      type: 'BUY_UPGRADE',
      upgradeType: 'gold_mine',
      square: 'a7',
    });

    // After Black owns real gold_mine on a7, c5 pawn is directly attacked by White Bishop b4 -> prime decoyGoldMine bait!
    const withRealMine = purchaseUpgrade(mineState, 'a7', 'gold_mine');
    const decoyState = { ...withRealMine, scores: { w: 0, b: 1 } };
    const decoyAct = chooseBotAction(decoyState, 'bot-hard', {
      botColor: 'b',
      rng: () => 0.5,
    });
    expect(decoyAct).toEqual({
      type: 'BUY_UPGRADE',
      upgradeType: 'decoyGoldMine',
      square: 'c5',
    });
  });

  it('uses Radar (1c) on a suspiciously undefended enemy Queen and NEVER re-scans an already scanned square', () => {
    // White Queen on d5 is completely undefended and attackable by Black Rook d8 -> suspicious Shield bluff!
    const state = createInitialGameState({
      fen: '3rk3/8/8/3Q4/8/8/8/4K3 b - - 0 5',
      startingScores: { w: 0, b: 3 },
    });
    const turn5 = { ...state, turnNumber: 5 };
    const memory = createInitialBotMemory();

    // First check: buys Radar on d5!
    const scanAct = chooseBotAction(turn5, 'bot-hard', {
      botColor: 'b',
      memory,
      rng: () => 0.5,
    });
    expect(scanAct).toEqual({
      type: 'BUY_UPGRADE',
      upgradeType: 'radar',
      square: 'd5',
    });

    // Execute Radar scan -> d5 is recorded in scannedEnemySquares -> MUST NOT re-scan d5!
    const afterScan = purchaseUpgrade(turn5, 'd5', 'radar');
    const afterView = buildBotVisibleView(afterScan, 'b');
    const afterOptions = evaluateMarketCandidates(
      afterView,
      new Chess(afterView.fen),
      afterView.legalMoves,
      memory,
      'hard',
    );
    expect(afterOptions.some((o) => o.upgradeType === 'radar' && o.square === 'd5')).toBe(false);
  });

  it('protects an attacked Queen with once-per-match Shield (5c) even under reserve pressure', () => {
    // Black Queen on d5 is directly attacked by White Rook on d1 -> urgent Shield!
    const state = createInitialGameState({
      fen: '4k3/8/8/3q4/8/8/8/3RK3 b - - 0 5',
      startingScores: { w: 0, b: 5 },
    });
    const turn5 = { ...state, turnNumber: 5 };
    const action = chooseBotAction(turn5, 'bot-hard', {
      botColor: 'b',
      rng: () => 0.5,
    });
    expect(action).toEqual({
      type: 'BUY_UPGRADE',
      upgradeType: 'shield',
      square: 'd5',
    });
  });
});

describe('Color-Aware Opening Book (KOLAY, ORTA, ZOR + EKSTRA ZOR Move 1 Variety)', () => {
  it('BOT: KOLAY uses broad casual turn-1 book for White & Black, varies across matches, and exits book on turn 2', () => {
    const start = createInitialGameState();
    const whiteMoves = new Set<string>();
    for (const r of [0.0, 0.2, 0.4, 0.6, 0.8, 0.99]) {
      const mem = createInitialBotMemory();
      const act = chooseBotAction(start, 'bot-easy', {
        botColor: 'w',
        memory: mem,
        rng: () => r,
      });
      expect(act?.type).toBe('MAKE_MOVE');
      if (act?.type === 'MAKE_MOVE') {
        whiteMoves.add(`${act.from}-${act.to}`);
      }
    }
    expect(whiteMoves.size).toBeGreaterThanOrEqual(4);
    for (const mv of whiteMoves) {
      expect(['e2-e4', 'd2-d4', 'f2-f4', 'b2-b3', 'b1-c3', 'e2-e3']).toContain(mv);
    }

    // Black turn 1 after 1. e4 picks from casual replies {e5, c5, d5, e6, g6}
    const afterE4 = applyMove(start, 'e2', 'e4');
    const blackReply = chooseBotAction(afterE4, 'bot-easy', {
      botColor: 'b',
      memory: createInitialBotMemory(),
      rng: () => 0.45,
    });
    expect(blackReply?.type).toBe('MAKE_MOVE');
    if (blackReply?.type === 'MAKE_MOVE') {
      expect(['e7-e5', 'c7-c5', 'd7-d5', 'e7-e6', 'g7-g6']).toContain(
        `${blackReply.from}-${blackReply.to}`,
      );
    }

    // Turn 2 exits book cleanly for Easy bot
    const turn2 = { ...afterE4, turnNumber: 2 };
    expect(
      selectOpeningBookMove(buildBotVisibleView(turn2, 'b'), 'bot-easy', createInitialBotMemory()),
    ).toBeNull();
  });

  it('BOT: ORTA follows multi-move White lines across turns 1-3 and responds color-aware to e4 vs d4 as Black', () => {
    // White follows Italian line (e4 -> Nf3 -> Bc4) when selected on turn 1 (rng = 0.0 -> index 0)
    const memW = createInitialBotMemory();
    let state = createInitialGameState();

    const m1 = chooseBotAction(state, 'bot-medium', { botColor: 'w', memory: memW, rng: () => 0.0 });
    expect(m1).toEqual({ type: 'MAKE_MOVE', from: 'e2', to: 'e4' });
    state = applyMove(state, 'e2', 'e4');
    state = applyMove(state, 'e7', 'e5');

    const m2 = chooseBotAction(state, 'bot-medium', { botColor: 'w', memory: memW, rng: () => 0.5 });
    expect(m2).toEqual({ type: 'MAKE_MOVE', from: 'g1', to: 'f3' });
    state = applyMove(state, 'g1', 'f3');
    state = applyMove(state, 'b8', 'c6');

    const m3 = chooseBotAction(state, 'bot-medium', { botColor: 'w', memory: memW, rng: () => 0.5 });
    expect(m3).toEqual({ type: 'MAKE_MOVE', from: 'f1', to: 'c4' });

    // Black responds to 1. e4 with e5 / c5 / e6
    const afterE4 = applyMove(createInitialGameState(), 'e2', 'e4');
    const bVsE4 = chooseBotAction(afterE4, 'bot-medium', {
      botColor: 'b',
      memory: createInitialBotMemory(),
      rng: () => 0.5,
    });
    expect(bVsE4?.type).toBe('MAKE_MOVE');
    if (bVsE4?.type === 'MAKE_MOVE') {
      expect(['e7-e5', 'c7-c5', 'e7-e6']).toContain(`${bVsE4.from}-${bVsE4.to}`);
    }

    // Black responds to 1. d4 with d5 / Nf6 / e6
    const afterD4 = applyMove(createInitialGameState(), 'd2', 'd4');
    const bVsD4 = chooseBotAction(afterD4, 'bot-medium', {
      botColor: 'b',
      memory: createInitialBotMemory(),
      rng: () => 0.5,
    });
    expect(bVsD4?.type).toBe('MAKE_MOVE');
    if (bVsD4?.type === 'MAKE_MOVE') {
      expect(['d7-d5', 'g8-f6', 'e7-e6']).toContain(`${bVsD4.from}-${bVsD4.to}`);
    }
  });

  it('BOT: ZOR plays competitive multi-move White & Black repertoires (Ruy Lopez, QG, Sicilian/Caro-Kann/KID) and varies between matches', () => {
    const start = createInitialGameState();
    const firstMoves = new Set<string>();
    for (const r of [0.0, 0.25, 0.5, 0.72, 0.95]) {
      const mem = createInitialBotMemory();
      const act = chooseBotAction(start, 'bot-hard', { botColor: 'w', memory: mem, rng: () => r });
      if (act?.type === 'MAKE_MOVE') firstMoves.add(`${act.from}-${act.to}`);
    }
    expect(firstMoves.size).toBeGreaterThanOrEqual(4); // e4, d4, Nf3, c4

    // Black vs 1. d4: King's Indian (Nf6 -> g6) selected on rng = 0.0
    const memKID = createInitialBotMemory();
    let d4Game = applyMove(createInitialGameState(), 'd2', 'd4');
    const b1 = chooseBotAction(d4Game, 'bot-hard', { botColor: 'b', memory: memKID, rng: () => 0.0 });
    expect(b1).toEqual({ type: 'MAKE_MOVE', from: 'g8', to: 'f6' });
    d4Game = applyMove(d4Game, 'g8', 'f6');
    d4Game = applyMove(d4Game, 'c2', 'c4');
    const b2 = chooseBotAction(d4Game, 'bot-hard', { botColor: 'b', memory: memKID, rng: () => 0.5 });
    expect(b2).toEqual({ type: 'MAKE_MOVE', from: 'g7', to: 'g6' });
  });

  it('BOT: EKSTRA ZOR adds turn-1 White variety (e4, d4, c4, Nf3) without touching Black or turn 2+', async () => {
    const start = createInitialGameState();
    const openings = new Set<string>();
    for (const r of [0.05, 0.3, 0.6, 0.9]) {
      const act = await chooseBotActionAsync(start, 'bot-extra-hard', {
        botColor: 'w',
        memory: createInitialBotMemory(),
        rng: () => r,
      });
      if (act?.type === 'MAKE_MOVE') openings.add(`${act.from}-${act.to}`);
    }
    expect(Array.from(openings).sort()).toEqual(['c2-c4', 'd2-d4', 'e2-e4', 'g1-f3']);
  });

  it('skips Opening Book safely when the book piece is frozen or when opponent blunders a free major piece', () => {
    // 1) Frozen piece safety: White wants g1->f3 on move 2 of Italian, but Black froze White's g1 Knight!
    const memFrozen = createInitialBotMemory();
    memFrozen.openingLineId = 'med_w_italian';
    let frozenGame = createInitialGameState({ startingScores: { w: 0, b: 3 } });
    frozenGame = applyMove(frozenGame, 'e2', 'e4');
    frozenGame = purchaseUpgrade(frozenGame, 'g1', 'freeze'); // Black freezes White g1 Knight!
    frozenGame = applyMove(frozenGame, 'e7', 'e5');

    const bookWhenFrozen = selectOpeningBookMove(
      buildBotVisibleView(frozenGame, 'w'),
      'bot-medium',
      memFrozen,
    );
    expect(bookWhenFrozen).toBeNull(); // Safely skipped frozen book piece!

    // 2) Free-piece punishment: Opponent blunders Queen onto f3 where White can capture it on move 2 -> skip book & capture Queen!
    const memPunish = createInitialBotMemory();
    memPunish.openingLineId = 'hard_w_italian';
    let blunderGame = createInitialGameState();
    blunderGame = applyMove(blunderGame, 'e2', 'e4');
    blunderGame = applyMove(blunderGame, 'e7', 'e5');
    blunderGame = applyMove(blunderGame, 'd2', 'd3');
    blunderGame = applyMove(blunderGame, 'd8', 'h4');
    // Force turn 2 check with Queen hanging on f3:
    const hangingQueen = {
      ...createInitialGameState({
        fen: 'rnb1kbnr/pppp1ppp/8/4p3/4P3/5q2/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      }),
      turnNumber: 2,
    };
    const punishAct = chooseBotAction(hangingQueen, 'bot-hard', {
      botColor: 'w',
      memory: memPunish,
      rng: () => 0.5,
    });
    expect(punishAct?.type).toBe('MAKE_MOVE');
    if (punishAct?.type === 'MAKE_MOVE') {
      expect(punishAct.to).toBe('f3'); // Captures free Queen instead of blindly playing book move!
    }
    expect(blunderGame.turn).toBe('w');
  });
});
