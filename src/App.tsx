import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Chess, type Move, type Square } from 'chess.js';
import { ArrowUpDown, BookOpen, Handshake, Home, Palette, RotateCcw } from 'lucide-react';
import { ChessBoard, type FrozenSquareEntry } from './components/ChessBoard';
import { MarketPanel } from './components/MarketPanel';
import { QuickMarketBar } from './components/QuickMarketBar';
import { PlayerStatusPanel, type CoinGainBadge } from './components/PlayerStatusPanel';
import { EventLogPanel } from './components/EventLogPanel';
import { TitleScreen } from './components/TitleScreen';
import {
  GameOverModal,
  PromotionModal,
  RulesModal,
  type SideChoice,
} from './components/GameModals';
import {
  PixelBoltIcon,
  PixelCoinIcon,
  PixelCrownIcon,
  PixelForkIcon,
  PixelShieldIcon,
  PixelSoundOffIcon,
  PixelSoundOnIcon,
  PixelSwordIcon,
} from './components/PixelPieces';
import { gameReducer } from './logic/aiAdapter';
import {
  canApplyUpgrade,
  createInitialGameState,
  detectValuablePieceFork,
  getEligibleSquaresForUpgrade,
  getLegalMovesForSquare,
  hasModifier,
  needsPromotion,
} from './logic/upgradeEngine';
import { soundEngine } from './utils/soundEngine';
import {
  chooseBotActionAsync,
  createInitialBotMemory,
  getBotThinkDelayMs,
  isBotModeActive,
  type BotAction,
  type BotMemory,
} from './utils/botAI';
import { stockfishEngine } from './utils/stockfishEngine';
import {
  COLOR_NAMES_TR,
  GAME_MODE_OPTIONS,
  UPGRADE_LIST,
  type BoardEffect,
  type BoardTheme,
  type CastlingAnimationState,
  type CheckAlert,
  type Color,
  type ForkAlert,
  type GameMode,
  type HeroicMoveAlert,
  type PieceMoveAnimationState,
  type PieceSymbol,
  type PromotionAnimationState,
  type PromotionPiece,
  type RookDustTrailEntry,
  type SniperAnimationState,
  type ToastNotification,
  type UpgradeType,
} from './types/game';

const BOARD_FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

/**
 * Checks both orthogonal L-routes between `from` and `to` for a Knight move.
 * If an L-route has both intermediate squares empty, returns `{ blocked: false, corner }`
 * for a smooth 90-degree L-walk. Otherwise returns `{ blocked: true }` for a parabolic jump arc.
 */
function analyzeKnightPath(
  chess: Chess,
  from: Square,
  to: Square,
): { blocked: true } | { blocked: false; corner: Square } {
  const f0 = BOARD_FILES.indexOf(from[0] as (typeof BOARD_FILES)[number]);
  const r0 = Number(from[1]);
  const f1 = BOARD_FILES.indexOf(to[0] as (typeof BOARD_FILES)[number]);
  const r1 = Number(to[1]);
  const df = f1 - f0;
  const dr = r1 - r0;

  const toSq = (f: number, r: number): Square => `${BOARD_FILES[f]}${r}` as Square;

  if (Math.abs(df) === 2) {
    const stepF = Math.sign(df);
    // Route A: 2 horizontal, then 1 vertical
    const a1 = toSq(f0 + stepF, r0);
    const a2 = toSq(f0 + 2 * stepF, r0);
    if (!chess.get(a1) && !chess.get(a2)) return { blocked: false, corner: a2 };
    // Route B: 1 vertical, then 2 horizontal
    const b1 = toSq(f0, r1);
    const b2 = toSq(f0 + stepF, r1);
    if (!chess.get(b1) && !chess.get(b2)) return { blocked: false, corner: b1 };
  } else {
    const stepR = Math.sign(dr);
    // Route A: 2 vertical, then 1 horizontal
    const a1 = toSq(f0, r0 + stepR);
    const a2 = toSq(f0, r0 + 2 * stepR);
    if (!chess.get(a1) && !chess.get(a2)) return { blocked: false, corner: a2 };
    // Route B: 1 horizontal, then 2 vertical
    const b1 = toSq(f1, r0);
    const b2 = toSq(f1, r0 + stepR);
    if (!chess.get(b1) && !chess.get(b2)) return { blocked: false, corner: b1 };
  }

  return { blocked: true };
}

/** Returns all squares behind a Rook moving from `from` to `to` (excluding `to`) for 1000ms dust puffs. */
function getRookTrailSquares(from: Square, to: Square): Square[] {
  const f0 = BOARD_FILES.indexOf(from[0] as (typeof BOARD_FILES)[number]);
  const r0 = Number(from[1]);
  const f1 = BOARD_FILES.indexOf(to[0] as (typeof BOARD_FILES)[number]);
  const r1 = Number(to[1]);
  const stepF = Math.sign(f1 - f0);
  const stepR = Math.sign(r1 - r0);
  const squares: Square[] = [];
  let f = f0;
  let r = r0;
  while (f !== f1 || r !== r1) {
    squares.push(`${BOARD_FILES[f]}${r}` as Square);
    f += stepF;
    r += stepR;
  }
  return squares;
}

interface PendingPromotion {
  from: Square;
  to: Square;
}

const SNIPER_AIM_MS = 210;
const SNIPER_TOTAL_MS = 450;
const FREEZE_DURATION_MS = 2400;

const CASTLE_KING_STEP2_MS = 270;
const CASTLE_ROOK_WHEELS_MS = 550;
const CASTLE_ROOK_ROLL_MS = 730;
const CASTLE_ROOK_RETRACT_MS = 2230; // 730ms + 1500ms smooth wheeled Rook roll
const CASTLE_TOTAL_MS = 2390; // 160ms wheel retract buffer before committing move

export function App() {
  const [state, dispatch] = useReducer(gameReducer, undefined, () =>
    createInitialGameState(),
  );
  const [view, setView] = useState<'menu' | 'game'>('menu');
  const [gameMode, setGameMode] = useState<GameMode>('2p');
  const [lastBotDifficulty, setLastBotDifficulty] =
    useState<Exclude<GameMode, '2p'>>('bot-medium');
  const [playerColor, setPlayerColor] = useState<Color>('w');

  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [targetingUpgrade, setTargetingUpgrade] = useState<UpgradeType | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const [sniperSequence, setSniperSequence] = useState<SniperAnimationState | null>(null);
  const [castlingSequence, setCastlingSequence] = useState<CastlingAnimationState | null>(null);
  const [promotionSequence, setPromotionSequence] = useState<PromotionAnimationState | null>(null);
  const [pieceMoveSequence, setPieceMoveSequence] = useState<PieceMoveAnimationState | null>(null);
  const [rookDustTrails, setRookDustTrails] = useState<RookDustTrailEntry[]>([]);
  const [twoPFlipped, setTwoPFlipped] = useState(false);
  const [theme, setTheme] = useState<BoardTheme>('vintage');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [coinDropSeq, setCoinDropSeq] = useState(0);
  const [coinSlotErrorSeq, setCoinSlotErrorSeq] = useState(0);
  const [marketFocusSeq, setMarketFocusSeq] = useState(0);
  const [showRules, setShowRules] = useState(false);
  const [gameOverDismissed, setGameOverDismissed] = useState(false);
  const [gameOverModalReady, setGameOverModalReady] = useState(false);
  const [showCheckmateSequence, setShowCheckmateSequence] = useState(false);
  const [showDrawSequence, setShowDrawSequence] = useState(false);
  const [drawOfferBy, setDrawOfferBy] = useState<Color | null>(null);
  const [drawOfferDeclinedMeta, setDrawOfferDeclinedMeta] = useState<{
    color: Color;
    totalMoves: number;
  } | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [quickBarDismissedKey, setQuickBarDismissedKey] = useState<string | null>(null);
  const [activeForkTaunt, setActiveForkTaunt] = useState<ForkAlert | null>(null);
  const [usedForkAlertId, setUsedForkAlertId] = useState<string | null>(null);
  const [activeCheckFx, setActiveCheckFx] = useState<CheckAlert | null>(null);
  const [activeHeroicFx, setActiveHeroicFx] = useState<HeroicMoveAlert | null>(null);
  const [frozenSquares, setFrozenSquares] = useState<Record<string, FrozenSquareEntry>>({});
  const [coinGainByColor, setCoinGainByColor] = useState<Partial<Record<Color, CoinGainBadge>>>(
    {},
  );
  const [inlineAlert, setInlineAlert] = useState<ToastNotification | null>(null);
  const [activeEffects, setActiveEffects] = useState<BoardEffect[]>([]);

  const isAnimating =
    sniperSequence !== null ||
    castlingSequence !== null ||
    promotionSequence !== null ||
    pieceMoveSequence !== null;
  const marketWrapperRef = useRef<HTMLDivElement | null>(null);
  const lastLogIdRef = useRef<string | null>(state.logs[0]?.id ?? null);
  const lastCheckAlertIdRef = useRef<string | null>(null);
  const lastHeroicAlertIdRef = useRef<string | null>(null);
  const prevTurnRef = useRef(state.turn);
  const prevScoresRef = useRef(state.scores);
  const sniperTimersRef = useRef<number[]>([]);
  const castlingTimersRef = useRef<number[]>([]);
  const promotionTimersRef = useRef<number[]>([]);
  const pieceMoveTimersRef = useRef<number[]>([]);
  const rookDustTimersRef = useRef<number[]>([]);
  const forkTauntTimerRef = useRef<number | null>(null);
  const autoForkDelayTimerRef = useRef<number | null>(null);
  const lastAutoForkMoveKeyRef = useRef<string | null>(null);
  const checkFxTimerRef = useRef<number | null>(null);
  const heroicFxTimerRef = useRef<number | null>(null);
  const checkmateModalTimerRef = useRef<number | null>(null);
  const inlineAlertTimerRef = useRef<number | null>(null);
  const coinGainTimersRef = useRef<Partial<Record<Color, number>>>({});
  const freezeTimersRef = useRef<Record<string, number>>({});
  const freezeSeqRef = useRef(0);
  const botTimerRef = useRef<number | null>(null);
  const botRequestSeqRef = useRef(0);
  const botBoughtThisTurnRef = useRef(false);
  const botMemoryRef = useRef<BotMemory>(createInitialBotMemory());
  const boardFlipTimerRef = useRef<number | null>(null);
  const lastAutoFlippedTurnRef = useRef<Color>('w');
  const lastMoveWasSniperRef = useRef<{ blocked: boolean; pierced: boolean } | null>(null);
  const lastMoveWasCastlingRef = useRef(false);
  const lastMoveWasPromotionRef = useRef<PromotionPiece | null>(null);
  const lastMoveWasCustomAnimRef = useRef(false);

  const clearSniperTimers = useCallback(() => {
    for (const id of sniperTimersRef.current) {
      window.clearTimeout(id);
    }
    sniperTimersRef.current = [];
  }, []);

  const clearCastlingTimers = useCallback(() => {
    for (const id of castlingTimersRef.current) {
      window.clearTimeout(id);
    }
    castlingTimersRef.current = [];
  }, []);

  const clearPromotionTimers = useCallback(() => {
    for (const id of promotionTimersRef.current) {
      window.clearTimeout(id);
    }
    promotionTimersRef.current = [];
  }, []);

  const clearPieceMoveTimers = useCallback(() => {
    for (const id of pieceMoveTimersRef.current) {
      window.clearTimeout(id);
    }
    pieceMoveTimersRef.current = [];
  }, []);

  const clearRookDustTimers = useCallback(() => {
    for (const id of rookDustTimersRef.current) {
      window.clearTimeout(id);
    }
    rookDustTimersRef.current = [];
  }, []);

  const clearAllFreezeTimers = useCallback(() => {
    for (const timerId of Object.values(freezeTimersRef.current)) {
      window.clearTimeout(timerId);
    }
    freezeTimersRef.current = {};
    soundEngine.stopFreeze();
  }, []);

  const clearFreezeForSquares = useCallback((...squares: Square[]) => {
    let changed = false;
    for (const sq of squares) {
      if (freezeTimersRef.current[sq] !== undefined) {
        window.clearTimeout(freezeTimersRef.current[sq]);
        delete freezeTimersRef.current[sq];
        changed = true;
      }
    }
    if (changed) {
      setFrozenSquares((prev) => {
        const next = { ...prev };
        for (const sq of squares) {
          delete next[sq];
        }
        if (Object.keys(next).length === 0) {
          soundEngine.stopFreeze();
        }
        return next;
      });
    }
  }, []);

  const triggerFreeze = useCallback(
    (square: Square, label = 'ILLEGAL MOVE') => {
      // Restart timer cleanly if same square is clicked again while still frozen
      if (freezeTimersRef.current[square] !== undefined) {
        window.clearTimeout(freezeTimersRef.current[square]);
      }
      freezeSeqRef.current += 1;
      const seq = freezeSeqRef.current;

      setFrozenSquares((prev) => ({
        ...prev,
        [square]: { seq, label },
      }));
      soundEngine.playFreeze();

      freezeTimersRef.current[square] = window.setTimeout(() => {
        delete freezeTimersRef.current[square];
        setFrozenSquares((prev) => {
          if (prev[square]?.seq !== seq) return prev;
          const next = { ...prev };
          delete next[square];
          return next;
        });
      }, FREEZE_DURATION_MS);
    },
    [],
  );

  useEffect(() => {
    return () => {
      clearSniperTimers();
      clearCastlingTimers();
      clearPromotionTimers();
      clearPieceMoveTimers();
      clearRookDustTimers();
      clearAllFreezeTimers();
      soundEngine.stopDrawLose();
      if (forkTauntTimerRef.current !== null) {
        window.clearTimeout(forkTauntTimerRef.current);
      }
      if (autoForkDelayTimerRef.current !== null) {
        window.clearTimeout(autoForkDelayTimerRef.current);
      }
      if (checkFxTimerRef.current !== null) {
        window.clearTimeout(checkFxTimerRef.current);
      }
      if (heroicFxTimerRef.current !== null) {
        window.clearTimeout(heroicFxTimerRef.current);
      }
      if (checkmateModalTimerRef.current !== null) {
        window.clearTimeout(checkmateModalTimerRef.current);
      }
      if (inlineAlertTimerRef.current !== null) {
        window.clearTimeout(inlineAlertTimerRef.current);
      }
      if (boardFlipTimerRef.current !== null) {
        window.clearTimeout(boardFlipTimerRef.current);
      }
      for (const timerId of Object.values(coinGainTimersRef.current)) {
        if (timerId !== undefined) window.clearTimeout(timerId);
      }
    };
  }, [
    clearSniperTimers,
    clearCastlingTimers,
    clearPromotionTimers,
    clearPieceMoveTimers,
    clearRookDustTimers,
    clearAllFreezeTimers,
  ]);

  // Trigger non-blocking CHECK!!! banner + optional Bishop neon laser (1.15s)
  useEffect(() => {
    const alert = state.checkAlert;
    if (!alert || state.gameOver) {
      if (checkFxTimerRef.current !== null) {
        window.clearTimeout(checkFxTimerRef.current);
        checkFxTimerRef.current = null;
      }
      setActiveCheckFx(null);
      return;
    }

    if (alert.id === lastCheckAlertIdRef.current) return;
    lastCheckAlertIdRef.current = alert.id;

    setActiveCheckFx(alert);
    setShakeKey((k) => k + 1);

    if (checkFxTimerRef.current !== null) {
      window.clearTimeout(checkFxTimerRef.current);
    }
    checkFxTimerRef.current = window.setTimeout(() => {
      setActiveCheckFx(null);
      checkFxTimerRef.current = null;
    }, 1150);
  }, [state.checkAlert, state.gameOver]);

  // Trigger high z-index HEROIC MOVE! ("şah mat önlendi!") banner for ~1.65s
  useEffect(() => {
    const alert = state.heroicMoveAlert;
    if (!alert) return;
    if (alert.id === lastHeroicAlertIdRef.current) return;
    lastHeroicAlertIdRef.current = alert.id;

    setActiveHeroicFx(alert);
    setShakeKey((k) => k + 1);

    if (heroicFxTimerRef.current !== null) {
      window.clearTimeout(heroicFxTimerRef.current);
    }
    heroicFxTimerRef.current = window.setTimeout(() => {
      setActiveHeroicFx(null);
      heroicFxTimerRef.current = null;
    }, 1650);
  }, [state.heroicMoveAlert]);

  // Auto-highlight Market & reopen Quick Market when checkmateDanger activates (Sword Rescue!)
  useEffect(() => {
    if (state.checkmateDanger && !state.gameOver) {
      setMarketFocusSeq((n) => n + 1);
      setQuickBarDismissedKey(null);
    }
  }, [state.checkmateDanger, state.gameOver]);

  useEffect(() => {
    soundEngine.setMuted(!soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    if (state.doubleStep) {
      setSelectedSquare(state.doubleStep.activeSquare);
      setTargetingUpgrade(null);
    }
  }, [state.doubleStep]);

  useEffect(() => {
    if (checkmateModalTimerRef.current !== null) {
      window.clearTimeout(checkmateModalTimerRef.current);
      checkmateModalTimerRef.current = null;
    }

    if (!state.gameOver) {
      setGameOverDismissed(false);
      setGameOverModalReady(false);
      setShowCheckmateSequence(false);
      setShowDrawSequence(false);
      return;
    }

    if (state.gameOver.reason === 'checkmate') {
      // Stage 1–3 (0.0s–1.5s): Play epic explosion + CHECKMATE! slam, then reveal Results Card at 1.5s
      setShowCheckmateSequence(true);
      setShowDrawSequence(false);
      setGameOverModalReady(false);
      setShakeKey((k) => k + 1);
      checkmateModalTimerRef.current = window.setTimeout(() => {
        setShowCheckmateSequence(false);
        setGameOverModalReady(true);
        checkmateModalTimerRef.current = null;
      }, 1520);
    } else {
      // Retro Arcade Draw sequence: dim CRT board + typewriter DRAW reason for ~1.8s, then reveal NEW GAME / MENU modal
      setShowCheckmateSequence(false);
      setShowDrawSequence(true);
      setGameOverModalReady(false);
      checkmateModalTimerRef.current = window.setTimeout(() => {
        setGameOverModalReady(true);
        checkmateModalTimerRef.current = null;
      }, 1800);
    }
  }, [state.gameOver]);

  // Immediately purge any secret alerts, upgrade flashes & stale selections when active turn changes
  useEffect(() => {
    if (prevTurnRef.current !== state.turn) {
      prevTurnRef.current = state.turn;
      setSelectedSquare(null);
      setTargetingUpgrade(null);
      setInlineAlert((prev) =>
        prev && prev.secretForColor && prev.secretForColor !== state.turn ? null : prev,
      );
      setActiveEffects((prev) => prev.filter((e) => e.kind !== 'upgrade_applied'));
    }
  }, [state.turn]);

  // Show inline Coin gain flash right beside the player's Coin counter whenever balance increases
  useEffect(() => {
    const prev = prevScoresRef.current;
    prevScoresRef.current = state.scores;

    (['w', 'b'] as const).forEach((color) => {
      const delta = state.scores[color] - prev[color];
      if (delta > 0) {
        const badgeId = `cg_${color}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        if (coinGainTimersRef.current[color] !== undefined) {
          window.clearTimeout(coinGainTimersRef.current[color]);
        }
        setCoinGainByColor((cur) => ({ ...cur, [color]: { id: badgeId, amount: delta } }));
        coinGainTimersRef.current[color] = window.setTimeout(() => {
          setCoinGainByColor((cur) => {
            if (cur[color]?.id !== badgeId) return cur;
            const next = { ...cur };
            delete next[color];
            return next;
          });
          delete coinGainTimersRef.current[color];
        }, 2200);
      }
    });
  }, [state.scores]);

  // Display engine status alerts strictly inside the sidebar (never floating over the board!)
  useEffect(() => {
    if (state.toasts.length === 0) return;
    const latest = state.toasts[0];
    setInlineAlert(latest);
    if (inlineAlertTimerRef.current !== null) {
      window.clearTimeout(inlineAlertTimerRef.current);
    }
    inlineAlertTimerRef.current = window.setTimeout(() => {
      setInlineAlert((cur) => (cur?.id === latest.id ? null : cur));
      inlineAlertTimerRef.current = null;
    }, 3200);
  }, [state.toasts]);

  useEffect(() => {
    if (state.effects.length === 0) return;
    setActiveEffects((prev) => [...prev, ...state.effects]);

    const hasImpact = state.effects.some(
      (e) =>
        e.kind === 'points_gain' ||
        e.kind === 'armor_pierce' ||
        e.kind === 'shield_break' ||
        e.kind === 'en_passant' ||
        e.kind === 'gold_mine_raid' ||
        e.kind === 'mine_explosion',
    );
    if (hasImpact) {
      setShakeKey((k) => k + 1);
    }

    const ids = state.effects.map((e) => e.id);
    window.setTimeout(() => {
      setActiveEffects((prev) => prev.filter((e) => !ids.includes(e.id)));
    }, 1650);
  }, [state.effects]);

  // Play 8-bit Web Audio sound effects synced to each state transition
  useEffect(() => {
    const topLog = state.logs[0];
    if (!topLog || topLog.id === lastLogIdRef.current) return;
    lastLogIdRef.current = topLog.id;

    const sniperMeta = lastMoveWasSniperRef.current;
    lastMoveWasSniperRef.current = null;
    const wasCastling = lastMoveWasCastlingRef.current;
    lastMoveWasCastlingRef.current = false;
    const promotedPiece = lastMoveWasPromotionRef.current;
    lastMoveWasPromotionRef.current = null;
    const wasCustomMoveAnim = lastMoveWasCustomAnimRef.current;
    lastMoveWasCustomAnimRef.current = false;

    if (state.gameOver) {
      if (state.gameOver.reason === 'checkmate') {
        soundEngine.playCheckmate();
      } else if (state.gameOver.reason === 'draw_mutual') {
        soundEngine.playMutualDraw();
      } else {
        soundEngine.playDrawLose();
      }
      return;
    }

    const kinds = new Set(state.effects.map((e) => e.kind));

    const checkHasBishopLaser = Boolean(state.checkAlert?.bishopLaserFrom);

    if (promotedPiece && !kinds.has('shield_break')) {
      if (promotedPiece === 'q') {
        soundEngine.playPromoQueen();
      } else if (promotedPiece === 'r') {
        soundEngine.playPromoRook();
      } else if (promotedPiece === 'n') {
        soundEngine.playPromoKnight();
      } else if (promotedPiece === 'b') {
        soundEngine.playPromoBishop();
      }

      if (kinds.has('gold_mine_complete')) {
        window.setTimeout(() => soundEngine.playMineComplete(), 750);
      }

      if (state.checkAlert) {
        window.setTimeout(() => {
          if (checkHasBishopLaser) {
            soundEngine.playBishopLaser();
            window.setTimeout(() => soundEngine.playCheck(), 80);
          } else {
            soundEngine.playCheck();
          }
        }, 820);
      }
      return;
    }

    if (sniperMeta) {
      if (sniperMeta.blocked) {
        if (kinds.has('gold_mine_complete')) {
          window.setTimeout(() => soundEngine.playMineComplete(), 140);
        }
        return;
      }
      if (sniperMeta.pierced) {
        soundEngine.playSwordSlash();
        if (state.heroicMoveAlert) {
          window.setTimeout(() => soundEngine.playHeroicFanfare(), 160);
        }
      }
      if (kinds.has('gold_mine_raid')) {
        soundEngine.playMineRaid();
      } else if (kinds.has('decoy_triggered')) {
        soundEngine.playDecoyFail();
      } else {
        soundEngine.playCoin();
      }
      if (kinds.has('gold_mine_complete')) {
        window.setTimeout(() => soundEngine.playMineComplete(), 180);
      }
      if (state.checkAlert) {
        if (checkHasBishopLaser) {
          soundEngine.playBishopLaser();
          window.setTimeout(() => soundEngine.playCheck(), 80);
        } else {
          window.setTimeout(() => soundEngine.playCheck(), 120);
        }
      }
      return;
    }

    if (kinds.has('gold_mine_raid')) {
      soundEngine.playMineRaid();
    } else if (kinds.has('en_passant')) {
      soundEngine.playEnPassant();
    } else if (kinds.has('shield_break')) {
      soundEngine.playShieldBreak();
    } else if (kinds.has('armor_pierce')) {
      soundEngine.playSwordSlash();
      if (state.heroicMoveAlert) {
        window.setTimeout(() => soundEngine.playHeroicFanfare(), 160);
      } else {
        window.setTimeout(() => soundEngine.playCoin(), 140);
      }
    } else if (kinds.has('upgrade_applied')) {
      setCoinDropSeq((n) => n + 1);
      // Sync metallic coin-drop "tık-çın!" right when the vertical spinning coin enters the slit
      window.setTimeout(() => soundEngine.playCoinInsert(), 190);
      if (kinds.has('freeze_trap')) {
        window.setTimeout(() => soundEngine.playFreezeSound(), 310);
      } else if (kinds.has('radar_scan')) {
        window.setTimeout(() => soundEngine.playRadarScan(), 310);
      } else {
        window.setTimeout(() => soundEngine.playBuy(), 360);
      }
    } else if (kinds.has('mine_explosion')) {
      soundEngine.playMineExplosion();
    } else if (kinds.has('decoy_triggered')) {
      soundEngine.playDecoyFail();
    } else if (kinds.has('double_step_trigger')) {
      soundEngine.playDoubleStep();
    } else if (kinds.has('points_gain')) {
      if (wasCustomMoveAnim) {
        soundEngine.playCoin();
      } else {
        soundEngine.playCapture();
        window.setTimeout(() => soundEngine.playCoin(), 95);
      }
    } else if (kinds.has('gold_mine_complete')) {
      soundEngine.playMineComplete();
    } else if (kinds.has('gold_mine_payout')) {
      soundEngine.playCoin();
    } else if (!state.checkAlert && !wasCastling && !wasCustomMoveAnim) {
      soundEngine.playMove();
    }

    // If a move triggered a landmine or decoy alongside another effect, layer the SFX!
    if (
      kinds.has('mine_explosion') &&
      (kinds.has('points_gain') ||
        kinds.has('gold_mine_raid') ||
        kinds.has('en_passant') ||
        kinds.has('armor_pierce'))
    ) {
      window.setTimeout(() => soundEngine.playMineExplosion(), 60);
    }
    if (
      kinds.has('decoy_triggered') &&
      (kinds.has('points_gain') || kinds.has('mine_explosion') || kinds.has('double_step_trigger'))
    ) {
      window.setTimeout(() => soundEngine.playDecoyFail(), 70);
    }

    // Play Check alarm (+ Bishop laser if checking with a Bishop!) cleanly
    if (state.checkAlert) {
      if (checkHasBishopLaser) {
        soundEngine.playBishopLaser();
        window.setTimeout(() => soundEngine.playCheck(), 75);
      } else {
        const delay =
          kinds.has('points_gain') || kinds.has('gold_mine_raid') || kinds.has('en_passant')
            ? 110
            : 0;
        if (delay > 0) {
          window.setTimeout(() => soundEngine.playCheck(), delay);
        } else {
          soundEngine.playCheck();
        }
      }
    }

    // If a move also completed the opponent's Gold Mine on turn start, layer the vault chime!
    if (
      kinds.has('gold_mine_complete') &&
      (kinds.has('points_gain') || kinds.has('gold_mine_raid') || kinds.has('en_passant'))
    ) {
      window.setTimeout(() => soundEngine.playMineComplete(), 220);
    }
  }, [state.logs, state.effects, state.gameOver, state.checkAlert, state.heroicMoveAlert]);

  const legalMoves = useMemo(() => {
    if (!selectedSquare || targetingUpgrade || isAnimating) return [];
    return getLegalMovesForSquare(state, selectedSquare);
  }, [state, selectedSquare, targetingUpgrade, isAnimating]);

  const eligibleTargetSquares = useMemo(() => {
    if (!targetingUpgrade || isAnimating) return [];
    return getEligibleSquaresForUpgrade(state, targetingUpgrade);
  }, [state, targetingUpgrade, isAnimating]);

  const isBotMode = gameMode !== '2p';
  const botColor: Color = playerColor === 'w' ? 'b' : 'w';
  const isBotTurn = isBotMode && state.turn === botColor && !state.gameOver;
  const isBotControllingTurn = isBotTurn && isBotModeActive(gameMode);
  // In 2P mode, viewer is active turn; in VS BOT modes, viewer is strictly the human player (never leaks bot secrets!)
  const viewerColor: Color = isBotMode ? playerColor : state.turn;
  // In VS BOT modes, board angle is strictly locked to the player's chosen side; in 2P mode it auto-flips after each move!
  const isBoardFlipped = isBotMode ? playerColor === 'b' : twoPFlipped;

  // Auto-flip chessboard in 2P mode ~380ms after each move & animation finishes
  useEffect(() => {
    if (boardFlipTimerRef.current !== null) {
      window.clearTimeout(boardFlipTimerRef.current);
      boardFlipTimerRef.current = null;
    }
    if (gameMode !== '2p' || isAnimating || state.gameOver) return;
    if (lastAutoFlippedTurnRef.current === state.turn) return;

    const targetTurn = state.turn;
    boardFlipTimerRef.current = window.setTimeout(() => {
      lastAutoFlippedTurnRef.current = targetTurn;
      setTwoPFlipped(targetTurn === 'b');
      boardFlipTimerRef.current = null;
    }, 380);

    return () => {
      if (boardFlipTimerRef.current !== null) {
        window.clearTimeout(boardFlipTimerRef.current);
        boardFlipTimerRef.current = null;
      }
    };
  }, [gameMode, state.turn, isAnimating, state.gameOver]);

  const activeCoins = state.scores[state.turn];
  const quickBarTurnKey = `${state.turn}-${state.turnNumber}-${activeCoins}`;
  const affordableUpgrades = useMemo(() => {
    if (state.gameOver || state.doubleStep || isAnimating || isBotControllingTurn) {
      return [];
    }
    return UPGRADE_LIST.filter(
      (def) =>
        activeCoins >= def.cost && getEligibleSquaresForUpgrade(state, def.type).length > 0,
    );
  }, [state, activeCoins, isAnimating, isBotControllingTurn]);

  const handlePickFromQuickBar = useCallback(
    (upgradeType: UpgradeType) => {
      soundEngine.unlock();
      if (isAnimating || isBotControllingTurn) return;
      setSelectedSquare(null);
      setTargetingUpgrade(upgradeType);
    },
    [isAnimating, isBotControllingTurn],
  );

  const isDrawOfferOnCooldown = Boolean(
    drawOfferDeclinedMeta &&
      drawOfferDeclinedMeta.color === state.turn &&
      state.stats.totalMoves < drawOfferDeclinedMeta.totalMoves + 2,
  );

  // Auto-cancel any pending draw offer if the game ends or a move occurs
  useEffect(() => {
    if (state.gameOver) {
      setDrawOfferBy(null);
    }
  }, [state.gameOver, state.stats.totalMoves]);

  const handleOfferDraw = useCallback(() => {
    soundEngine.unlock();
    if (
      view !== 'game' ||
      gameMode !== '2p' ||
      state.gameOver ||
      isAnimating ||
      drawOfferBy !== null ||
      isDrawOfferOnCooldown
    ) {
      return;
    }
    soundEngine.playDrawOffer();
    setSelectedSquare(null);
    setTargetingUpgrade(null);
    setDrawOfferBy(state.turn);
  }, [view, gameMode, state.gameOver, state.turn, isAnimating, drawOfferBy, isDrawOfferOnCooldown]);

  const handleAcceptDraw = useCallback(() => {
    soundEngine.unlock();
    if (!drawOfferBy || state.gameOver) return;
    const proposer = drawOfferBy;
    setDrawOfferBy(null);
    setDrawOfferDeclinedMeta(null);
    setSelectedSquare(null);
    setTargetingUpgrade(null);
    dispatch({ type: 'ACCEPT_DRAW', offeredBy: proposer });
  }, [drawOfferBy, state.gameOver]);

  const handleDeclineDraw = useCallback(() => {
    soundEngine.unlock();
    if (!drawOfferBy) return;
    soundEngine.playReject();
    setDrawOfferDeclinedMeta({
      color: drawOfferBy,
      totalMoves: state.stats.totalMoves,
    });
    setDrawOfferBy(null);
  }, [drawOfferBy, state.stats.totalMoves]);

  // Manual FORK TAUNT! button is shown ONLY in 2P mode; in VS BOT modes FORK!!! triggers automatically
  const showForkTauntButton = Boolean(
    gameMode === '2p' &&
      state.forkAlert &&
      state.forkAlert.id !== usedForkAlertId &&
      !state.gameOver &&
      !isAnimating,
  );

  // Auto-trigger FORK!!! in VS BOT modes (for both bot and human forks), strictly once per move,
  // with a ~200ms post-animation delay so it never clashes with piece movement/capture animations.
  useEffect(() => {
    if (autoForkDelayTimerRef.current !== null) {
      window.clearTimeout(autoForkDelayTimerRef.current);
      autoForkDelayTimerRef.current = null;
    }
    if (gameMode === '2p' || state.gameOver || isAnimating) return;
    if (!state.lastMove || state.lastMove.intercepted) return;

    const moveKey = `${state.stats.totalMoves}:${state.lastMove.from}-${state.lastMove.to}`;
    if (lastAutoForkMoveKeyRef.current === moveKey) return;

    const chess = new Chess(state.fen);
    const movedPiece = chess.get(state.lastMove.to);
    lastAutoForkMoveKeyRef.current = moveKey;
    // Strictly Knight-only (`piece.type === 'n'`): Pawn, Bishop, Rook, Queen, King never trigger FORK!!!
    if (!movedPiece || movedPiece.type !== 'n') return;

    const autoFork = detectValuablePieceFork(
      state.fen,
      movedPiece.color,
      state.lastMove.to,
    );
    if (!autoFork) return;

    autoForkDelayTimerRef.current = window.setTimeout(() => {
      autoForkDelayTimerRef.current = null;
      setActiveForkTaunt(autoFork);
      setShakeKey((k) => k + 1);
      soundEngine.playForkTaunt();

      if (forkTauntTimerRef.current !== null) {
        window.clearTimeout(forkTauntTimerRef.current);
      }
      forkTauntTimerRef.current = window.setTimeout(() => {
        setActiveForkTaunt(null);
        forkTauntTimerRef.current = null;
      }, 1450);
    }, 200);

    return () => {
      if (autoForkDelayTimerRef.current !== null) {
        window.clearTimeout(autoForkDelayTimerRef.current);
        autoForkDelayTimerRef.current = null;
      }
    };
  }, [
    gameMode,
    state.fen,
    state.lastMove,
    state.stats.totalMoves,
    state.gameOver,
    isAnimating,
  ]);

  const handleTriggerForkTaunt = useCallback(() => {
    soundEngine.unlock();
    if (!state.forkAlert) return;

    const currentFork = state.forkAlert;
    setUsedForkAlertId(currentFork.id);
    setActiveForkTaunt(currentFork);
    setShakeKey((k) => k + 1);
    soundEngine.playForkTaunt();

    if (forkTauntTimerRef.current !== null) {
      window.clearTimeout(forkTauntTimerRef.current);
    }
    forkTauntTimerRef.current = window.setTimeout(() => {
      setActiveForkTaunt(null);
      forkTauntTimerRef.current = null;
    }, 1450);
  }, [state.forkAlert]);

  const safeInlineAlert = useMemo(() => {
    if (!inlineAlert) return null;
    if (inlineAlert.secretForColor && inlineAlert.secretForColor !== viewerColor) {
      return null;
    }
    return inlineAlert;
  }, [inlineAlert, viewerColor]);

  const pushLocalAlert = useCallback((alert: Omit<ToastNotification, 'id'>) => {
    const id = `local_alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setInlineAlert({ ...alert, id });
    if (inlineAlertTimerRef.current !== null) {
      window.clearTimeout(inlineAlertTimerRef.current);
    }
    inlineAlertTimerRef.current = window.setTimeout(() => {
      setInlineAlert((cur) => (cur?.id === id ? null : cur));
      inlineAlertTimerRef.current = null;
    }, 3200);
  }, []);

  const clearBotTimer = useCallback(() => {
    botRequestSeqRef.current += 1;
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    stockfishEngine.cancelSearch();
  }, []);

  const resetForMode = useCallback(
    (targetMode: GameMode, targetPlayerColor: Color = playerColor) => {
      soundEngine.unlock();
      clearBotTimer();
      if (boardFlipTimerRef.current !== null) {
        window.clearTimeout(boardFlipTimerRef.current);
        boardFlipTimerRef.current = null;
      }
      lastAutoFlippedTurnRef.current = 'w';
      setTwoPFlipped(false);
      stockfishEngine.resetGame();
      botBoughtThisTurnRef.current = false;
      botMemoryRef.current = createInitialBotMemory();
      clearSniperTimers();
      clearCastlingTimers();
      clearPromotionTimers();
      clearPieceMoveTimers();
      clearRookDustTimers();
      clearAllFreezeTimers();
      soundEngine.stopDrawLose();
      setSniperSequence(null);
      setCastlingSequence(null);
      setPromotionSequence(null);
      setPieceMoveSequence(null);
      setRookDustTrails([]);
      setFrozenSquares({});
      setCoinGainByColor({});
      setCoinDropSeq(0);
      setCoinSlotErrorSeq(0);
      setMarketFocusSeq(0);
      setInlineAlert(null);
      lastMoveWasSniperRef.current = null;
      lastMoveWasCastlingRef.current = false;
      lastMoveWasPromotionRef.current = null;
      lastMoveWasCustomAnimRef.current = false;
      const targetBotColor: Color = targetPlayerColor === 'w' ? 'b' : 'w';
      dispatch({
        type: 'RESET_GAME',
        options: {
          players:
            targetMode === '2p'
              ? { w: 'human', b: 'human' }
              : {
                  w: targetBotColor === 'w' ? 'ai' : 'human',
                  b: targetBotColor === 'b' ? 'ai' : 'human',
                },
        },
      });
      setSelectedSquare(null);
      setTargetingUpgrade(null);
      setPendingPromotion(null);
      setActiveEffects([]);
      setGameOverDismissed(false);
      setGameOverModalReady(false);
      setShowCheckmateSequence(false);
      setShowDrawSequence(false);
      setDrawOfferBy(null);
      setDrawOfferDeclinedMeta(null);
      setQuickBarDismissedKey(null);
      setActiveForkTaunt(null);
      setUsedForkAlertId(null);
      setActiveCheckFx(null);
      setActiveHeroicFx(null);
      lastCheckAlertIdRef.current = null;
      lastHeroicAlertIdRef.current = null;
      lastAutoForkMoveKeyRef.current = null;
      if (autoForkDelayTimerRef.current !== null) {
        window.clearTimeout(autoForkDelayTimerRef.current);
        autoForkDelayTimerRef.current = null;
      }
      if (forkTauntTimerRef.current !== null) {
        window.clearTimeout(forkTauntTimerRef.current);
        forkTauntTimerRef.current = null;
      }
      if (checkFxTimerRef.current !== null) {
        window.clearTimeout(checkFxTimerRef.current);
        checkFxTimerRef.current = null;
      }
      if (heroicFxTimerRef.current !== null) {
        window.clearTimeout(heroicFxTimerRef.current);
        heroicFxTimerRef.current = null;
      }
      if (checkmateModalTimerRef.current !== null) {
        window.clearTimeout(checkmateModalTimerRef.current);
        checkmateModalTimerRef.current = null;
      }
      if (inlineAlertTimerRef.current !== null) {
        window.clearTimeout(inlineAlertTimerRef.current);
        inlineAlertTimerRef.current = null;
      }
      for (const timerId of Object.values(coinGainTimersRef.current)) {
        if (timerId !== undefined) window.clearTimeout(timerId);
      }
      coinGainTimersRef.current = {};
      setShakeKey(0);
    },
    [
      playerColor,
      clearBotTimer,
      clearSniperTimers,
      clearCastlingTimers,
      clearPromotionTimers,
      clearPieceMoveTimers,
      clearRookDustTimers,
      clearAllFreezeTimers,
    ],
  );

  const handleResetGame = useCallback(() => {
    soundEngine.playMenuClick();
    resetForMode(gameMode, playerColor);
  }, [gameMode, playerColor, resetForMode]);

  const handleStart2PFromMenu = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playMenuStart();
    setPlayerColor('w');
    setGameMode('2p');
    resetForMode('2p', 'w');
    setView('game');
  }, [resetForMode]);

  const handleStartBotFromMenu = useCallback(
    (difficulty: Exclude<GameMode, '2p'>, choice: SideChoice) => {
      soundEngine.unlock();
      soundEngine.playMenuStart();
      const chosenColor: Color =
        choice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : choice;
      setLastBotDifficulty(difficulty);
      setPlayerColor(chosenColor);
      setGameMode(difficulty);
      resetForMode(difficulty, chosenColor);
      setView('game');
    },
    [resetForMode],
  );

  const handleReturnToMenu = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playMenuClick();
    setView('menu');
    setPlayerColor('w');
    setGameMode('2p');
    resetForMode('2p', 'w');
  }, [resetForMode]);

  const handleMenuClickSfx = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playMenuClick();
  }, []);

  const handleRejectedMarketClick = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playErrorBuzzer();
    if (affordableUpgrades.length === 0) {
      setCoinSlotErrorSeq((n) => n + 1);
    }
  }, [affordableUpgrades.length]);

  const handleSelectUpgrade = useCallback(
    (upgradeType: UpgradeType) => {
      soundEngine.unlock();
      if (isAnimating || isBotControllingTurn) return;

      if (targetingUpgrade === upgradeType) {
        setTargetingUpgrade(null);
        return;
      }

      if (selectedSquare && canApplyUpgrade(state, selectedSquare, upgradeType).ok) {
        dispatch({ type: 'BUY_UPGRADE', square: selectedSquare, upgradeType });
        setTargetingUpgrade(null);
        return;
      }

      setSelectedSquare(null);
      setTargetingUpgrade(upgradeType);
    },
    [isAnimating, isBotControllingTurn, selectedSquare, state, targetingUpgrade],
  );

  /** Triggers the 450ms Bishop Sniper sequence (Aim -> Fire -> Commit). */
  const triggerBishopSniperAttack = useCallback(
    (from: Square, to: Square) => {
      clearSniperTimers();
      const targetHasShield = hasModifier(state.pieceModifiers, to, 'shield');
      const attackerHasArmorPiercing = hasModifier(
        state.pieceModifiers,
        from,
        'armor_piercing',
      );
      const willBeBlocked = targetHasShield && !attackerHasArmorPiercing;
      const willPierce = targetHasShield && attackerHasArmorPiercing;

      const seqId = `sniper_${Date.now()}`;
      setSelectedSquare(null);
      setTargetingUpgrade(null);
      setSniperSequence({
        id: seqId,
        from,
        to,
        phase: 'aim',
        willBeBlocked,
        willPierce,
      });
      soundEngine.playSniperLock();

      const fireTimer = window.setTimeout(() => {
        setSniperSequence((prev) => (prev ? { ...prev, phase: 'fire' } : null));
        soundEngine.playBishopSniper();
        setShakeKey((k) => k + 1);

        if (willBeBlocked) {
          const shieldTimer = window.setTimeout(() => {
            soundEngine.playShieldBreak();
          }, 55);
          sniperTimersRef.current.push(shieldTimer);
        }
      }, SNIPER_AIM_MS);

      const commitTimer = window.setTimeout(() => {
        lastMoveWasSniperRef.current = { blocked: willBeBlocked, pierced: willPierce };
        setSniperSequence(null);
        dispatch({ type: 'MAKE_MOVE', from, to });
      }, SNIPER_TOTAL_MS);

      sniperTimersRef.current = [fireTimer, commitTimer];
    },
    [clearSniperTimers, state.pieceModifiers],
  );

  /** Triggers the 1.27s 2-stage Castling animation (Walking King + Wheeled Rook). */
  const triggerCastlingAnimation = useCallback(
    (color: Color, side: 'k' | 'q') => {
      clearCastlingTimers();

      const rank = color === 'w' ? '1' : '8';
      const kingFrom = `e${rank}` as Square;
      const kingMid = (side === 'k' ? `f${rank}` : `d${rank}`) as Square;
      const kingTo = (side === 'k' ? `g${rank}` : `c${rank}`) as Square;
      const rookFrom = (side === 'k' ? `h${rank}` : `a${rank}`) as Square;
      const rookTo = (side === 'k' ? `f${rank}` : `d${rank}`) as Square;

      clearFreezeForSquares(kingFrom, rookFrom, kingTo, rookTo);
      setSelectedSquare(null);
      setTargetingUpgrade(null);

      setCastlingSequence({
        id: `castle_${Date.now()}`,
        color,
        side,
        kingFrom,
        kingMid,
        kingTo,
        rookFrom,
        rookTo,
        phase: 'king_step_1',
      });
      soundEngine.playKingStep();

      const tStep2 = window.setTimeout(() => {
        setCastlingSequence((prev) => (prev ? { ...prev, phase: 'king_step_2' } : null));
        soundEngine.playKingStep();
      }, CASTLE_KING_STEP2_MS);

      const tWheels = window.setTimeout(() => {
        setCastlingSequence((prev) => (prev ? { ...prev, phase: 'rook_wheels' } : null));
      }, CASTLE_ROOK_WHEELS_MS);

      const tRoll = window.setTimeout(() => {
        setCastlingSequence((prev) => (prev ? { ...prev, phase: 'rook_roll' } : null));
        soundEngine.playRookRoll();
      }, CASTLE_ROOK_ROLL_MS);

      const tRetract = window.setTimeout(() => {
        setCastlingSequence((prev) => (prev ? { ...prev, phase: 'rook_retract' } : null));
      }, CASTLE_ROOK_RETRACT_MS);

      const tCommit = window.setTimeout(() => {
        lastMoveWasCastlingRef.current = true;
        setCastlingSequence(null);
        dispatch({ type: 'MAKE_MOVE', from: kingFrom, to: kingTo });
      }, CASTLE_TOTAL_MS);

      castlingTimersRef.current = [tStep2, tWheels, tRoll, tRetract, tCommit];
    },
    [clearCastlingTimers, clearFreezeForSquares],
  );

  /** Spawns Rook pixel dust clouds on traversed squares that each vanish at exact 1000ms. */
  const spawnRookDustTrail = useCallback((from: Square, to: Square) => {
    const squares = getRookTrailSquares(from, to);
    if (squares.length === 0) return;

    const batchTs = Date.now();
    const entries: RookDustTrailEntry[] = squares.map((sq, idx) => ({
      id: `rdust_${batchTs}_${idx}_${sq}`,
      square: sq,
      delayMs: idx * 65,
    }));
    const entryIds = new Set(entries.map((e) => e.id));
    const maxDelay = entries[entries.length - 1].delayMs;

    setRookDustTrails((prev) => [...prev, ...entries]);

    const cleanupTimer = window.setTimeout(() => {
      setRookDustTrails((prev) => prev.filter((item) => !entryIds.has(item.id)));
      rookDustTimersRef.current = rookDustTimersRef.current.filter((id) => id !== cleanupTimer);
    }, maxDelay + 1020);

    rookDustTimersRef.current.push(cleanupTimer);
  }, []);

  /**
   * Plays custom 0.6s–1.18s pixel-art move & capture animations for Pawn, Knight,
   * Rook, and Queen (never touching Bishop, Promotion, Castling, or Shield collisions).
   * Returns `true` if a custom animation took ownership of dispatching `MAKE_MOVE`.
   */
  const triggerPieceMoveAnimation = useCallback(
    (move: Move, chess: Chess): boolean => {
      const from = move.from;
      const to = move.to;
      const color = move.color as Color;
      const opponentColor: Color = color === 'w' ? 'b' : 'w';
      const isCapture = Boolean(move.captured);
      const isEnPassant = move.flags.includes('e');
      const capturedSq: Square | undefined = isCapture
        ? isEnPassant
          ? (`${to[0]}${from[1]}` as Square)
          : to
        : undefined;

      // Never intercept Bishop captures (Sniper) or Shield collisions (Shield Break / HEROIC MOVE! stay 100% intact)
      if (move.piece === 'b' && isCapture) return false;
      if (capturedSq && hasModifier(state.pieceModifiers, capturedSq, 'shield')) {
        return false;
      }

      const seqId = `pmove_${Date.now()}`;
      const commitMove = () => {
        lastMoveWasCustomAnimRef.current = true;
        setPieceMoveSequence(null);
        dispatch({ type: 'MAKE_MOVE', from, to });
      };

      // 1A) PAWN: Initial 2-square ninja smoke teleport (~620ms)
      if (move.piece === 'p' && move.flags.includes('b')) {
        clearPieceMoveTimers();
        setSelectedSquare(null);
        setTargetingUpgrade(null);
        setPieceMoveSequence({
          id: seqId,
          kind: 'pawn_ninja_dash',
          piece: 'p',
          color,
          from,
          to,
          phase: 'act',
        });
        soundEngine.playPawnSmoke();

        const tAppear = window.setTimeout(() => {
          setPieceMoveSequence((prev) =>
            prev?.id === seqId ? { ...prev, phase: 'finish' } : prev,
          );
        }, 240);
        const tCommit = window.setTimeout(commitMove, 620);
        pieceMoveTimersRef.current = [tAppear, tCommit];
        return true;
      }

      // 1B) PAWN: Diagonal Katana slash capture (~700ms)
      if (move.piece === 'p' && isCapture && move.captured) {
        clearPieceMoveTimers();
        setSelectedSquare(null);
        setTargetingUpgrade(null);
        setPieceMoveSequence({
          id: seqId,
          kind: 'pawn_katana',
          piece: 'p',
          color,
          from,
          to,
          phase: 'act',
          capturedPiece: move.captured,
          capturedColor: opponentColor,
          capturedSquare: capturedSq,
        });
        soundEngine.playPawnKatana();

        const tShake = window.setTimeout(() => setShakeKey((k) => k + 1), 120);
        const tGlide = window.setTimeout(() => {
          setPieceMoveSequence((prev) =>
            prev?.id === seqId ? { ...prev, phase: 'finish' } : prev,
          );
        }, 350);
        const tCommit = window.setTimeout(commitMove, 700);
        pieceMoveTimersRef.current = [tShake, tGlide, tCommit];
        return true;
      }

      // 2) BISHOP NORMAL MOVE (Non-Capture): Sneaky bush rustle + tiptoe footsteps (~560ms)
      // Bishop Sniper captures & Bishop Check neon lasers stay 100% untouched!
      if (move.piece === 'b' && !isCapture) {
        clearPieceMoveTimers();
        setSelectedSquare(null);
        setTargetingUpgrade(null);
        setPieceMoveSequence({
          id: seqId,
          kind: 'bishop_sneak',
          piece: 'b',
          color,
          from,
          to,
          phase: 'act',
        });
        soundEngine.playBishopSneak();

        const tCommit = window.setTimeout(commitMove, 560);
        pieceMoveTimersRef.current = [tCommit];
        return true;
      }

      // 3) KNIGHT: Blocked path -> Jump Arc; Clear path -> L-Walk; Capture -> Silver Fork-Eat ("ham-ham / nom!")
      if (move.piece === 'n') {
        clearPieceMoveTimers();
        setSelectedSquare(null);
        setTargetingUpgrade(null);
        const pathInfo = analyzeKnightPath(chess, from, to);
        const knightKind = pathInfo.blocked ? 'knight_jump' : 'knight_l_walk';

        setPieceMoveSequence({
          id: seqId,
          kind: knightKind,
          piece: 'n',
          color,
          from,
          to,
          phase: 'act',
          ...(isCapture && move.captured
            ? {
                capturedPiece: move.captured,
                capturedColor: opponentColor,
                capturedSquare: to,
              }
            : {}),
          ...(!pathInfo.blocked ? { knightCorner: pathInfo.corner } : {}),
        });

        if (pathInfo.blocked) {
          soundEngine.playKnightJump();
        } else {
          soundEngine.playKnightWalk();
        }

        if (isCapture && move.captured) {
          // 0–560ms: Jump or L-walk -> 560ms eat_1 (top 1/3) -> 840ms eat_2 (middle 1/3) -> 1120ms eat_3 (bottom 1/3 + joy hop) -> 1440ms commit
          const tEat1 = window.setTimeout(() => {
            setPieceMoveSequence((prev) =>
              prev?.id === seqId ? { ...prev, phase: 'eat_1' } : prev,
            );
            soundEngine.playKnightEat();
          }, 560);
          const tEat2 = window.setTimeout(() => {
            setPieceMoveSequence((prev) =>
              prev?.id === seqId ? { ...prev, phase: 'eat_2' } : prev,
            );
          }, 840);
          const tEat3 = window.setTimeout(() => {
            setPieceMoveSequence((prev) =>
              prev?.id === seqId ? { ...prev, phase: 'eat_3' } : prev,
            );
          }, 1120);
          const tCommit = window.setTimeout(commitMove, 1440);
          pieceMoveTimersRef.current = [tEat1, tEat2, tEat3, tCommit];
        } else if (pathInfo.blocked) {
          const tThump = window.setTimeout(() => setShakeKey((k) => k + 1), 560);
          const tCommit = window.setTimeout(commitMove, 700);
          pieceMoveTimersRef.current = [tThump, tCommit];
        } else {
          const tCommit = window.setTimeout(commitMove, 700);
          pieceMoveTimersRef.current = [tCommit];
        }
        return true;
      }

      // 4) ROOK: 1000ms Dust Trail on every move; Capture -> Accelerating Crush & Fling (~840ms)
      if (move.piece === 'r') {
        clearPieceMoveTimers();
        setSelectedSquare(null);
        setTargetingUpgrade(null);
        spawnRookDustTrail(from, to);

        if (isCapture && move.captured) {
          setPieceMoveSequence({
            id: seqId,
            kind: 'rook_crush',
            piece: 'r',
            color,
            from,
            to,
            phase: 'act',
            capturedPiece: move.captured,
            capturedColor: opponentColor,
            capturedSquare: to,
          });
          soundEngine.playRookCrush();

          const tImpact = window.setTimeout(() => {
            setShakeKey((k) => k + 1);
            setPieceMoveSequence((prev) =>
              prev?.id === seqId ? { ...prev, phase: 'finish' } : prev,
            );
          }, 410);
          const tCommit = window.setTimeout(commitMove, 840);
          pieceMoveTimersRef.current = [tImpact, tCommit];
        } else {
          setPieceMoveSequence({
            id: seqId,
            kind: 'rook_slide',
            piece: 'r',
            color,
            from,
            to,
            phase: 'act',
          });
          soundEngine.playRookSlide();

          const tCommit = window.setTimeout(commitMove, 580);
          pieceMoveTimersRef.current = [tCommit];
        }
        return true;
      }

      // 5A) QUEEN CAPTURE: 1s Stare & Fear Tremble -> 0.7s Bottom-to-Top Petrify -> 0.4s Heavy Fall & Shatter -> Thick-Tail Glide & Retract (~2660ms)
      if (move.piece === 'q' && isCapture && move.captured) {
        clearPieceMoveTimers();
        setSelectedSquare(null);
        setTargetingUpgrade(null);
        setPieceMoveSequence({
          id: seqId,
          kind: 'queen_medusa',
          piece: 'q',
          color,
          from,
          to,
          phase: 'stare',
          capturedPiece: move.captured,
          capturedColor: opponentColor,
          capturedSquare: to,
        });
        soundEngine.playQueenHiss();

        // 0–1000ms: 1s Medusa stare + crown snake tongues & hiss while target trembles in fear
        const tHiss2 = window.setTimeout(() => {
          soundEngine.playQueenHiss();
        }, 480);
        // 1000–1700ms: Target stops shaking and smoothly petrifies bottom-to-top
        const tPetrify = window.setTimeout(() => {
          setPieceMoveSequence((prev) =>
            prev?.id === seqId ? { ...prev, phase: 'act' } : prev,
          );
          soundEngine.playQueenMedusa();
        }, 1000);
        // 1700–2100ms: Brief stone freeze, then heavy fall & stone shatter
        const tShatter = window.setTimeout(() => {
          setPieceMoveSequence((prev) =>
            prev?.id === seqId ? { ...prev, phase: 'shatter' } : prev,
          );
        }, 1700);
        const tFallShake = window.setTimeout(() => {
          setShakeKey((k) => k + 1);
        }, 1820);
        // 2100–2620ms: S-curve serpent-tail slither glide + grass slither SFX -> 2620–2800ms: smooth tail retract -> commit
        const tGlide = window.setTimeout(() => {
          setPieceMoveSequence((prev) =>
            prev?.id === seqId ? { ...prev, phase: 'finish' } : prev,
          );
          soundEngine.playSnakeSlither();
        }, 2100);
        const tRetract = window.setTimeout(() => {
          setPieceMoveSequence((prev) =>
            prev?.id === seqId ? { ...prev, phase: 'retract' } : prev,
          );
        }, 2620);
        const tCommit = window.setTimeout(commitMove, 2800);
        pieceMoveTimersRef.current = [
          tHiss2,
          tPetrify,
          tShatter,
          tFallShake,
          tGlide,
          tRetract,
          tCommit,
        ];
        return true;
      }

      // 5B) QUEEN NORMAL MOVE: Medusa stays 100% hidden — standard graceful step walk + retro footsteps (~500ms)
      if (move.piece === 'q' && !isCapture) {
        clearPieceMoveTimers();
        setSelectedSquare(null);
        setTargetingUpgrade(null);
        setPieceMoveSequence({
          id: seqId,
          kind: 'queen_glide',
          piece: 'q',
          color,
          from,
          to,
          phase: 'act',
        });
        soundEngine.playQueenStep();

        const tCommit = window.setTimeout(commitMove, 500);
        pieceMoveTimersRef.current = [tCommit];
        return true;
      }

      return false;
    },
    [clearPieceMoveTimers, spawnRookDustTrail, state.pieceModifiers],
  );

  const handleSquareClick = useCallback(
    (square: Square) => {
      soundEngine.unlock();
      if (state.gameOver || isAnimating || isBotControllingTurn || drawOfferBy !== null) return;

      const chess = new Chess(state.fen);
      const clickedPiece = chess.get(square);

      if (targetingUpgrade) {
        // Explicit warning when trying to stack a real or decoy Gold Mine on an existing mine
        if (
          (targetingUpgrade === 'gold_mine' || targetingUpgrade === 'decoyGoldMine') &&
          clickedPiece?.color === state.turn &&
          (hasModifier(state.pieceModifiers, square, 'gold_mine') ||
            Boolean(state.decoyGoldMines[square]))
        ) {
          soundEngine.playReject();
          pushLocalAlert({
            title: 'MADEN KURULAMAZ!',
            subtitle: 'Bu karede zaten bir maden var!',
            variant: 'warning',
          });
          return;
        }

        // Explicit warning when trying to put Shield on a friendly Gold Mine (or Decoy Gold Mine) pawn
        if (
          targetingUpgrade === 'shield' &&
          clickedPiece?.color === state.turn &&
          (hasModifier(state.pieceModifiers, square, 'gold_mine') ||
            Boolean(state.decoyGoldMines[square]))
        ) {
          soundEngine.playReject();
          pushLocalAlert({
            title: 'KALKAN EKLENEMEZ!',
            subtitle: 'Altın madenine kalkan eklenemez!',
            variant: 'warning',
          });
          return;
        }

        if (canApplyUpgrade(state, square, targetingUpgrade).ok) {
          const isExternalTarget =
            targetingUpgrade === 'landmine' ||
            targetingUpgrade === 'freeze' ||
            targetingUpgrade === 'radar';
          dispatch({ type: 'BUY_UPGRADE', square, upgradeType: targetingUpgrade });
          setTargetingUpgrade(null);
          setSelectedSquare(isExternalTarget ? null : square);
        } else {
          setTargetingUpgrade(null);
        }
        return;
      }

      if (selectedSquare) {
        if (selectedSquare === square) {
          if (!state.doubleStep) {
            setSelectedSquare(null);
          }
          return;
        }

        const matchingMove = legalMoves.find((m) => m.to === square);
        if (matchingMove) {
          clearFreezeForSquares(selectedSquare, square);
          if (needsPromotion(state, selectedSquare, square)) {
            setPendingPromotion({ from: selectedSquare, to: square });
            return;
          }

          if (matchingMove.flags.includes('k') || matchingMove.flags.includes('q')) {
            triggerCastlingAnimation(state.turn, matchingMove.flags.includes('k') ? 'k' : 'q');
            return;
          }

          if (matchingMove.piece === 'b' && Boolean(matchingMove.captured)) {
            triggerBishopSniperAttack(selectedSquare, square);
            return;
          }

          if (triggerPieceMoveAnimation(matchingMove, chess)) {
            return;
          }

          dispatch({ type: 'MAKE_MOVE', from: selectedSquare, to: square });
          setSelectedSquare(null);
          return;
        }

        // Player tried moving selectedSquare to an illegal empty/enemy square -> Turn selected piece into ice statue!
        if (!clickedPiece || clickedPiece.color !== state.turn) {
          triggerFreeze(selectedSquare, 'ILLEGAL MOVE');
          if (!state.doubleStep) {
            setSelectedSquare(null);
          }
          return;
        }
      }

      // Clicking a friendly piece simply selects it (never freezes on initial selection!)
      if (clickedPiece && clickedPiece.color === state.turn) {
        if (state.doubleStep && state.doubleStep.activeSquare !== square) {
          return;
        }
        setSelectedSquare(square);
      } else if (!state.doubleStep) {
        setSelectedSquare(null);
      }
    },
    [
      state,
      isAnimating,
      isBotControllingTurn,
      drawOfferBy,
      targetingUpgrade,
      selectedSquare,
      legalMoves,
      pushLocalAlert,
      triggerBishopSniperAttack,
      triggerCastlingAnimation,
      triggerPieceMoveAnimation,
      triggerFreeze,
      clearFreezeForSquares,
    ],
  );

  /** Triggers one of the 4 custom 1.38s–1.62s pixel-art promotion overlays. */
  const triggerPromotionAnimation = useCallback(
    (square: Square, color: Color, promotedTo: PromotionPiece) => {
      clearPromotionTimers();
      const seqId = `promo_${Date.now()}`;

      setPromotionSequence({
        id: seqId,
        square,
        color,
        promotedTo,
        stage: 'intro',
      });

      if (promotedTo === 'n') {
        // Short screen shake while Knight fork lightning bolts fire
        setShakeKey((k) => k + 1);
      }

      if (promotedTo === 'r') {
        // Rook: Brick-by-brick castle construction (0.0s–1.2s) -> Battlements lock in + pixel dust (1.2s–1.5s)
        const tMorph = window.setTimeout(() => {
          setPromotionSequence((prev) =>
            prev?.id === seqId ? { ...prev, stage: 'morph' } : prev,
          );
          setShakeKey((k) => k + 1);
        }, 1200);

        const tEnd = window.setTimeout(() => {
          setPromotionSequence((prev) => (prev?.id === seqId ? null : prev));
        }, 1500);

        promotionTimersRef.current = [tMorph, tEnd];
      } else {
        // Queen (crown drop), Knight (fork + lightning), Bishop (eye-lasers)
        const introMs = promotedTo === 'q' ? 720 : 760;
        const totalMs = promotedTo === 'q' ? 1380 : 1420;

        const tMorph = window.setTimeout(() => {
          setPromotionSequence((prev) =>
            prev?.id === seqId ? { ...prev, stage: 'morph' } : prev,
          );
          setShakeKey((k) => k + 1);
        }, introMs);

        const tEnd = window.setTimeout(() => {
          setPromotionSequence((prev) => (prev?.id === seqId ? null : prev));
        }, totalMs);

        promotionTimersRef.current = [tMorph, tEnd];
      }
    },
    [clearPromotionTimers],
  );

  const handlePromotionChoice = useCallback(
    (piece: PieceSymbol) => {
      soundEngine.unlock();
      if (!pendingPromotion) return;

      const promoPiece: PromotionPiece =
        piece === 'q' || piece === 'r' || piece === 'n' || piece === 'b' ? piece : 'q';
      const targetHasShield = hasModifier(state.pieceModifiers, pendingPromotion.to, 'shield');

      if (!targetHasShield) {
        lastMoveWasPromotionRef.current = promoPiece;
        triggerPromotionAnimation(pendingPromotion.to, state.turn, promoPiece);
      }

      dispatch({
        type: 'MAKE_MOVE',
        from: pendingPromotion.from,
        to: pendingPromotion.to,
        promotion: promoPiece,
      });
      setPendingPromotion(null);
      setSelectedSquare(null);
    },
    [pendingPromotion, state.pieceModifiers, state.turn, triggerPromotionAnimation],
  );

  const handleSkipDoubleStep = useCallback(() => {
    soundEngine.unlock();
    if (isAnimating || isBotControllingTurn) return;
    dispatch({ type: 'SKIP_DOUBLE_STEP' });
    setSelectedSquare(null);
  }, [isAnimating, isBotControllingTurn]);

  const handleConcedeCheckmateDanger = useCallback(() => {
    soundEngine.unlock();
    if (isAnimating || isBotControllingTurn) return;
    dispatch({ type: 'CONCEDE_CHECKMATE_DANGER' });
    setSelectedSquare(null);
    setTargetingUpgrade(null);
  }, [isAnimating, isBotControllingTurn]);

  const handleInsertCoin = useCallback(() => {
    soundEngine.unlock();
    if (isBotControllingTurn) return;
    if (affordableUpgrades.length === 0) {
      soundEngine.playErrorBuzzer();
      setCoinSlotErrorSeq((n) => n + 1);
      return;
    }
    setMarketFocusSeq((n) => n + 1);
    setQuickBarDismissedKey(null);
    marketWrapperRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [affordableUpgrades.length, isBotControllingTurn]);

  // =========================================================================
  // BOT AI TURN SCHEDULER (All 4 tiers: Easy, Medium, Hard, Extra-Hard Hybrid Stockfish)
  // Uses strictly fair-play visible state, natural 650–1150ms delay, worker cancellation
  // on reset/mode switch, and routes every bot move & purchase through full animations/SFX.
  // =========================================================================
  useEffect(() => {
    if (state.turn !== botColor) {
      botBoughtThisTurnRef.current = false;
    }
    if (view !== 'game' || !isBotControllingTurn || isAnimating || pendingPromotion) {
      clearBotTimer();
      return;
    }

    clearBotTimer();
    const myReqSeq = botRequestSeqRef.current;
    const delayMs = getBotThinkDelayMs(gameMode);

    const executeBotAction = (action: BotAction | null) => {
      if (botRequestSeqRef.current !== myReqSeq || !action) return;

      if (action.type === 'CONCEDE_CHECKMATE_DANGER') {
        botBoughtThisTurnRef.current = false;
        dispatch({ type: 'CONCEDE_CHECKMATE_DANGER' });
        return;
      }

      if (action.type === 'BUY_UPGRADE') {
        botBoughtThisTurnRef.current = true;
        dispatch({
          type: 'BUY_UPGRADE',
          square: action.square,
          upgradeType: action.upgradeType,
        });
        return;
      }

      // MAKE_MOVE: execute through the exact same animation & SFX pipeline as human moves
      botBoughtThisTurnRef.current = false;
      const chess = new Chess(state.fen);
      const legalFrom = getLegalMovesForSquare(state, action.from);
      const matchingMove = legalFrom.find(
        (m) => m.to === action.to && (!m.promotion || m.promotion === (action.promotion ?? 'q')),
      );
      if (!matchingMove) return;

      clearFreezeForSquares(action.from, action.to);

      if (matchingMove.promotion) {
        const promoPiece: PromotionPiece = action.promotion ?? 'q';
        const targetHasShield = hasModifier(state.pieceModifiers, action.to, 'shield');
        if (!targetHasShield) {
          lastMoveWasPromotionRef.current = promoPiece;
          triggerPromotionAnimation(action.to, state.turn, promoPiece);
        }
        dispatch({
          type: 'MAKE_MOVE',
          from: action.from,
          to: action.to,
          promotion: promoPiece,
        });
        return;
      }

      if (matchingMove.flags.includes('k') || matchingMove.flags.includes('q')) {
        triggerCastlingAnimation(state.turn, matchingMove.flags.includes('k') ? 'k' : 'q');
        return;
      }

      if (matchingMove.piece === 'b' && Boolean(matchingMove.captured)) {
        triggerBishopSniperAttack(action.from, action.to);
        return;
      }

      if (triggerPieceMoveAnimation(matchingMove, chess)) {
        return;
      }

      dispatch({
        type: 'MAKE_MOVE',
        from: action.from,
        to: action.to,
      });
    };

    if (gameMode === 'bot-extra-hard') {
      // Run Stockfish MultiPV=5 search in parallel with the 650–1150ms minimum natural delay!
      const waitDelay = new Promise<void>((resolve) => {
        botTimerRef.current = window.setTimeout(() => {
          botTimerRef.current = null;
          resolve();
        }, delayMs);
      });

      const decisionPromise = chooseBotActionAsync(state, gameMode, {
        botColor,
        alreadyBoughtThisTurn: botBoughtThisTurnRef.current,
        memory: botMemoryRef.current,
      });

      void Promise.all([waitDelay, decisionPromise]).then(([, action]) => {
        executeBotAction(action);
      });
    } else {
      botTimerRef.current = window.setTimeout(() => {
        botTimerRef.current = null;
        void chooseBotActionAsync(state, gameMode, {
          botColor,
          alreadyBoughtThisTurn: botBoughtThisTurnRef.current,
          memory: botMemoryRef.current,
        }).then((action) => {
          executeBotAction(action);
        });
      }, delayMs);
    }

    return clearBotTimer;
  }, [
    view,
    isBotControllingTurn,
    isAnimating,
    pendingPromotion,
    gameMode,
    botColor,
    state,
    clearBotTimer,
    clearFreezeForSquares,
    triggerPromotionAnimation,
    triggerCastlingAnimation,
    triggerBishopSniperAttack,
    triggerPieceMoveAnimation,
  ]);

  const handleToggleSound = useCallback(() => {
    soundEngine.unlock();
    setSoundEnabled((prev) => {
      const next = !prev;
      soundEngine.setMuted(!next);
      if (next) {
        soundEngine.playCoin();
      }
      return next;
    });
  }, []);

  return (
    <div
      onPointerDown={() => soundEngine.unlock()}
      onClick={() => soundEngine.unlock()}
      className="min-h-screen text-[#f5f0e1] flex flex-col items-center justify-center py-1.5 px-2 sm:px-4 relative"
    >
      {/* ==============================================================
          VINTAGE 1980s/90s BIG-RED ARCADE CABINET (NEO GEO / CAPCOM STYLE)
          ============================================================== */}
      <div
        data-testid="arcade-cabinet"
        data-view={view}
        data-game-mode={gameMode}
        data-player-color={playerColor}
        data-bot-color={isBotMode ? botColor : 'none'}
        data-board-flipped={isBoardFlipped ? 'true' : 'false'}
        data-bot-turn={isBotTurn ? 'true' : 'false'}
        className="arcade-cabinet rounded-2xl w-full max-w-[1220px] flex flex-col overflow-hidden relative z-10"
      >
        {/* 1. ILLUMINATED VINTAGE MARQUEE HEADER (Cream / Red / Gold) */}
        <header
          data-testid="arcade-marquee"
          className="px-3 sm:px-4 pt-2 pb-1.5 bg-[#991b1b] border-b-[3px] border-[#1c1917]"
        >
          <div className="arcade-marquee rounded-lg px-3 sm:px-5 py-1.5 flex items-center justify-between gap-3">
            {/* Left Vintage Marquee Lamp & Crest */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="w-2.5 h-2.5 rounded-full bg-[#fef08a] shadow-[0_0_8px_#eab308] border border-[#1c1917]" />
              <div className="w-7 h-7 sm:w-8 sm:h-8 bg-[#f5f0e1] border-2 border-[#1c1917] flex items-center justify-center pixel-shadow-sm">
                <PixelSwordIcon className="w-5 h-5" />
              </div>
            </div>

            {/* Center Glowing Vintage Marquee Title */}
            <div className="text-center min-w-0 flex-1 py-0.5">
              <h1 className="font-pixel-title text-xs sm:text-sm md:text-base text-[#fef9c3] tracking-wider leading-tight arcade-marquee-title truncate">
                TACTICAL UPGRADE CHESS
              </h1>
            </div>

            {/* Right Vintage Marquee Badge & Lamp */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:inline-flex items-center px-2 py-1 bg-[#f5f0e1] border-2 border-[#1c1917] font-pixel-title text-[7px] text-[#991b1b]">
                MVS-88
              </span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#fef08a] shadow-[0_0_8px_#eab308] border border-[#1c1917]" />
            </div>
          </div>
        </header>

        {/* 1B. COMPACT IN-GAME STATUS STRIP (Active Mode Badge + MENU + NEW GAME) */}
        {view === 'game' && (
          <div
            data-testid="in-game-status-bar"
            className="px-3 sm:px-4 py-1 bg-[#1c1917] border-b-[2px] border-[#3b3530] flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2">
              <span
                data-testid="active-mode-badge"
                className="px-2.5 py-1 rounded-sm bg-[#292524] border-2 border-[#eab308] text-[#fef08a] font-pixel-title text-[7px] sm:text-[8px] tracking-wide"
              >
                {gameMode === '2p'
                  ? '2P VERSUS'
                  : `${GAME_MODE_OPTIONS.find((o) => o.mode === gameMode)?.label ?? 'VS BOT'} (CPU)`}
              </span>
              {isBotMode && (
                <span className="px-2 py-1 rounded-sm bg-[#171412] border border-[#57534e] text-[#d6cfc2] font-pixel-title text-[7px]">
                  SEN: {COLOR_NAMES_TR[playerColor].toUpperCase()}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {gameMode === '2p' && !state.gameOver && (
                <button
                  type="button"
                  data-testid="offer-draw-btn"
                  disabled={drawOfferBy !== null || isAnimating || isDrawOfferOnCooldown}
                  onClick={handleOfferDraw}
                  title={
                    isDrawOfferOnCooldown
                      ? 'Teklif reddedildi — 1 tam hamle sonra tekrar teklif edebilirsin'
                      : 'Rakibe beraberlik teklif et'
                  }
                  className={[
                    'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border-2 font-pixel-title text-[7px] sm:text-[8px] arcade-btn',
                    drawOfferBy !== null || isAnimating || isDrawOfferOnCooldown
                      ? 'bg-[#292524] border-[#57534e] text-[#78716c] opacity-60 cursor-not-allowed'
                      : 'bg-[#422006] hover:bg-[#713f12] border-[#eab308] text-[#fef08a] cursor-pointer',
                  ].join(' ')}
                >
                  <Handshake className="w-3 h-3 text-[#facc15]" />
                  <span>OFFER DRAW</span>
                </button>
              )}

              <button
                type="button"
                data-testid="in-game-menu-btn"
                onClick={handleReturnToMenu}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#7f1d1d] hover:bg-[#991b1b] border-2 border-[#eab308] text-[#fef9c3] font-pixel-title text-[7px] sm:text-[8px] arcade-btn cursor-pointer"
              >
                <Home className="w-3 h-3 text-[#fef08a]" />
                <span>MENU</span>
              </button>

              <button
                type="button"
                data-testid="in-game-new-game-btn"
                onClick={handleResetGame}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#16a34a] hover:bg-[#22c55e] border-2 border-[#1c1917] text-[#fefce8] font-pixel-title text-[7px] sm:text-[8px] arcade-btn cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>NEW GAME</span>
              </button>
            </div>
          </div>
        )}

        {/* 2. THICK CHARCOAL CRT MONITOR BEZEL & RECESSED PLAYABLE SCREEN */}
        <div className="px-2.5 sm:px-4 py-1.5 bg-[#b91c1c]">
          <div
            data-testid="arcade-crt-bezel"
            className="arcade-crt-bezel rounded-xl p-1.5 sm:p-2 relative"
          >
            {/* Corner metal bezel screws */}
            <span aria-hidden="true" className="hidden sm:block absolute top-1.5 left-1.5 w-1.5 h-1.5 rounded-full bg-[#78716c] border border-[#0c0a09]" />
            <span aria-hidden="true" className="hidden sm:block absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#78716c] border border-[#0c0a09]" />
            <span aria-hidden="true" className="hidden sm:block absolute bottom-1.5 left-1.5 w-1.5 h-1.5 rounded-full bg-[#78716c] border border-[#0c0a09]" />
            <span aria-hidden="true" className="hidden sm:block absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#78716c] border border-[#0c0a09]" />

            {/* Recessed CRT Screen Glass Viewport */}
            <main
              data-testid="arcade-crt-screen"
              className="arcade-crt-screen rounded-lg relative overflow-hidden p-2 sm:p-2.5"
            >
              {/* Ultra-light CRT Scanlines (0.06) + Soft Edge Vignette (strictly pointer-events-none!) */}
              <div
                data-testid="crt-scanlines-overlay"
                aria-hidden="true"
                className="arcade-crt-scanlines absolute inset-0 pointer-events-none z-40"
              />
              <div
                data-testid="crt-vignette-overlay"
                aria-hidden="true"
                className="arcade-crt-vignette absolute inset-0 pointer-events-none z-40"
              />

              {/* Main Viewport inside CRT Screen: Vintage Title Screen OR Active Chess Game */}
              {view === 'menu' ? (
                <TitleScreen
                  initialBotDifficulty={lastBotDifficulty}
                  onStart2P={handleStart2PFromMenu}
                  onStartBot={handleStartBotFromMenu}
                  onOpenHowToPlay={() => setShowRules(true)}
                  onMenuClickSfx={handleMenuClickSfx}
                />
              ) : (
              <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
                {/* Left / Center: Fork Taunt Button + Chessboard (+ Compact 2P Draw Offer Card) + In-Flow Quick Market + Legend */}
                <div className="lg:col-span-7 flex flex-col items-center gap-1.5 relative">
                  {gameMode === '2p' && drawOfferBy && !state.gameOver && (
                    <div
                      data-testid="draw-offer-banner"
                      className="absolute top-2.5 left-1/2 -translate-x-1/2 z-45 w-[92%] max-w-[380px] rounded-md bg-[#211d1a]/95 border-4 border-[#eab308] px-3.5 py-2.5 pixel-shadow-lg animate-pixel-toast"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5 pb-1 border-b-2 border-[#3b3530]">
                        <div className="flex items-center gap-1.5">
                          <Handshake className="w-4 h-4 text-[#facc15] shrink-0" />
                          <span className="font-pixel-title text-[8px] sm:text-[9px] text-[#fef08a] tracking-wide">
                            BERABERLİK TEKLİFİ
                          </span>
                        </div>
                        <span className="px-1.5 py-0.5 bg-[#450a0a] border border-[#eab308] font-pixel-title text-[7px] text-[#fef9c3]">
                          {drawOfferBy === 'w' ? 'BEYAZ (P1)' : 'SİYAH (P2)'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#e7e0d2] mb-2.5">
                        <strong>
                          {drawOfferBy === 'w' ? 'BEYAZ (P1)' : 'SİYAH (P2)'}
                        </strong>{' '}
                        beraberlik teklif etti. Kabul ediyor musun?
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid="accept-draw-btn"
                          onClick={handleAcceptDraw}
                          className="flex-1 py-1.5 px-3 rounded-full bg-[#16a34a] hover:bg-[#22c55e] border-2 border-[#eab308] text-[#fefce8] font-pixel-title text-[8px] arcade-btn cursor-pointer"
                        >
                          ACCEPT
                        </button>
                        <button
                          type="button"
                          data-testid="decline-draw-btn"
                          onClick={handleDeclineDraw}
                          className="flex-1 py-1.5 px-3 rounded-full bg-[#991b1b] hover:bg-[#dc2626] border-2 border-[#1c1917] text-[#fef9c3] font-pixel-title text-[8px] arcade-btn cursor-pointer"
                        >
                          DECLINE
                        </button>
                      </div>
                    </div>
                  )}

                  {showForkTauntButton && state.forkAlert && (
                    <div className="w-full max-w-[min(540px,calc(100vh-308px))] flex items-center justify-between gap-2 px-2.5 py-1 bg-[#450a0a] border-4 border-[#eab308] pixel-shadow-sm animate-pixel-toast">
                      <div className="flex items-center gap-1.5 text-xs text-[#fef08a] min-w-0">
                        <PixelForkIcon className="w-4 h-4 shrink-0" />
                        <span className="truncate">
                          <strong className="font-pixel-title text-[8px] text-[#fb923c]">
                            {COLOR_NAMES_TR[state.forkAlert.color].toUpperCase()} ÇATAL ATTI!
                          </strong>{' '}
                          ({state.forkAlert.knightSquare.toUpperCase()} →{' '}
                          {state.forkAlert.targets.map((s) => s.toUpperCase()).join(', ')})
                        </span>
                      </div>
                      <button
                        type="button"
                        data-testid="fork-taunt-btn"
                        onClick={handleTriggerForkTaunt}
                        className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border-2 text-[#fef9c3] font-pixel-title text-[8px] arcade-btn animate-fork-btn cursor-pointer"
                      >
                        <PixelForkIcon className="w-3.5 h-3.5" />
                        <span>FORK TAUNT!</span>
                      </button>
                    </div>
                  )}

                  <ChessBoard
                    state={state}
                    selectedSquare={selectedSquare}
                    legalMoves={legalMoves}
                    targetingUpgrade={targetingUpgrade}
                    eligibleTargetSquares={eligibleTargetSquares}
                    activeEffects={activeEffects}
                    sniperSequence={sniperSequence}
                    castlingSequence={castlingSequence}
                    promotionSequence={promotionSequence}
                    pieceMoveSequence={pieceMoveSequence}
                    rookDustTrails={rookDustTrails}
                    activeForkTaunt={activeForkTaunt}
                    activeCheckFx={activeCheckFx}
                    activeHeroicFx={activeHeroicFx}
                    showCheckmateSequence={showCheckmateSequence}
                    showDrawSequence={showDrawSequence}
                    frozenSquares={frozenSquares}
                    isAnimating={isAnimating}
                    shakeKey={shakeKey}
                    flipped={isBoardFlipped}
                    viewerColor={viewerColor}
                    theme={theme}
                    onSquareClick={handleSquareClick}
                  />

                  {/* In-flow Fixed-Height Quick Market Bar (directly below board, zero overlap & zero jump) */}
                  <QuickMarketBar
                    turn={state.turn}
                    coins={activeCoins}
                    affordableUpgrades={affordableUpgrades}
                    targetingUpgrade={targetingUpgrade}
                    doubleStepActive={Boolean(state.doubleStep)}
                    gameOver={Boolean(state.gameOver)}
                    dismissedForTurn={quickBarDismissedKey === quickBarTurnKey}
                    onPickUpgrade={handlePickFromQuickBar}
                    onCancelTargeting={() => setTargetingUpgrade(null)}
                    onDismiss={() => setQuickBarDismissedKey(quickBarTurnKey)}
                    onReopen={() => setQuickBarDismissedKey(null)}
                  />

                  {/* Compact Vintage Buff Legend (clean minimal labels) */}
                  <div className="w-full max-w-[min(540px,calc(100vh-308px))] rounded-sm bg-[#211d1a] border-2 border-[#44403c] px-2.5 py-1 flex flex-wrap items-center justify-center sm:justify-between gap-2 text-[11px] text-[#f5f0e1]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-4 h-4 bg-[#1e3a5f] border border-[#38bdf8] inline-flex items-center justify-center p-0.5">
                        <PixelShieldIcon className="w-full h-full" />
                      </span>
                      Kalkan
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-4 h-4 bg-[#422006] border border-[#eab308] inline-flex items-center justify-center p-0.5">
                        <PixelBoltIcon className="w-full h-full" />
                      </span>
                      Çift Adım
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-4 h-4 bg-[#450a0a] border border-[#f87171] inline-flex items-center justify-center p-0.5">
                        <PixelSwordIcon className="w-full h-full" />
                      </span>
                      Zırh Delici
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-4 h-4 bg-[#052e16] border border-[#4ade80] inline-flex items-center justify-center p-0.5">
                        <PixelCoinIcon className="w-full h-full" />
                      </span>
                      Maden
                    </span>
                  </div>
                </div>

                {/* Right Sidebar: Vintage LED Credits, Upgrade Shop, Combat Log (height-bounded to keep 100vh zero-scroll!) */}
                <aside className="lg:col-span-5 flex flex-col gap-2 lg:h-[min(636px,calc(100vh-208px))] lg:overflow-hidden">
                  <PlayerStatusPanel
                    state={state}
                    gameMode={gameMode}
                    botColor={botColor}
                    coinGainByColor={coinGainByColor}
                    inlineAlert={safeInlineAlert}
                    coinDropSeq={coinDropSeq}
                    coinSlotErrorSeq={coinSlotErrorSeq}
                    onInsertCoin={handleInsertCoin}
                    onSkipDoubleStep={handleSkipDoubleStep}
                    onConcedeCheckmateDanger={handleConcedeCheckmateDanger}
                  />

                  <div ref={marketWrapperRef} className="shrink-0">
                    <MarketPanel
                      state={state}
                      viewerColor={viewerColor}
                      isBotTurn={isBotControllingTurn}
                      selectedSquare={selectedSquare}
                      targetingUpgrade={targetingUpgrade}
                      focusPulseSeq={marketFocusSeq}
                      onSelectUpgrade={handleSelectUpgrade}
                      onCancelTargeting={() => setTargetingUpgrade(null)}
                      onRejectedClick={handleRejectedMarketClick}
                    />
                  </div>

                  <EventLogPanel logs={state.logs} />
                </aside>
              </div>
              )}
            </main>
          </div>
        </div>

        {/* 3. VINTAGE ARCADE CONTROL DECK (Red Ball-Top Joystick + Convex Red/Yellow/Green/Blue Push Buttons) */}
        <footer
          data-testid="arcade-control-deck"
          className="arcade-control-deck px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2.5"
        >
          {/* Decorative Retro Red Ball-Top Joystick + Cream Instruction Plate */}
          <div className="hidden md:flex items-center gap-2.5">
            <div
              aria-hidden="true"
              className="w-8 h-8 rounded-full bg-[#12100e] border-2 border-[#57534e] flex items-center justify-center shadow-inner relative"
            >
              <span className="w-4 h-4 rounded-full bg-gradient-to-b from-[#f87171] via-[#dc2626] to-[#7f1d1d] border border-[#1c1917] shadow-[inset_0_2px_2px_rgba(255,255,255,0.5),0_2px_3px_#000]" />
            </div>
            <div className="px-2 py-1 bg-[#f5f0e1] border-2 border-[#1c1917] pixel-shadow-sm">
              <div className="font-pixel-title text-[7px] text-[#991b1b] tracking-wider">
                CONTROL DECK
              </div>
            </div>
          </div>

          {/* Convex Vintage Arcade Push Buttons (Classic Red / Yellow / Green / Blue / Cream) */}
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-2 flex-1">
            {view === 'game' && state.gameOver && gameOverDismissed && (
              <button
                type="button"
                onClick={() => setGameOverDismissed(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#eab308] hover:bg-[#facc15] border-2 border-[#1c1917] text-[#1c1917] font-pixel-title text-[8px] arcade-btn cursor-pointer"
              >
                <PixelCrownIcon className="w-4 h-3" />
                SONUÇ
              </button>
            )}

            {view === 'game' && (
              <>
                <button
                  type="button"
                  onClick={() => setTheme((t) => (t === 'vintage' ? 'emerald' : 'vintage'))}
                  title="Tahta temasını değiştir"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#44403c] hover:bg-[#57534e] border-2 border-[#1c1917] text-[#f5f0e1] text-xs font-bold arcade-btn cursor-pointer"
                >
                  <Palette className="w-3.5 h-3.5 text-[#facc15]" />
                  <span className="hidden sm:inline">
                    {theme === 'vintage' ? 'Vintage Tahta' : 'Zümrüt Tahta'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isBotMode}
                  onClick={() => {
                    if (!isBotMode) setTwoPFlipped((f) => !f);
                  }}
                  title={
                    isBotMode
                      ? 'Bot modunda tahta seçtiğin tarafta sabit kalır'
                      : 'Tahtayı 180° çevir'
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border-2 border-[#1c1917] text-xs font-bold arcade-btn ${
                    isBotMode
                      ? 'bg-[#3b3530] text-[#a8a29e] opacity-60 cursor-not-allowed'
                      : 'bg-[#2563eb] hover:bg-[#3b82f6] text-[#fefce8] cursor-pointer'
                  }`}
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-[#fef08a]" />
                  <span className="hidden sm:inline">Çevir</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleToggleSound}
              title={soundEnabled ? '8-Bit sesleri kapat' : '8-Bit sesleri aç'}
              aria-label={soundEnabled ? 'Sesleri kapat' : 'Sesleri aç'}
              aria-pressed={!soundEnabled}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border-2 border-[#1c1917] font-pixel-title text-[8px] arcade-btn cursor-pointer ${
                soundEnabled
                  ? 'bg-[#dc2626] hover:bg-[#ef4444] text-[#fef9c3]'
                  : 'bg-[#57534e] hover:bg-[#78716c] text-[#e7e5e4]'
              }`}
            >
              {soundEnabled ? (
                <PixelSoundOnIcon className="w-3.5 h-3.5" />
              ) : (
                <PixelSoundOffIcon className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">
                {soundEnabled ? 'SES: AÇIK' : 'SES: KAPALI'}
              </span>
            </button>

            <button
              type="button"
              data-testid="test-sfx-btn"
              onClick={() => {
                soundEngine.unlock();
                if (!soundEnabled) {
                  setSoundEnabled(true);
                  soundEngine.setMuted(false);
                }
                soundEngine.playTestSfx();
              }}
              title="8-bit test sesi çal"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#eab308] hover:bg-[#facc15] border-2 border-[#1c1917] text-[#1c1917] font-pixel-title text-[8px] arcade-btn cursor-pointer"
            >
              <span>TEST SFX</span>
            </button>

            <button
              type="button"
              onClick={() => {
                handleMenuClickSfx();
                setShowRules(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f5f0e1] hover:bg-[#fffbeb] border-2 border-[#1c1917] text-[#1c1917] text-xs font-bold arcade-btn cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#b91c1c]" />
              <span>Kurallar</span>
            </button>

            {view === 'game' && (
              <button
                type="button"
                onClick={handleResetGame}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#16a34a] hover:bg-[#22c55e] border-2 border-[#1c1917] text-[#fefce8] font-pixel-title text-[8px] sm:text-[9px] arcade-btn cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>YENİ OYUN</span>
              </button>
            )}
          </div>
        </footer>
      </div>

      {/* Modals */}
      {view === 'game' && pendingPromotion && (
        <PromotionModal
          color={state.turn}
          onSelect={handlePromotionChoice}
          onCancel={() => setPendingPromotion(null)}
        />
      )}

      {view === 'game' && state.gameOver && gameOverModalReady && !gameOverDismissed && (
        <GameOverModal
          gameOver={state.gameOver}
          turnNumber={state.turnNumber}
          stats={state.stats}
          onNewGame={handleResetGame}
          onMenu={handleReturnToMenu}
          onClose={() => setGameOverDismissed(true)}
        />
      )}

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
    </div>
  );
}

export default App;
