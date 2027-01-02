import React, { useEffect, useMemo, useState } from 'react';
import { Chess, type Move, type Square } from 'chess.js';
import {
  PixelBoltIcon,
  PixelCoinIcon,
  PixelCrosshairIcon,
  PixelCrownIcon,
  PixelForkIcon,
  PixelFreezeIcon,
  PixelGoldMineSvg,
  PixelMineIcon,
  PixelPieceSvg,
  PixelShieldIcon,
  PixelSwordIcon,
  PixelWheelSvg,
} from './PixelPieces';
import {
  GOLD_MINE_MAX_COINS,
  UPGRADE_CATALOG,
  type BoardEffect,
  type BoardTheme,
  type CastlingAnimationState,
  type CheckAlert,
  type Color,
  type ForkAlert,
  type GameState,
  type HeroicMoveAlert,
  type PieceMoveAnimationState,
  type PieceUpgrade,
  type PromotionAnimationState,
  type RookDustTrailEntry,
  type SniperAnimationState,
  type UpgradeType,
} from '../types/game';

export interface FrozenSquareEntry {
  seq: number;
  label: string;
}

interface ChessBoardProps {
  state: GameState;
  selectedSquare: Square | null;
  legalMoves: Move[];
  targetingUpgrade: UpgradeType | null;
  eligibleTargetSquares: Square[];
  activeEffects: BoardEffect[];
  sniperSequence: SniperAnimationState | null;
  castlingSequence: CastlingAnimationState | null;
  promotionSequence: PromotionAnimationState | null;
  pieceMoveSequence: PieceMoveAnimationState | null;
  rookDustTrails: RookDustTrailEntry[];
  activeForkTaunt: ForkAlert | null;
  activeCheckFx: CheckAlert | null;
  activeHeroicFx: HeroicMoveAlert | null;
  showCheckmateSequence: boolean;
  showDrawSequence: boolean;
  frozenSquares: Record<string, FrozenSquareEntry>;
  isAnimating: boolean;
  shakeKey: number;
  flipped: boolean;
  viewerColor: Color;
  theme: BoardTheme;
  onSquareClick: (square: Square) => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

const THEME_CLASSES: Record<
  BoardTheme,
  { light: string; dark: string; lightText: string; darkText: string }
> = {
  vintage: {
    light: 'pixel-tile-vintage-light',
    dark: 'pixel-tile-vintage-dark',
    lightText: 'text-[#5c2f22]',
    darkText: 'text-[#f2e6cf]',
  },
  emerald: {
    light: 'bg-[#d4ead0] pixel-tile-bevel-light',
    dark: 'bg-[#2a664c] pixel-tile-bevel-dark',
    lightText: 'text-[#21523d]',
    darkText: 'text-[#d4ead0]',
  },
  slate: {
    light: 'bg-[#c4cbe0] pixel-tile-bevel-light',
    dark: 'bg-[#393d63] pixel-tile-bevel-dark',
    lightText: 'text-[#272a47]',
    darkText: 'text-[#d8def2]',
  },
};

const TARGET_OVERLAY_BY_ACCENT: Record<string, string> = {
  sky: 'border-[#38bdf8] bg-[#38bdf8]/25',
  amber: 'border-[#facc15] bg-[#facc15]/25',
  rose: 'border-[#fb7185] bg-[#fb7185]/25',
  emerald: 'border-[#4ade80] bg-[#4ade80]/25',
  yellow: 'border-[#facc15] bg-[#facc15]/25',
  orange: 'border-[#f97316] bg-[#f97316]/25',
  cyan: 'border-[#22d3ee] bg-[#22d3ee]/25',
  lime: 'border-[#84cc16] bg-[#84cc16]/25',
};

const PARTICLE_VECTORS: ReadonlyArray<{ px: string; py: string }> = [
  { px: '-24px', py: '-24px' },
  { px: '0px', py: '-30px' },
  { px: '24px', py: '-24px' },
  { px: '30px', py: '0px' },
  { px: '24px', py: '24px' },
  { px: '0px', py: '28px' },
  { px: '-24px', py: '24px' },
  { px: '-30px', py: '0px' },
];

const ICE_DROPLET_VECTORS: ReadonlyArray<{ dx: string; dy: string }> = [
  { dx: '-18px', dy: '14px' },
  { dx: '-10px', dy: '22px' },
  { dx: '0px', dy: '24px' },
  { dx: '12px', dy: '20px' },
  { dx: '20px', dy: '12px' },
  { dx: '-14px', dy: '-10px' },
];

// 20 square pixel particles erupting 360° from the checkmated King
const CHECKMATE_PARTICLES: ReadonlyArray<{
  mx: string;
  my: string;
  color: string;
  size: string;
}> = [
  { mx: '-68px', my: '-62px', color: 'bg-[#ef4444]', size: 'w-2.5 h-2.5' },
  { mx: '-34px', my: '-78px', color: 'bg-[#facc15]', size: 'w-2 h-2' },
  { mx: '0px', my: '-86px', color: 'bg-[#ffffff]', size: 'w-2.5 h-2.5' },
  { mx: '38px', my: '-74px', color: 'bg-[#f97316]', size: 'w-2 h-2' },
  { mx: '72px', my: '-56px', color: 'bg-[#ef4444]', size: 'w-2.5 h-2.5' },
  { mx: '84px', my: '-22px', color: 'bg-[#facc15]', size: 'w-2 h-2' },
  { mx: '88px', my: '12px', color: 'bg-[#ffffff]', size: 'w-2.5 h-2.5' },
  { mx: '74px', my: '48px', color: 'bg-[#f97316]', size: 'w-2 h-2' },
  { mx: '52px', my: '72px', color: 'bg-[#ef4444]', size: 'w-2.5 h-2.5' },
  { mx: '18px', my: '84px', color: 'bg-[#facc15]', size: 'w-2 h-2' },
  { mx: '-20px', my: '82px', color: 'bg-[#f97316]', size: 'w-2.5 h-2.5' },
  { mx: '-56px', my: '68px', color: 'bg-[#ef4444]', size: 'w-2 h-2' },
  { mx: '-78px', my: '42px', color: 'bg-[#ffffff]', size: 'w-2.5 h-2.5' },
  { mx: '-86px', my: '6px', color: 'bg-[#f97316]', size: 'w-2 h-2' },
  { mx: '-80px', my: '-28px', color: 'bg-[#facc15]', size: 'w-2.5 h-2.5' },
  { mx: '-46px', my: '-40px', color: 'bg-[#ffffff]', size: 'w-1.5 h-1.5' },
  { mx: '46px', my: '-38px', color: 'bg-[#facc15]', size: 'w-1.5 h-1.5' },
  { mx: '48px', my: '36px', color: 'bg-[#ef4444]', size: 'w-1.5 h-1.5' },
  { mx: '-44px', my: '38px', color: 'bg-[#f97316]', size: 'w-1.5 h-1.5' },
  { mx: '6px', my: '-52px', color: 'bg-[#ef4444]', size: 'w-2 h-2' },
];

/** Returns grid column & row (0..7) for a square, respecting board flip. */
function getSquareGridPos(square: Square, flipped: boolean): { col: number; row: number } {
  const fileIdx = FILES.indexOf(square[0] as (typeof FILES)[number]);
  const rankIdx = RANKS.indexOf(square[1] as (typeof RANKS)[number]);
  return {
    col: flipped ? 7 - fileIdx : fileIdx,
    row: flipped ? 7 - rankIdx : rankIdx,
  };
}

/** Returns exact square center in 800x800 SVG overlay space. */
function getSquareCenter(square: Square, flipped: boolean): { x: number; y: number } {
  const { col, row } = getSquareGridPos(square, flipped);
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  state,
  selectedSquare,
  legalMoves,
  targetingUpgrade,
  eligibleTargetSquares,
  activeEffects,
  sniperSequence,
  castlingSequence,
  promotionSequence,
  pieceMoveSequence,
  rookDustTrails,
  activeForkTaunt,
  activeCheckFx,
  activeHeroicFx,
  showCheckmateSequence,
  showDrawSequence,
  frozenSquares,
  isAnimating,
  shakeKey,
  flipped,
  viewerColor,
  theme,
  onSquareClick,
}) => {
  const chess = useMemo(() => new Chess(state.fen), [state.fen]);

  // Retro arcade typewriter progression for Draw reason ('PAT...', 'YETERSİZ TAŞ...', etc.)
  const isDrawGameOver = Boolean(state.gameOver && state.gameOver.winner === null);
  const isMutualDraw = state.gameOver?.reason === 'draw_mutual';
  const drawReasonFull = isDrawGameOver
    ? (state.gameOver?.drawReason ?? 'BERABERE...')
    : '';
  const drawReasonHasEllipsis = drawReasonFull.endsWith('...');
  const drawReasonBase = drawReasonHasEllipsis
    ? drawReasonFull.slice(0, -3)
    : drawReasonFull;
  const [drawTypedLen, setDrawTypedLen] = useState(0);

  useEffect(() => {
    if (!showDrawSequence || !drawReasonBase) {
      setDrawTypedLen(0);
      return;
    }
    setDrawTypedLen(0);
    let idx = 0;
    const timerId = window.setInterval(() => {
      idx += 1;
      setDrawTypedLen(idx);
      if (idx >= drawReasonBase.length) {
        window.clearInterval(timerId);
      }
    }, 62);
    return () => window.clearInterval(timerId);
  }, [showDrawSequence, drawReasonBase]);

  const forkTargetSet = useMemo(
    () => new Set(activeForkTaunt?.targets ?? []),
    [activeForkTaunt],
  );

  const legalMoveMap = useMemo(() => {
    const map = new Map<Square, Move>();
    for (const m of legalMoves) {
      map.set(m.to, m);
    }
    return map;
  }, [legalMoves]);

  const eligibleSet = useMemo(() => new Set(eligibleTargetSquares), [eligibleTargetSquares]);

  const checkedKingSquare = useMemo(() => {
    if (!state.inCheck) return null;
    for (const row of chess.board()) {
      for (const cell of row) {
        if (cell && cell.type === 'k' && cell.color === state.turn) {
          return cell.square;
        }
      }
    }
    return null;
  }, [chess, state.inCheck, state.turn]);

  // En Passant celebratory center banner effect
  const enPassantFx = useMemo(
    () => activeEffects.find((fx) => fx.kind === 'en_passant') ?? null,
    [activeEffects],
  );

  // Compute Bishop Check Neon Laser SVG geometry (from Bishop center to checked King center)
  const bishopLaserGeometry = useMemo(() => {
    if (!activeCheckFx?.bishopLaserFrom) return null;
    const start = getSquareCenter(activeCheckFx.bishopLaserFrom, flipped);
    const end = getSquareCenter(activeCheckFx.kingSquare, flipped);
    return { start, end };
  }, [activeCheckFx, flipped]);

  // Compute Sniper SVG line, muzzle flash, and ricochet geometry
  const sniperGeometry = useMemo(() => {
    if (!sniperSequence) return null;
    const start = getSquareCenter(sniperSequence.from, flipped);
    const end = getSquareCenter(sniperSequence.to, flipped);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;

    const muzzleX = start.x + ux * 32;
    const muzzleY = start.y + uy * 32;

    const ricochetX = end.x + (-uy * 0.72 - ux * 0.65) * 95;
    const ricochetY = end.y + (ux * 0.72 - uy * 0.65) * 95;

    return {
      start,
      end,
      muzzleX,
      muzzleY,
      ricochetX,
      ricochetY,
    };
  }, [sniperSequence, flipped]);

  // Compute Castling 2-stage overlay coordinates (King walk + Wheeled Rook roll)
  const castlingOverlay = useMemo(() => {
    if (!castlingSequence) return null;
    const kFrom = getSquareGridPos(castlingSequence.kingFrom, flipped);
    const kMid = getSquareGridPos(castlingSequence.kingMid, flipped);
    const kTo = getSquareGridPos(castlingSequence.kingTo, flipped);
    const rFrom = getSquareGridPos(castlingSequence.rookFrom, flipped);
    const rTo = getSquareGridPos(castlingSequence.rookTo, flipped);

    const kingStep1Dx = `${(kMid.col - kFrom.col) * 100}%`;
    const kingStep2Dx = `${(kTo.col - kMid.col) * 100}%`;
    const rookRollDx = `${(rTo.col - rFrom.col) * 100}%`;
    // Dust trails BEHIND the rolling Rook (opposite sign of movement)
    const dustDirSign = rTo.col > rFrom.col ? -1 : 1;

    return {
      kFrom,
      kMid,
      kTo,
      rFrom,
      rTo,
      kingStep1Dx,
      kingStep2Dx,
      rookRollDx,
      dustDirSign,
    };
  }, [castlingSequence, flipped]);

  // Compute Promotion overlay square coordinates (row 0 -> top edge -1, row 7 -> bottom edge +1)
  const promotionOverlay = useMemo(() => {
    if (!promotionSequence) return null;
    const pos = getSquareGridPos(promotionSequence.square, flipped);
    const edgeDirY = pos.row === 0 ? -1 : 1;
    return { pos, edgeDirY };
  }, [promotionSequence, flipped]);

  // Compute Piece Move & Capture overlay coordinates (Pawn, Knight, Rook, Queen)
  const pieceMoveOverlay = useMemo(() => {
    if (!pieceMoveSequence) return null;
    const fromPos = getSquareGridPos(pieceMoveSequence.from, flipped);
    const toPos = getSquareGridPos(pieceMoveSequence.to, flipped);
    const capPos = pieceMoveSequence.capturedSquare
      ? getSquareGridPos(pieceMoveSequence.capturedSquare, flipped)
      : toPos;
    const cornerPos = pieceMoveSequence.knightCorner
      ? getSquareGridPos(pieceMoveSequence.knightCorner, flipped)
      : null;

    const dxPct = `${(toPos.col - fromPos.col) * 100}%`;
    const dyPct = `${(toPos.row - fromPos.row) * 100}%`;
    const cornerDxPct = cornerPos ? `${(cornerPos.col - fromPos.col) * 100}%` : dxPct;
    const cornerDyPct = cornerPos ? `${(cornerPos.row - fromPos.row) * 100}%` : dyPct;

    // Normalized travel direction for Rook crush-fling vector
    const dirX = Math.sign(toPos.col - fromPos.col);
    const dirY = Math.sign(toPos.row - fromPos.row);
    const flingX = `${(dirX !== 0 ? dirX : 1) * 125}%`;
    const flingY = `${(dirY !== 0 ? dirY : -0.45) * 125}%`;

    const fromCenter = getSquareCenter(pieceMoveSequence.from, flipped);
    const toCenter = getSquareCenter(pieceMoveSequence.to, flipped);
    // Angle pointing directly BEHIND the piece's travel direction (for Queen's trailing serpent tail)
    const tailAngleDeg =
      Math.atan2(fromPos.row - toPos.row, fromPos.col - toPos.col) * (180 / Math.PI);

    // Perpendicular unit normal for Medusa Queen's S-curve slither glide (capture only)
    const dCol = toPos.col - fromPos.col;
    const dRow = toPos.row - fromPos.row;
    const dist = Math.hypot(dCol, dRow) || 1;
    const slitherWaveX = `${((-dRow / dist) * 24).toFixed(1)}%`;
    const slitherWaveY = `${((dCol / dist) * 24).toFixed(1)}%`;

    return {
      fromPos,
      toPos,
      capPos,
      dxPct,
      dyPct,
      cornerDxPct,
      cornerDyPct,
      dirX,
      dirY,
      flingX,
      flingY,
      fromCenter,
      toCenter,
      tailAngleDeg,
      slitherWaveX,
      slitherWaveY,
    };
  }, [pieceMoveSequence, flipped]);

  const displayRanks = flipped ? [...RANKS].reverse() : RANKS;
  const displayFiles = flipped ? [...FILES].reverse() : FILES;
  const palette = THEME_CLASSES[theme];

  return (
    <div
      className="relative w-full max-w-[min(540px,calc(100vh-308px))] mx-auto select-none"
      data-flipped={flipped ? 'true' : 'false'}
      data-viewer-color={viewerColor}
      data-sniper-phase={sniperSequence?.phase ?? 'idle'}
      data-castling-phase={castlingSequence?.phase ?? 'idle'}
      data-promotion-phase={
        promotionSequence
          ? `${promotionSequence.promotedTo}:${promotionSequence.stage}`
          : 'idle'
      }
      data-move-anim={
        pieceMoveSequence
          ? `${pieceMoveSequence.kind}:${pieceMoveSequence.phase}`
          : 'idle'
      }
    >
      {/* Arcade Cabinet Outer Bezel with Screen Shake (Mega-shake on Checkmate!) */}
      <div
        key={showCheckmateSequence ? `mate-shake-${shakeKey}` : shakeKey}
        className={`rounded-sm p-1.5 sm:p-2 bg-[#24201d] border-4 border-[#44403c] pixel-shadow-lg ${
          showCheckmateSequence
            ? 'animate-board-mega-shake'
            : shakeKey > 0
              ? 'animate-board-shake'
              : ''
        }`}
      >
        {/* Targeting Mode Banner */}
        {targetingUpgrade && (
          <div className="mb-2 px-3 py-1.5 rounded-none bg-[#292524] border-2 border-[#eab308] flex items-center justify-between gap-2 text-xs">
            <span className="font-pixel-body font-bold text-[#f5f0e1]">
              <span className="text-[#4ade80] uppercase">
                [{UPGRADE_CATALOG[targetingUpgrade].name}]
              </span>{' '}
              {targetingUpgrade === 'landmine'
                ? 'kendi yarı sahandan boş bir kare seç!'
                : targetingUpgrade === 'freeze' || targetingUpgrade === 'radar'
                  ? 'hedef rakip taşını seç!'
                  : 'uygulanacak parlayan taşını seç!'}
            </span>
            <span className="text-[#d6cfc2] text-[11px]">İptal: boş kare</span>
          </div>
        )}

        {/* Relative wrapper for 8x8 Grid + Sniper Overlay + En Passant Banner */}
        <div className="relative">
          <div className="grid grid-cols-8 aspect-square w-full rounded-none overflow-visible border-4 border-[#06040d]">
            {displayRanks.map((rank, rIdx) =>
              displayFiles.map((file, fIdx) => {
                const sq = `${file}${rank}` as Square;
                const fileIndex = FILES.indexOf(file);
                const rankIndex = RANKS.indexOf(rank);
                const isLight = (fileIndex + rankIndex) % 2 === 0;

                const piece = chess.get(sq);
                const modifiers: PieceUpgrade[] = state.pieceModifiers[sq] ?? [];
                const hasShield = modifiers.some((m) => m.type === 'shield');
                const hasDoubleStep = modifiers.some((m) => m.type === 'double_step');
                const hasArmorPiercing = modifiers.some((m) => m.type === 'armor_piercing');
                const goldMine = modifiers.find((m) => m.type === 'gold_mine');

                // SECRET BLUFF RULE: Shield, Armor Piercing & Double Step are ONLY visible to viewerColor's own pieces
                // (in 2P mode viewerColor === state.turn; in VS BOT modes viewerColor === playerColor so bot secrets NEVER leak!),
                // OR if viewerColor scanned this enemy piece with Spy/Radar!
                const isOwnerActiveTurn = Boolean(piece && piece.color === viewerColor);
                const isRadarRevealedPiece = state.radarReveals[viewerColor].squares.includes(sq);
                const isRadarRevealedMine = state.radarReveals[viewerColor].mines.includes(sq);
                const visibleShield = hasShield && (isOwnerActiveTurn || isRadarRevealedPiece);
                const visibleDoubleStep = hasDoubleStep && (isOwnerActiveTurn || isRadarRevealedPiece);
                const visibleArmorPiercing =
                  hasArmorPiercing && (isOwnerActiveTurn || isRadarRevealedPiece);

                // Secret landmine: visible ONLY to viewerColor's own mines, OR to viewerColor via Radar
                const landmineEntry = state.landmines[sq];
                const visibleOwnerMine = Boolean(
                  landmineEntry && landmineEntry.owner === viewerColor,
                );
                const visibleRevealedEnemyMine = Boolean(
                  landmineEntry && landmineEntry.owner !== viewerColor && isRadarRevealedMine,
                );

                // Bluff Decoy Gold Mine (pawn transformation): identical to real Gold Mine for opponent; owner (viewerColor) sees faint "?" & dashed border; Radar exposes it as fake!
                const decoyEntry = piece?.type === 'p' ? state.decoyGoldMines[sq] : undefined;
                const isOwnerDecoy = Boolean(decoyEntry && decoyEntry.owner === viewerColor);
                const isRadarExposedDecoy = Boolean(
                  decoyEntry &&
                    decoyEntry.owner !== viewerColor &&
                    state.radarReveals[viewerColor].decoys.includes(sq),
                );

                // Freeze Trap / Mine Stun: persistent 1-turn translucent blue ice crystal block
                const trapFrozenEntry = piece ? state.frozenByTrap[sq] : undefined;

                // Tooltip also strictly filters secret buffs so opponent hovering leaks zero info
                const visibleModifiersForTooltip = modifiers.filter((m) => {
                  if (
                    m.type === 'shield' ||
                    m.type === 'armor_piercing' ||
                    m.type === 'double_step'
                  ) {
                    return isOwnerActiveTurn || isRadarRevealedPiece;
                  }
                  return true;
                });

                const isSelected = selectedSquare === sq;
                const legalMove = legalMoveMap.get(sq);
                const isLegalTarget = Boolean(legalMove);
                const isCaptureTarget = Boolean(legalMove?.captured);
                const isLastFrom = state.lastMove?.from === sq;
                const isLastTo = state.lastMove?.to === sq;
                const isDoubleStepActive = state.doubleStep?.activeSquare === sq;
                const isCheckedKing = checkedKingSquare === sq;
                const isUpgradeTarget = targetingUpgrade !== null && eligibleSet.has(sq);

                // Bishop Sniper square roles
                const isSniperShooter = sniperSequence?.from === sq;
                const isSniperTarget = sniperSequence?.to === sq;
                const isSniperAiming = isSniperTarget && sniperSequence?.phase === 'aim';
                const isSniperFiring = sniperSequence?.phase === 'fire';

                // Active VFX on this square
                const sqEffects = activeEffects.filter((fx) => fx.square === sq);
                const isRecoiling =
                  activeEffects.some(
                    (fx) => fx.kind === 'shield_break' && fx.secondarySquare === sq,
                  ) ||
                  (isSniperShooter && isSniperFiring);
                const shieldBreakFx = sqEffects.find((fx) => fx.kind === 'shield_break');
                const armorPierceFx = sqEffects.find((fx) => fx.kind === 'armor_pierce');
                const captureFx = sqEffects.find((fx) => fx.kind === 'points_gain');
                const mineCompleteFx = sqEffects.find((fx) => fx.kind === 'gold_mine_complete');
                const mineRaidFx = sqEffects.find((fx) => fx.kind === 'gold_mine_raid');
                const mineExplosionFx = sqEffects.find((fx) => fx.kind === 'mine_explosion');
                const decoyTriggeredFx = sqEffects.find((fx) => fx.kind === 'decoy_triggered');
                const freezeTrapFx = sqEffects.find((fx) => fx.kind === 'freeze_trap');
                const radarScanFx = sqEffects.find((fx) => fx.kind === 'radar_scan');
                const iceThawFx = sqEffects.find((fx) => fx.kind === 'ice_thaw');
                const upgradeFx = sqEffects.find((fx) => {
                  if (fx.kind !== 'upgrade_applied') return false;
                  if (
                    fx.upgradeType === 'shield' ||
                    fx.upgradeType === 'armor_piercing' ||
                    fx.upgradeType === 'double_step'
                  ) {
                    return isOwnerActiveTurn;
                  }
                  if (fx.upgradeType === 'landmine') {
                    return visibleOwnerMine;
                  }
                  return true;
                });
                const floatingLabelFx = sqEffects.find((fx) => {
                  if (
                    !fx.label ||
                    fx.kind === 'en_passant' ||
                    fx.kind === 'mine_explosion' ||
                    fx.kind === 'decoy_triggered' ||
                    fx.kind === 'freeze_trap' ||
                    fx.kind === 'radar_scan'
                  ) {
                    return false;
                  }
                  if (
                    fx.kind === 'upgrade_applied' &&
                    (fx.upgradeType === 'shield' ||
                      fx.upgradeType === 'armor_piercing' ||
                      fx.upgradeType === 'double_step')
                  ) {
                    return isOwnerActiveTurn;
                  }
                  if (fx.kind === 'upgrade_applied' && fx.upgradeType === 'landmine') {
                    return visibleOwnerMine;
                  }
                  return true;
                });

                const sniperFireBurst = isSniperTarget && isSniperFiring;
                const burstFx =
                  shieldBreakFx ?? armorPierceFx ?? mineRaidFx ?? mineCompleteFx ?? captureFx;

                const showRankLabel = fIdx === 0;
                const showFileLabel = rIdx === 7;
                const isGoldMinePiece =
                  piece?.type === 'p' && (Boolean(goldMine) || Boolean(decoyEntry));
                const goldMineStored = goldMine
                  ? (goldMine.storedCoins ?? 0)
                  : decoyEntry
                    ? decoyEntry.fakeStoredCoins
                    : 0;
                const goldMineMax = goldMine?.maxCoins ?? GOLD_MINE_MAX_COINS;
                const isForkTauntKnight = activeForkTaunt?.knightSquare === sq;
                const isForkTauntTarget = forkTargetSet.has(sq);
                const isCheckFlashKing = activeCheckFx?.kingSquare === sq;
                const isCheckmatedKing =
                  state.gameOver?.reason === 'checkmate' &&
                  state.gameOver.checkmatedKingSquare === sq;
                const isHiddenForCastling =
                  castlingSequence !== null &&
                  (castlingSequence.kingFrom === sq || castlingSequence.rookFrom === sq);
                const isHiddenForPromotion =
                  promotionSequence !== null && promotionSequence.square === sq;
                const moveCapturedSq =
                  pieceMoveSequence?.capturedSquare ?? pieceMoveSequence?.to;
                const isKnightEatPhase =
                  pieceMoveSequence !== null &&
                  (pieceMoveSequence.phase === 'eat_1' ||
                    pieceMoveSequence.phase === 'eat_2' ||
                    pieceMoveSequence.phase === 'eat_3');
                const isHiddenForMoveAnim =
                  pieceMoveSequence !== null &&
                  (pieceMoveSequence.from === sq ||
                    (moveCapturedSq === sq &&
                      (pieceMoveSequence.kind === 'pawn_katana' ||
                        pieceMoveSequence.kind === 'queen_medusa' ||
                        ((pieceMoveSequence.kind === 'knight_jump' ||
                          pieceMoveSequence.kind === 'knight_l_walk') &&
                          isKnightEatPhase) ||
                        (pieceMoveSequence.kind === 'rook_crush' &&
                          pieceMoveSequence.phase === 'finish'))));
                const frozenEntry = piece ? frozenSquares[sq] : undefined;

                return (
                  <button
                    key={sq}
                    type="button"
                    onClick={() => onSquareClick(sq)}
                    data-square={sq}
                    data-gold-mine={isGoldMinePiece ? 'true' : undefined}
                    data-gold-mine-stored={isGoldMinePiece ? String(goldMineStored) : undefined}
                    data-frozen={frozenEntry ? String(frozenEntry.seq) : undefined}
                    title={
                      isGoldMinePiece
                        ? `${sq.toUpperCase()}: Altın Madeni (${goldMineStored}/${goldMineMax} Coin • Ele geçirilirse +${1 + goldMineStored} Coin ganimet)`
                        : visibleModifiersForTooltip.length > 0
                          ? `${sq.toUpperCase()}: ${visibleModifiersForTooltip
                              .map((m) => UPGRADE_CATALOG[m.type].name)
                              .join(', ')}`
                          : sq.toUpperCase()
                    }
                    className={[
                      'relative aspect-square w-full flex items-center justify-center rounded-none bg-transparent focus:outline-none [isolation:isolate]',
                      isAnimating ? 'cursor-wait' : 'cursor-pointer',
                      isSelected ? 'z-10' : '',
                      isSniperShooter ? 'z-10' : '',
                      isDoubleStepActive ? 'z-10' : '',
                      isUpgradeTarget ? 'z-20' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    {/* Isolated Square Tile Layer (sibling of piece SVG so force-dark / browser filters never invert pieces) */}
                    <span
                      aria-hidden="true"
                      className={[
                        'absolute inset-0 pointer-events-none z-0',
                        isLight ? palette.light : palette.dark,
                        isSelected ? 'shadow-[inset_0_0_0_4px_#facc15]' : '',
                        isSniperShooter ? 'shadow-[inset_0_0_0_4px_#facc15]' : '',
                        !isSelected && !isSniperShooter && (isLastFrom || isLastTo)
                          ? state.lastMove?.intercepted
                            ? 'after:absolute after:inset-0 after:bg-[#38bdf8]/30 after:pointer-events-none'
                            : 'after:absolute after:inset-0 after:bg-[#facc15]/28 after:pointer-events-none'
                          : '',
                        isDoubleStepActive
                          ? 'shadow-[inset_0_0_0_4px_#f59e0b] after:absolute after:inset-0 after:bg-[#f59e0b]/25'
                          : '',
                        isCheckedKing
                          ? 'shadow-[inset_0_0_0_4px_#ef4444] after:absolute after:inset-0 after:bg-[#dc2626]/60'
                          : '',
                        targetingUpgrade && !isUpgradeTarget
                          ? 'after:absolute after:inset-0 after:bg-[#06040d]/45'
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    />
                    {/* Targeting Mode Blinking Pixel Frame */}
                    {isUpgradeTarget && targetingUpgrade && (
                      <span
                        className={`absolute inset-0.5 border-4 border-dashed animate-pixel-target pointer-events-none ${
                          TARGET_OVERLAY_BY_ACCENT[UPGRADE_CATALOG[targetingUpgrade].accent]
                        }`}
                      />
                    )}

                    {/* Shield Blinking Blue Pixel Aura (OWNER ONLY) */}
                    {piece && visibleShield && (
                      <span className="absolute inset-1 animate-pixel-aura pointer-events-none z-10" />
                    )}

                    {/* Armor Piercing Crimson Pixel Frame (OWNER ONLY) */}
                    {piece && visibleArmorPiercing && !visibleShield && (
                      <span className="absolute inset-1 border-2 border-[#fb7185] pointer-events-none z-10" />
                    )}

                    {/* Legal Move Square Pixel Marker (Non-Capture) */}
                    {isLegalTarget && !isCaptureTarget && (
                      <span className="w-[26%] h-[26%] bg-[#0d0a1a]/65 border-2 border-[#fef9c3]/80 pointer-events-none z-10" />
                    )}

                    {/* Legal Capture Pixel Frame (Always uniform red — never leaks enemy hidden shield!) */}
                    {isCaptureTarget && (
                      <span className="absolute inset-1 border-4 border-[#ef4444] bg-[#ef4444]/15 pointer-events-none z-20" />
                    )}

                    {/* 16x16 Pixel Art Piece OR Transformed Gold Mine Sprite (+ Ice Statue / Fallen King Overlays) */}
                    {piece && !isHiddenForCastling && !isHiddenForPromotion && !isHiddenForMoveAnim && (
                      <div
                        key={frozenEntry ? `piece-frozen-${frozenEntry.seq}` : 'piece-normal'}
                        data-checkmated-king={isCheckmatedKing ? 'true' : undefined}
                        className={[
                          'relative z-10 w-[82%] h-[82%] opacity-100 mix-blend-normal [isolation:isolate]',
                          isCheckmatedKing
                            ? 'animate-king-topple'
                            : frozenEntry
                              ? 'animate-piece-freeze'
                              : (isSelected || isForkTauntKnight) && !isGoldMinePiece
                                ? 'animate-pixel-bounce'
                                : '',
                          isRecoiling ? 'animate-pixel-recoil' : '',
                          sniperFireBurst && !sniperSequence?.willBeBlocked
                            ? 'animate-sniper-hit'
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        style={{ filter: 'none', mixBlendMode: 'normal', opacity: 1 }}
                      >
                        {isGoldMinePiece ? (
                          <PixelGoldMineSvg color={piece.color} />
                        ) : (
                          <PixelPieceSvg type={piece.type} color={piece.color} />
                        )}

                        {/* Separate Charred Ash King Overlay after Checkmate explosion */}
                        {isCheckmatedKing && (
                          <span
                            data-testid="charred-king-overlay"
                            aria-hidden="true"
                            className="absolute inset-0 z-20 pointer-events-none animate-king-charred"
                          >
                            <PixelPieceSvg type="k" color={piece.color} charred />
                          </span>
                        )}

                        {/* Exact Piece Silhouette Ice Sculpture climbing bottom-to-top via clip-path */}
                        {frozenEntry && (
                          <span
                            data-testid={`frozen-overlay-${sq}`}
                            aria-hidden="true"
                            className="absolute inset-0 z-20 pointer-events-none animate-ice-statue"
                          >
                            {isGoldMinePiece ? (
                              <PixelGoldMineSvg color={piece.color} ice />
                            ) : (
                              <PixelPieceSvg type={piece.type} color={piece.color} ice />
                            )}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Checkmate 8-Bit Explosion Core, 20 Pixel Particles & Flying Spinning Crown */}
                    {isCheckmatedKing && showCheckmateSequence && (
                      <span
                        data-testid="checkmate-explosion"
                        aria-hidden="true"
                        className="absolute inset-0 z-35 flex items-center justify-center pointer-events-none overflow-visible"
                      >
                        {/* Stage 1: Rapidly expanding bright blast core */}
                        <span className="absolute w-7 h-7 sm:w-9 sm:h-9 animate-checkmate-core" />

                        {/* Stage 2: 20 colorful square pixel blast particles */}
                        {CHECKMATE_PARTICLES.map((p, i) => (
                          <span
                            key={i}
                            style={
                              {
                                '--mx': p.mx,
                                '--my': p.my,
                              } as React.CSSProperties
                            }
                            className={`absolute border border-[#06040d] animate-checkmate-particle ${p.size} ${p.color}`}
                          />
                        ))}

                        {/* Stage 2: Spinning pixel crown launching off the fallen King */}
                        <span
                          data-testid="flying-crown"
                          className="absolute w-6 h-5 sm:w-8 sm:h-6 animate-flying-crown"
                        >
                          <PixelCrownIcon className="w-full h-full" />
                        </span>
                      </span>
                    )}

                    {/* Thaw Droplets & Floating ILLEGAL MOVE Badge (Square background stays completely untouched) */}
                    {piece && frozenEntry && (
                      <span
                        key={`ice-fx-${frozenEntry.seq}`}
                        aria-hidden="true"
                        className="absolute inset-0 z-30 pointer-events-none overflow-visible"
                      >
                        {/* Thaw / melt icy water pixel droplets (1.8s–2.4s) */}
                        <span className="absolute inset-0 flex items-center justify-center">
                          {ICE_DROPLET_VECTORS.map((vec, i) => (
                            <span
                              key={i}
                              style={
                                {
                                  '--dx': vec.dx,
                                  '--dy': vec.dy,
                                } as React.CSSProperties
                              }
                              className={`absolute w-1.5 h-1.5 border border-[#0369a1] animate-ice-droplet ${
                                i % 2 === 0 ? 'bg-[#bae6fd]' : 'bg-[#ffffff]'
                              }`}
                            />
                          ))}
                        </span>

                        {/* Floating ILLEGAL MOVE retro pixel text */}
                        <span
                          data-testid={`illegal-move-label-${sq}`}
                          className={[
                            'absolute -top-2 z-40 whitespace-nowrap px-1.5 py-0.5 bg-[#082f49] border-2 border-[#bae6fd] text-[#f0f9ff] font-pixel-title text-[7px] sm:text-[8px] pixel-shadow-sm animate-pixel-float',
                            fIdx === 0
                              ? 'left-10 sm:left-14'
                              : fIdx === 7
                                ? '-left-2 sm:-left-4'
                                : 'left-1/2',
                          ].join(' ')}
                        >
                          {frozenEntry.label}
                        </span>
                      </span>
                    )}

                    {/* Knight FORK!!! Dual Silver Pixel Forks Overlay (separate layer, never touches piece colors) */}
                    {isForkTauntKnight && (
                      <span
                        data-testid="knight-dual-forks"
                        aria-hidden="true"
                        className="absolute inset-0 z-30 pointer-events-none overflow-visible"
                      >
                        <span className="absolute -left-2 -top-2 w-6 h-6 sm:w-7 sm:h-7 animate-fork-wave-left">
                          <PixelForkIcon className="w-full h-full" />
                        </span>
                        <span className="absolute -right-2 -top-2 w-6 h-6 sm:w-7 sm:h-7 animate-fork-wave-right">
                          <PixelForkIcon className="w-full h-full" />
                        </span>
                      </span>
                    )}

                    {/* Knight FORK!!! Threatened Target Flash Overlay */}
                    {isForkTauntTarget && (
                      <span
                        data-testid={`fork-target-${sq}`}
                        aria-hidden="true"
                        className="absolute inset-0 z-25 pointer-events-none animate-fork-target"
                      />
                    )}

                    {/* Checked King Flashing Red Pixel Frame Overlay (separate layer) */}
                    {isCheckFlashKing && (
                      <span
                        key={`check-king-${activeCheckFx?.id}`}
                        data-testid={`check-king-flash-${sq}`}
                        aria-hidden="true"
                        className="absolute inset-0 z-25 pointer-events-none animate-check-king-flash"
                      />
                    )}

                    {/* Bishop Sniper Crosshair Lock on Target Square */}
                    {(isSniperAiming || (isSniperTarget && isSniperFiring)) && (
                      <span
                        key={`crosshair-${sniperSequence?.id}`}
                        className="absolute inset-0.5 z-40 pointer-events-none flex items-center justify-center animate-sniper-lock"
                      >
                        <PixelCrosshairIcon className="w-[92%] h-[92%] drop-shadow-[0_0_4px_rgba(239,68,68,0.95)]" />
                      </span>
                    )}

                    {/* Pixel Buff Badges on Piece Corners */}
                    {piece && visibleShield && (
                      <span
                        title="Kalkan Aktif (Gizli)"
                        className="absolute top-0.5 right-0.5 z-20 flex items-center justify-center w-4 h-4 sm:w-5 sm:h-5 bg-[#0c2340] border-2 border-[#38bdf8] p-0.5"
                      >
                        <PixelShieldIcon className="w-full h-full" />
                      </span>
                    )}

                    {piece && visibleDoubleStep && (
                      <span
                        data-testid={`buff-double-step-${sq}`}
                        title="Çift Adım"
                        className={`absolute top-0.5 left-0.5 z-20 flex items-center justify-center w-4 h-4 sm:w-5 sm:h-5 bg-[#291b07] border-2 border-[#facc15] p-0.5 ${
                          isDoubleStepActive ? 'animate-pixel-bounce' : ''
                        }`}
                      >
                        <PixelBoltIcon className="w-full h-full" />
                      </span>
                    )}

                    {piece && visibleArmorPiercing && (
                      <span
                        title="Zırh Delici (Gizli)"
                        className="absolute bottom-0.5 right-0.5 z-20 flex items-center justify-center w-4 h-4 sm:w-5 sm:h-5 bg-[#2d0a16] border-2 border-[#fb7185] p-0.5"
                      >
                        <PixelSwordIcon className="w-full h-full" />
                      </span>
                    )}

                    {/* Gold Mine / Decoy Gold Mine 4-Pip Vault Meter + X/4 Counter (Identical for opponent!) */}
                    {piece && (goldMine || decoyEntry) && (
                      <>
                        <span
                          aria-hidden="true"
                          className="absolute top-0.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-[2px] px-1 py-[2px] bg-[#06040d] border border-[#facc15]/80 pointer-events-none"
                        >
                          {Array.from({ length: goldMineMax }).map((_, pipIdx) => (
                            <span
                              key={pipIdx}
                              className={`w-1.5 h-1.5 sm:w-2 sm:h-1.5 ${
                                pipIdx < goldMineStored
                                  ? 'bg-[#facc15]'
                                  : 'bg-[#2c224a]'
                              }`}
                            />
                          ))}
                        </span>

                        <span
                          title={`Altın Madeni (${goldMineStored}/${goldMineMax} Coin • Ele geçirilirse +${1 + goldMineStored} Coin ganimet)`}
                          className="absolute bottom-0.5 left-0.5 z-20 flex items-center gap-0.5 px-1 h-4 sm:h-5 bg-[#082619] border-2 border-[#4ade80] text-[#fef08a] font-pixel-title text-[7px] sm:text-[8px] leading-none"
                        >
                          <span className="inline-block animate-pixel-coin-spin">
                            <PixelCoinIcon className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                          </span>
                          <span>
                            {goldMineStored}/{goldMineMax}
                          </span>
                        </span>
                      </>
                    )}

                    {/* Owner-only subtle "?" & dashed border on Decoy Gold Mine pawn; Radar-only "SAHTE?" for scanner */}
                    {decoyEntry && isOwnerDecoy && !isHiddenForMoveAnim && (
                      <>
                        <span
                          aria-hidden="true"
                          className="absolute inset-0.5 z-20 border-2 border-dashed border-[#facc15]/70 pointer-events-none"
                        />
                        <span
                          data-testid={`decoy-owner-badge-${sq}`}
                          title="Sahte Maden (Rakip bunu gerçek Altın Madeni sanır)"
                          className="absolute top-0.5 right-0.5 z-25 w-4 h-4 bg-[#1c1917]/85 border border-[#facc15]/80 text-[#facc15] font-pixel-title text-[8px] leading-none flex items-center justify-center pointer-events-none"
                        >
                          ?
                        </span>
                      </>
                    )}

                    {decoyEntry && isRadarExposedDecoy && !isHiddenForMoveAnim && (
                      <>
                        <span
                          aria-hidden="true"
                          className="absolute inset-0.5 z-25 border-2 border-dashed border-[#84cc16] bg-[#84cc16]/10 pointer-events-none"
                        />
                        <span
                          data-testid={`decoy-revealed-${sq}`}
                          title="Radar Tespiti: Bu bir Sahte Maden!"
                          className="absolute top-0.5 right-0.5 z-30 px-1 py-0.5 bg-[#1a2e05] border border-[#84cc16] text-[#bef264] font-pixel-title text-[6px] leading-none pointer-events-none"
                        >
                          SAHTE?
                        </span>
                      </>
                    )}

                    {/* Decoy Gold Mine Triggered Smoke Puff & Floating "SAHTE!" Text */}
                    {decoyTriggeredFx && (
                      <span
                        key={decoyTriggeredFx.id}
                        data-testid={`decoy-triggered-${sq}`}
                        aria-hidden="true"
                        className="absolute inset-0 z-35 flex items-center justify-center pointer-events-none overflow-hidden"
                      >
                        <svg
                          viewBox="0 0 16 16"
                          shapeRendering="crispEdges"
                          className="absolute inset-0 w-full h-full animate-decoy-smoke"
                        >
                          <rect x="4" y="3" width="8" height="5" fill="#e7e5e4" />
                          <rect x="2" y="6" width="12" height="5" fill="#d6d3d1" />
                          <rect x="5" y="4" width="6" height="3" fill="#ffffff" />
                          <rect x="4" y="10" width="8" height="3" fill="#a8a29e" />
                        </svg>
                      </span>
                    )}
                    {decoyTriggeredFx && (
                      <span
                        key={`label-${decoyTriggeredFx.id}`}
                        data-testid={`decoy-label-${sq}`}
                        aria-hidden="true"
                        className="absolute top-1/4 left-1/2 z-40 px-2 py-0.5 bg-[#292524] border-2 border-[#facc15] text-[#fef08a] font-pixel-title text-[8px] sm:text-[9px] whitespace-nowrap pointer-events-none pixel-shadow-sm animate-decoy-text"
                      >
                        SAHTE!
                      </span>
                    )}

                    {/* Secret Owner Landmine (faint icon visible ONLY to owner on their turn) */}
                    {visibleOwnerMine && (
                      <span
                        data-testid={`landmine-owner-${sq}`}
                        title="Gizli Mayın (Sadece sen görebilirsin)"
                        className="absolute inset-0 z-15 flex items-center justify-center pointer-events-none"
                      >
                        <PixelMineIcon className="w-6 h-6 sm:w-7 sm:h-7 opacity-65 drop-shadow-[0_1px_0_#06040d]" />
                      </span>
                    )}

                    {/* Enemy Landmine Revealed via Radar (visible ONLY to scanning player on their turn) */}
                    {visibleRevealedEnemyMine && (
                      <span
                        data-testid={`landmine-revealed-${sq}`}
                        title="Radar ile Tespit Edilen Rakip Mayını!"
                        className="absolute inset-1 z-25 flex items-center justify-center border-2 border-dashed border-[#84cc16] bg-[#84cc16]/15 pointer-events-none"
                      >
                        <PixelMineIcon className="w-6 h-6 sm:w-7 sm:h-7 opacity-90 drop-shadow-[0_0_4px_#84cc16]" />
                      </span>
                    )}

                    {/* Persistent Freeze Trap / Mine Stun Translucent Pixel-Art Ice Crystal Block (1 turn) */}
                    {piece && trapFrozenEntry && !isHiddenForMoveAnim && (
                      <span
                        data-testid={`trap-frozen-${sq}`}
                        data-trap-source={trapFrozenEntry.source}
                        aria-hidden="true"
                        className={`absolute inset-0.5 z-25 pointer-events-none overflow-hidden ${
                          freezeTrapFx ? 'animate-freeze-cage-snap' : ''
                        }`}
                      >
                        <svg
                          viewBox="0 0 16 16"
                          shapeRendering="crispEdges"
                          className="w-full h-full"
                        >
                          {/* Translucent blue pixel ice block */}
                          <rect x="1" y="2" width="14" height="13" fill="#38bdf8" fillOpacity="0.32" />
                          {/* Crisp glacial pixel border */}
                          <rect x="1" y="2" width="14" height="1" fill="#bae6fd" fillOpacity="0.92" />
                          <rect x="1" y="14" width="14" height="1" fill="#0284c7" fillOpacity="0.95" />
                          <rect x="1" y="2" width="1" height="13" fill="#7dd3fc" fillOpacity="0.88" />
                          <rect x="14" y="2" width="1" height="13" fill="#0284c7" fillOpacity="0.88" />
                          {/* Top crystal spikes */}
                          <rect x="3" y="0" width="2" height="2" fill="#e0f2fe" fillOpacity="0.92" />
                          <rect x="8" y="1" width="2" height="1" fill="#bae6fd" fillOpacity="0.9" />
                          <rect x="11" y="0" width="2" height="2" fill="#e0f2fe" fillOpacity="0.92" />
                          {/* Diagonal icy crystal shine streaks */}
                          <rect x="3" y="4" width="2" height="1" fill="#ffffff" fillOpacity="0.82" />
                          <rect x="4" y="5" width="2" height="1" fill="#e0f2fe" fillOpacity="0.72" />
                          <rect x="10" y="9" width="2" height="1" fill="#ffffff" fillOpacity="0.78" />
                          <rect x="11" y="10" width="2" height="1" fill="#bae6fd" fillOpacity="0.7" />
                        </svg>
                        <span className="absolute top-0.5 right-0.5 w-3.5 h-3.5 bg-[#083344]/90 border border-[#38bdf8] flex items-center justify-center p-0.5">
                          <PixelFreezeIcon className="w-full h-full" />
                        </span>
                      </span>
                    )}

                    {/* Ice Thaw Shatter Burst (when 1-turn freeze expires cleanly) */}
                    {iceThawFx && (
                      <span
                        key={iceThawFx.id}
                        data-testid={`ice-thaw-${sq}`}
                        aria-hidden="true"
                        className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none overflow-hidden animate-ice-thaw"
                      >
                        <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className="w-full h-full">
                          <rect x="2" y="2" width="3" height="3" fill="#bae6fd" />
                          <rect x="11" y="3" width="3" height="2" fill="#38bdf8" />
                          <rect x="3" y="11" width="2" height="3" fill="#7dd3fc" />
                          <rect x="11" y="10" width="3" height="3" fill="#e0f2fe" />
                        </svg>
                      </span>
                    )}

                    {/* Landmine 8-Bit Explosion & Rising Smoke Overlay (strictly pointer-events-none & overflow-hidden) */}
                    {mineExplosionFx && (
                      <span
                        key={mineExplosionFx.id}
                        data-testid={`mine-explosion-${sq}`}
                        aria-hidden="true"
                        className="absolute inset-0 z-35 flex items-center justify-center pointer-events-none overflow-hidden"
                      >
                        <svg
                          viewBox="0 0 16 16"
                          shapeRendering="crispEdges"
                          className="absolute inset-0 w-full h-full animate-mine-blast"
                        >
                          <rect x="2" y="2" width="12" height="12" fill="#ef4444" fillOpacity="0.45" />
                          <rect x="5" y="1" width="6" height="14" fill="#f97316" />
                          <rect x="1" y="5" width="14" height="6" fill="#f97316" />
                          <rect x="3" y="3" width="10" height="10" fill="#facc15" />
                          <rect x="5" y="5" width="6" height="6" fill="#fef9c3" />
                          <rect x="7" y="7" width="2" height="2" fill="#ffffff" />
                        </svg>
                        <svg
                          viewBox="0 0 16 16"
                          shapeRendering="crispEdges"
                          className="absolute inset-0 w-full h-full animate-mine-smoke"
                        >
                          <rect x="4" y="2" width="4" height="3" fill="#d6d3d1" />
                          <rect x="8" y="3" width="4" height="3" fill="#a8a29e" />
                          <rect x="2" y="6" width="5" height="4" fill="#78716c" />
                          <rect x="9" y="6" width="5" height="4" fill="#a8a29e" />
                        </svg>
                      </span>
                    )}

                    {/* Spy / Radar Retro Green-Yellow Sweeping Ring Overlay */}
                    {radarScanFx && (
                      <span
                        key={radarScanFx.id}
                        data-testid={`radar-scan-${sq}`}
                        aria-hidden="true"
                        className="absolute inset-0 z-35 flex items-center justify-center pointer-events-none overflow-hidden animate-radar-ring"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          shapeRendering="crispEdges"
                          className="w-full h-full"
                        >
                          <circle
                            cx="12"
                            cy="12"
                            r="10"
                            fill="#22c55e"
                            fillOpacity="0.18"
                            stroke="#84cc16"
                            strokeWidth="1.6"
                          />
                          <circle
                            cx="12"
                            cy="12"
                            r="6"
                            fill="none"
                            stroke="#22c55e"
                            strokeWidth="1"
                            strokeDasharray="2 2"
                          />
                          <line x1="12" y1="2" x2="12" y2="22" stroke="#22c55e" strokeWidth="0.8" strokeOpacity="0.6" />
                          <line x1="2" y1="12" x2="22" y2="12" stroke="#22c55e" strokeWidth="0.8" strokeOpacity="0.6" />
                          <g className="animate-radar-sweep">
                            <line x1="12" y1="12" x2="12" y2="2" stroke="#facc15" strokeWidth="2" />
                            <rect x="11" y="2" width="2" height="2" fill="#fef08a" />
                          </g>
                        </svg>
                      </span>
                    )}

                    {/* Shield Break Blue Pixel Flash */}
                    {(shieldBreakFx || (sniperFireBurst && sniperSequence?.willBeBlocked)) && (
                      <span className="absolute inset-0 animate-pixel-shield-flash pointer-events-none z-30" />
                    )}

                    {/* Armor Pierce Crimson Pixel Flash + Diagonal Sword Slash & Toppled Enemy Piece */}
                    {(armorPierceFx || (sniperFireBurst && sniperSequence?.willPierce)) && (
                      <span className="absolute inset-0 animate-pixel-pierce-flash pointer-events-none z-30" />
                    )}

                    {armorPierceFx && (
                      <span
                        key={`slash-${armorPierceFx.id}`}
                        aria-hidden="true"
                        className="absolute inset-0 z-35 flex items-center justify-center pointer-events-none overflow-visible"
                      >
                        {/* Defeated enemy piece toppling sideways from the sword strike */}
                        {armorPierceFx.capturedPiece && armorPierceFx.capturedColor && (
                          <span
                            data-testid="pierced-piece-topple"
                            className="absolute w-[76%] h-[76%] animate-sword-topple"
                          >
                            <PixelPieceSvg
                              type={armorPierceFx.capturedPiece}
                              color={armorPierceFx.capturedColor}
                            />
                          </span>
                        )}

                        {/* Razor-sharp diagonal 8-bit pixel sword slash arc */}
                        <svg
                          data-testid="sword-slash-fx"
                          viewBox="0 0 32 32"
                          shapeRendering="crispEdges"
                          className="absolute -inset-2 w-[calc(100%+1rem)] h-[calc(100%+1rem)] animate-sword-slash"
                        >
                          <line x1="3" y1="29" x2="29" y2="3" stroke="#991b1b" strokeWidth="7" />
                          <line x1="4" y1="28" x2="28" y2="4" stroke="#ef4444" strokeWidth="4.5" />
                          <line x1="5" y1="27" x2="27" y2="5" stroke="#fef9c3" strokeWidth="2.2" />
                          <rect x="24" y="2" width="4" height="4" fill="#ffffff" />
                          <rect x="4" y="24" width="3" height="3" fill="#facc15" />
                        </svg>
                      </span>
                    )}

                    {/* Upgrade Equipped Pixel Flash */}
                    {upgradeFx && (
                      <span className="absolute inset-0 animate-pixel-upgrade pointer-events-none z-30" />
                    )}

                    {/* Exploding 8-Bit Pixel Particles */}
                    {(burstFx || sniperFireBurst) && (
                      <span
                        key={`particles-${burstFx?.id ?? sniperSequence?.id}`}
                        className="absolute inset-0 flex items-center justify-center pointer-events-none z-30 overflow-visible"
                      >
                        {PARTICLE_VECTORS.map((vec, i) => {
                          const isBlueSpark =
                            burstFx?.kind === 'shield_break' ||
                            (sniperFireBurst && sniperSequence?.willBeBlocked);
                          const isCrimsonSpark =
                            burstFx?.kind === 'armor_pierce' ||
                            (sniperFireBurst && sniperSequence?.willPierce);

                          const colorClass = isBlueSpark
                            ? i % 2 === 0
                              ? 'bg-[#38bdf8]'
                              : 'bg-[#e0f2fe]'
                            : isCrimsonSpark
                              ? i % 2 === 0
                                ? 'bg-[#fb7185]'
                                : 'bg-[#fef08a]'
                              : i % 2 === 0
                                ? 'bg-[#facc15]'
                                : 'bg-[#f97316]';
                          return (
                            <span
                              key={i}
                              style={
                                {
                                  '--px': vec.px,
                                  '--py': vec.py,
                                } as React.CSSProperties
                              }
                              className={`absolute w-1.5 h-1.5 sm:w-2 sm:h-2 border border-[#06040d] animate-pixel-particle ${colorClass}`}
                            />
                          );
                        })}
                      </span>
                    )}

                    {/* Floating Retro Combat / Coin Text */}
                    {floatingLabelFx && (
                      <span
                        key={floatingLabelFx.id}
                        className={[
                          'absolute top-1/4 z-40 whitespace-nowrap px-2 py-1 border-2 border-[#06040d] font-pixel-title text-[8px] sm:text-[10px] tracking-tight inline-flex items-center gap-1 pointer-events-none pixel-shadow-sm animate-pixel-float',
                          fIdx === 0
                            ? 'left-8 sm:left-12'
                            : fIdx === 7
                              ? 'left-0'
                              : 'left-1/2',
                          floatingLabelFx.kind === 'shield_break'
                            ? 'bg-[#38bdf8] text-[#06040d]'
                            : floatingLabelFx.kind === 'armor_pierce'
                              ? 'bg-[#f43f5e] text-[#fff1f2]'
                              : floatingLabelFx.kind === 'gold_mine_raid'
                                ? 'bg-[#dc2626] text-[#fef08a] border-[#facc15]'
                                : floatingLabelFx.kind === 'gold_mine_complete'
                                  ? 'bg-[#facc15] text-[#06040d] border-[#fef9c3]'
                                  : floatingLabelFx.kind === 'gold_mine_payout'
                                    ? 'bg-[#facc15] text-[#06040d]'
                                    : floatingLabelFx.kind === 'double_step_trigger'
                                      ? 'bg-[#f59e0b] text-[#06040d]'
                                      : floatingLabelFx.kind === 'upgrade_applied'
                                        ? 'bg-[#4ade80] text-[#06040d]'
                                        : 'bg-[#facc15] text-[#06040d]',
                        ].join(' ')}
                      >
                        <span>{floatingLabelFx.label}</span>
                        {floatingLabelFx.coinsAmount !== undefined && (
                          <PixelCoinIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                        )}
                      </span>
                    )}

                    {/* Coordinate Labels */}
                    {showRankLabel && (
                      <span
                        className={`absolute top-0.5 left-1 font-pixel-title text-[7px] sm:text-[8px] leading-none pointer-events-none opacity-85 ${
                          isLight ? palette.lightText : palette.darkText
                        }`}
                      >
                        {rank}
                      </span>
                    )}
                    {showFileLabel && (
                      <span
                        className={`absolute bottom-0.5 right-1 font-pixel-title text-[7px] sm:text-[8px] leading-none pointer-events-none opacity-85 ${
                          isLight ? palette.lightText : palette.darkText
                        }`}
                      >
                        {file}
                      </span>
                    )}
                  </button>
                );
              }),
            )}
          </div>

          {/* ==============================================================
              EN PASSANT!!! BIG GOLDEN/NEON RETRO BANNER OVER BOARD CENTER
              ============================================================== */}
          {enPassantFx && (
            <div
              key={enPassantFx.id}
              data-testid="en-passant-banner"
              className="absolute left-1/2 top-1/2 z-40 pointer-events-none animate-en-passant"
            >
              <div className="px-4 py-2.5 bg-[#1b1038] border-4 border-[#facc15] pixel-shadow-lg flex flex-col items-center gap-1">
                <span className="font-pixel-title text-sm sm:text-lg text-[#fef08a] tracking-wider drop-shadow-[0_3px_0_#ea580c] whitespace-nowrap">
                  EN PASSANT!!!
                </span>
                <span className="inline-flex items-center gap-1.5 font-pixel-title text-[10px] sm:text-xs text-[#4ade80]">
                  <span>+2 COIN BONUS</span>
                  <PixelCoinIcon className="w-4 h-4" />
                </span>
              </div>
            </div>
          )}

          {/* ==============================================================
              KNIGHT FORK!!! BIG FIERY RETRO TAUNT BANNER OVER BOARD CENTER
              ============================================================== */}
          {activeForkTaunt && (
            <div
              key={activeForkTaunt.id}
              data-testid="fork-taunt-banner"
              className={`absolute left-1/2 z-40 pointer-events-none animate-fork-banner ${
                activeCheckFx ? 'top-[66%]' : 'top-1/2'
              }`}
            >
              <div className="px-5 py-3 bg-[#2a0810] border-4 border-[#facc15] pixel-shadow-lg flex flex-col items-center gap-1.5">
                <div className="flex items-center gap-2.5">
                  <PixelForkIcon className="w-6 h-6 sm:w-7 sm:h-7" />
                  <span className="font-pixel-title text-lg sm:text-2xl text-[#fef08a] tracking-widest drop-shadow-[0_4px_0_#dc2626] whitespace-nowrap">
                    FORK!!!
                  </span>
                  <PixelForkIcon className="w-6 h-6 sm:w-7 sm:h-7 scale-x-[-1]" />
                </div>
                <span className="font-pixel-title text-[9px] sm:text-[10px] text-[#fb923c] whitespace-nowrap">
                  {activeForkTaunt.targets.length} TAŞ ÇATALDA!
                </span>
              </div>
            </div>
          )}

          {/* ==============================================================
              ROOK PIXEL DUST TRAIL OVERLAY (Fades out cleanly at 1000ms)
              ============================================================== */}
          {rookDustTrails.length > 0 && (
            <div
              data-testid="rook-dust-trail-overlay"
              aria-hidden="true"
              className="absolute inset-0 z-25 pointer-events-none overflow-hidden"
            >
              {rookDustTrails.map((entry) => {
                const pos = getSquareGridPos(entry.square, flipped);
                return (
                  <div
                    key={entry.id}
                    data-testid="rook-dust-puff"
                    style={{
                      left: `${pos.col * 12.5}%`,
                      top: `${pos.row * 12.5}%`,
                      width: '12.5%',
                      height: '12.5%',
                    }}
                    className="absolute flex items-center justify-center"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      shapeRendering="crispEdges"
                      style={{ animationDelay: `${entry.delayMs}ms` }}
                      className="w-[74%] h-[74%] animate-rook-trail-dust"
                    >
                      <rect x="2" y="9" width="4" height="4" fill="#d6cfc2" />
                      <rect x="3" y="8" width="3" height="2" fill="#f5f0e1" />
                      <rect x="7" y="7" width="5" height="5" fill="#a8a29e" />
                      <rect x="8" y="6" width="3" height="3" fill="#e7e0d2" />
                      <rect x="11" y="10" width="3" height="3" fill="#d6cfc2" />
                      <rect x="5" y="12" width="4" height="2" fill="#78716c" />
                      <rect x="2" y="6" width="2" height="2" fill="#e7e0d2" />
                    </svg>
                  </div>
                );
              })}
            </div>
          )}

          {/* ==============================================================
              CUSTOM PIECE MOVE & CAPTURE OVERLAY (PAWN, KNIGHT, ROOK, QUEEN)
              Strictly pointer-events-none & overflow-hidden, zero text bubbles
              ============================================================== */}
          {pieceMoveSequence && pieceMoveOverlay && (
            <div
              data-testid="piece-move-overlay"
              data-move-kind={pieceMoveSequence.kind}
              data-move-phase={pieceMoveSequence.phase}
              aria-hidden="true"
              className="absolute inset-0 z-35 pointer-events-none overflow-hidden"
            >
              {/* 1A) PAWN NINJA 2-SQUARE TELEPORT: Smoke cloud on `from` -> Materialize on `to` */}
              {pieceMoveSequence.kind === 'pawn_ninja_dash' && (
                <>
                  <div
                    style={{
                      left: `${pieceMoveOverlay.fromPos.col * 12.5}%`,
                      top: `${pieceMoveOverlay.fromPos.row * 12.5}%`,
                      width: '12.5%',
                      height: '12.5%',
                    }}
                    className="absolute flex items-center justify-center"
                  >
                    {pieceMoveSequence.phase === 'act' && (
                      <div className="w-[82%] h-[82%] animate-ninja-vanish">
                        <PixelPieceSvg type="p" color={pieceMoveSequence.color} />
                      </div>
                    )}
                    <svg
                      data-testid="pawn-ninja-smoke"
                      viewBox="0 0 16 16"
                      shapeRendering="crispEdges"
                      className="absolute w-[95%] h-[95%] animate-ninja-smoke"
                    >
                      <rect x="5" y="2" width="6" height="3" fill="#f5f5f4" />
                      <rect x="2" y="4" width="12" height="6" fill="#e7e5e4" />
                      <rect x="4" y="3" width="8" height="4" fill="#ffffff" />
                      <rect x="1" y="7" width="14" height="4" fill="#d6d3d1" />
                      <rect x="3" y="10" width="10" height="3" fill="#a8a29e" />
                      <rect x="6" y="5" width="4" height="3" fill="#ffffff" />
                      <rect x="3" y="5" width="2" height="2" fill="#ffffff" />
                      <rect x="11" y="6" width="2" height="2" fill="#f5f5f4" />
                    </svg>
                  </div>

                  {pieceMoveSequence.phase === 'finish' && (
                    <div
                      style={{
                        left: `${pieceMoveOverlay.toPos.col * 12.5}%`,
                        top: `${pieceMoveOverlay.toPos.row * 12.5}%`,
                        width: '12.5%',
                        height: '12.5%',
                      }}
                      className="absolute flex items-center justify-center"
                    >
                      <div
                        data-testid="pawn-ninja-appear"
                        className="w-[82%] h-[82%] animate-ninja-appear"
                      >
                        <PixelPieceSvg type="p" color={pieceMoveSequence.color} />
                      </div>
                      <svg
                        viewBox="0 0 16 16"
                        shapeRendering="crispEdges"
                        className="absolute w-[82%] h-[82%] opacity-65 animate-ninja-smoke"
                      >
                        <rect x="3" y="11" width="10" height="3" fill="#e7e5e4" />
                        <rect x="5" y="10" width="6" height="2" fill="#ffffff" />
                      </svg>
                    </div>
                  )}
                </>
              )}

              {/* 1B) PAWN KATANA CAPTURE: Silver Katana Slash -> Target Cut -> Pawn Advances */}
              {pieceMoveSequence.kind === 'pawn_katana' && (
                <>
                  {pieceMoveSequence.phase === 'act' && (
                    <div
                      style={{
                        left: `${pieceMoveOverlay.capPos.col * 12.5}%`,
                        top: `${pieceMoveOverlay.capPos.row * 12.5}%`,
                        width: '12.5%',
                        height: '12.5%',
                      }}
                      className="absolute flex items-center justify-center"
                    >
                      {pieceMoveSequence.capturedPiece && pieceMoveSequence.capturedColor && (
                        <div className="w-[82%] h-[82%] animate-katana-victim">
                          <PixelPieceSvg
                            type={pieceMoveSequence.capturedPiece}
                            color={pieceMoveSequence.capturedColor}
                          />
                        </div>
                      )}
                      <svg
                        data-testid="pawn-katana-slash"
                        viewBox="0 0 24 24"
                        shapeRendering="crispEdges"
                        className="absolute -inset-1 w-[calc(100%+0.5rem)] h-[calc(100%+0.5rem)] animate-katana-slash"
                      >
                        <line x1="2" y1="22" x2="22" y2="2" stroke="#94a3b8" strokeWidth="4.5" />
                        <line x1="3" y1="21" x2="21" y2="3" stroke="#f8fafc" strokeWidth="2.4" />
                        <rect x="19" y="1" width="3" height="3" fill="#ffffff" />
                        <rect x="3" y="18" width="2" height="2" fill="#e2e8f0" />
                      </svg>
                    </div>
                  )}

                  <div
                    style={
                      {
                        left: `${pieceMoveOverlay.fromPos.col * 12.5}%`,
                        top: `${pieceMoveOverlay.fromPos.row * 12.5}%`,
                        width: '12.5%',
                        height: '12.5%',
                        '--mx': pieceMoveOverlay.dxPct,
                        '--my': pieceMoveOverlay.dyPct,
                      } as React.CSSProperties
                    }
                    className={`absolute flex items-center justify-center ${
                      pieceMoveSequence.phase === 'finish' ? 'animate-piece-glide-fast' : ''
                    }`}
                  >
                    <div className="relative w-[82%] h-[82%]">
                      <PixelPieceSvg type="p" color={pieceMoveSequence.color} />
                      {pieceMoveSequence.phase === 'act' && (
                        <svg
                          data-testid="pawn-katana-blade"
                          viewBox="0 0 16 16"
                          shapeRendering="crispEdges"
                          className="absolute -right-2 -top-2 w-7 h-7 animate-katana-swing"
                        >
                          <rect x="11" y="1" width="2" height="2" fill="#ffffff" />
                          <rect x="9" y="3" width="2" height="2" fill="#f8fafc" />
                          <rect x="7" y="5" width="2" height="2" fill="#e2e8f0" />
                          <rect x="5" y="7" width="2" height="2" fill="#cbd5e1" />
                          <rect x="3" y="8" width="3" height="1" fill="#eab308" />
                          <rect x="4" y="9" width="2" height="2" fill="#1c1917" />
                          <rect x="2" y="11" width="2" height="2" fill="#44403c" />
                        </svg>
                      )}
                    </div>
                  </div>
                </>
              )}

              {/* 2) BISHOP SNEAK (Non-Capture): Subtle Rustling Pixel Bush/Leaves + Quiet Glide */}
              {pieceMoveSequence.kind === 'bishop_sneak' && (
                <>
                  {/* Subtle rustling leaf tufts on origin & destination */}
                  {[pieceMoveOverlay.fromPos, pieceMoveOverlay.toPos].map((bPos, idx) => (
                    <div
                      key={idx}
                      data-testid={idx === 0 ? 'bishop-sneak-bush' : undefined}
                      style={{
                        left: `${bPos.col * 12.5}%`,
                        top: `${bPos.row * 12.5}%`,
                        width: '12.5%',
                        height: '12.5%',
                      }}
                      className="absolute flex items-end justify-center pb-1 z-10"
                    >
                      <svg
                        viewBox="0 0 18 10"
                        shapeRendering="crispEdges"
                        style={{ animationDelay: `${idx * 170}ms` }}
                        className="w-[74%] h-[42%] animate-bush-rustle"
                      >
                        <rect x="2" y="5" width="4" height="4" fill="#15803d" stroke="#1c1917" strokeWidth="0.6" />
                        <rect x="3" y="4" width="3" height="2" fill="#22c55e" />
                        <rect x="7" y="3" width="5" height="6" fill="#166534" stroke="#1c1917" strokeWidth="0.6" />
                        <rect x="8" y="2" width="3" height="3" fill="#4ade80" />
                        <rect x="12" y="5" width="4" height="4" fill="#15803d" stroke="#1c1917" strokeWidth="0.6" />
                        <rect x="13" y="4" width="2" height="2" fill="#22c55e" />
                      </svg>
                    </div>
                  ))}

                  {/* Smooth sneaky diagonal Bishop glide */}
                  <div
                    data-testid="bishop-sneak-piece"
                    style={
                      {
                        left: `${pieceMoveOverlay.fromPos.col * 12.5}%`,
                        top: `${pieceMoveOverlay.fromPos.row * 12.5}%`,
                        width: '12.5%',
                        height: '12.5%',
                        '--mx': pieceMoveOverlay.dxPct,
                        '--my': pieceMoveOverlay.dyPct,
                      } as React.CSSProperties
                    }
                    className="absolute flex items-center justify-center z-20 animate-bishop-sneak-glide"
                  >
                    <div className="w-[82%] h-[82%]">
                      <PixelPieceSvg type="b" color={pieceMoveSequence.color} />
                    </div>
                  </div>
                </>
              )}

              {/* 3A/3B) KNIGHT 3-BITE EATING OVERLAY (Small Silver Fork taking 1/3 -> 1/3 -> 1/3) */}
              {(pieceMoveSequence.kind === 'knight_jump' ||
                pieceMoveSequence.kind === 'knight_l_walk') &&
                (pieceMoveSequence.phase === 'eat_1' ||
                  pieceMoveSequence.phase === 'eat_2' ||
                  pieceMoveSequence.phase === 'eat_3') &&
                (() => {
                  const bitePhase = pieceMoveSequence.phase;
                  const remainClip =
                    bitePhase === 'eat_1'
                      ? 'inset(33% 0 0 0)'
                      : bitePhase === 'eat_2'
                        ? 'inset(67% 0 0 0)'
                        : null;
                  const morselClip =
                    bitePhase === 'eat_1'
                      ? 'inset(0 0 67% 0)'
                      : bitePhase === 'eat_2'
                        ? 'inset(33% 0 33% 0)'
                        : 'inset(67% 0 0 0)';
                  const forkTopPct =
                    bitePhase === 'eat_1' ? '6%' : bitePhase === 'eat_2' ? '26%' : '46%';

                  return (
                    <div
                      data-testid="knight-eat-stage"
                      data-bite-phase={bitePhase}
                      style={{
                        left: `${pieceMoveOverlay.toPos.col * 12.5}%`,
                        top: `${pieceMoveOverlay.toPos.row * 12.5}%`,
                        width: '12.5%',
                        height: '12.5%',
                      }}
                      className="absolute flex items-center justify-center z-20"
                    >
                      {/* Knight sits slightly left during bites 1-2, then joyfully hops onto center on bite 3 */}
                      <div
                        className={`relative z-10 w-[82%] h-[82%] transition-transform duration-150 ${
                          bitePhase === 'eat_3'
                            ? 'animate-knight-joy-hop'
                            : '-translate-x-[12%]'
                        }`}
                      >
                        <PixelPieceSvg type="n" color={pieceMoveSequence.color} />
                      </div>

                      {/* Victim: remaining uneaten thirds stay put while active 1/3 morsel pulls into Knight */}
                      {pieceMoveSequence.capturedPiece && pieceMoveSequence.capturedColor && (
                        <>
                          {remainClip && (
                            <div
                              data-testid="knight-eat-remaining"
                              style={{ clipPath: remainClip }}
                              className="absolute z-20 w-[72%] h-[72%] translate-x-[14%]"
                            >
                              <PixelPieceSvg
                                type={pieceMoveSequence.capturedPiece}
                                color={pieceMoveSequence.capturedColor}
                              />
                            </div>
                          )}

                          <div
                            key={`morsel-${bitePhase}`}
                            data-testid="knight-eat-morsel"
                            className="absolute z-25 w-[72%] h-[72%] translate-x-[14%] animate-knight-bite-morsel"
                          >
                            <div style={{ clipPath: morselClip }} className="w-full h-full">
                              <PixelPieceSvg
                                type={pieceMoveSequence.capturedPiece}
                                color={pieceMoveSequence.capturedColor}
                              />
                            </div>
                          </div>
                        </>
                      )}

                      {/* Small Proportional Silver Pixel Dinner Fork (~half piece size) */}
                      <svg
                        key={`fork-${bitePhase}`}
                        data-testid="knight-eat-fork"
                        viewBox="0 0 12 16"
                        shapeRendering="crispEdges"
                        style={{ top: forkTopPct }}
                        className="absolute right-[6%] w-5 h-6 z-30 animate-knight-fork-bite"
                      >
                        {/* 3 crisp silver prongs */}
                        <rect x="1" y="0" width="2" height="6" fill="#1c1917" />
                        <rect x="5" y="0" width="2" height="6" fill="#1c1917" />
                        <rect x="9" y="0" width="2" height="6" fill="#1c1917" />
                        <rect x="1.5" y="0.5" width="1" height="5" fill="#ffffff" />
                        <rect x="5.5" y="0.5" width="1" height="5" fill="#f8fafc" />
                        <rect x="9.5" y="0.5" width="1" height="5" fill="#e2e8f0" />
                        {/* Fork neck & slim handle */}
                        <rect x="1" y="5" width="10" height="3" fill="#1c1917" />
                        <rect x="2" y="6" width="8" height="1.5" fill="#e2e8f0" />
                        <rect x="2" y="6" width="4" height="0.8" fill="#ffffff" />
                        <rect x="4.5" y="8" width="3" height="8" fill="#1c1917" />
                        <rect x="5.2" y="8" width="1.6" height="7.2" fill="#cbd5e1" />
                        <rect x="5.2" y="8" width="0.8" height="6.8" fill="#ffffff" />
                      </svg>
                    </div>
                  );
                })()}

              {/* 3A) KNIGHT JUMP ARC (Blocked Path) */}
              {pieceMoveSequence.kind === 'knight_jump' && pieceMoveSequence.phase === 'act' && (
                <div
                  data-testid="knight-jump-arc"
                  style={
                    {
                      left: `${pieceMoveOverlay.fromPos.col * 12.5}%`,
                      top: `${pieceMoveOverlay.fromPos.row * 12.5}%`,
                      width: '12.5%',
                      height: '12.5%',
                      '--mx': pieceMoveOverlay.dxPct,
                      '--my': pieceMoveOverlay.dyPct,
                    } as React.CSSProperties
                  }
                  className="absolute flex items-center justify-center animate-knight-arc-xy"
                >
                  <span
                    aria-hidden="true"
                    className="absolute bottom-[10%] w-[56%] h-[16%] bg-[#0c0a09]/70 animate-knight-shadow"
                  />
                  <div className="relative z-10 w-[82%] h-[82%] animate-knight-arc-lift">
                    <PixelPieceSvg type="n" color={pieceMoveSequence.color} />
                  </div>
                </div>
              )}

              {/* 3B) KNIGHT SMOOTH L-WALK (Clear Path) */}
              {pieceMoveSequence.kind === 'knight_l_walk' && pieceMoveSequence.phase === 'act' && (
                <div
                  data-testid="knight-l-walk"
                  style={
                    {
                      left: `${pieceMoveOverlay.fromPos.col * 12.5}%`,
                      top: `${pieceMoveOverlay.fromPos.row * 12.5}%`,
                      width: '12.5%',
                      height: '12.5%',
                      '--kx1': pieceMoveOverlay.cornerDxPct,
                      '--ky1': pieceMoveOverlay.cornerDyPct,
                      '--kx2': pieceMoveOverlay.dxPct,
                      '--ky2': pieceMoveOverlay.dyPct,
                    } as React.CSSProperties
                  }
                  className="absolute flex items-center justify-center animate-knight-l-walk"
                >
                  <div className="w-[82%] h-[82%]">
                    <PixelPieceSvg type="n" color={pieceMoveSequence.color} />
                  </div>
                </div>
              )}

              {/* 4A) ROOK NORMAL SLIDE: Smooth stone glide leaving 1000ms pixel dust trail behind */}
              {pieceMoveSequence.kind === 'rook_slide' && (
                <div
                  data-testid="rook-slide-piece"
                  style={
                    {
                      left: `${pieceMoveOverlay.fromPos.col * 12.5}%`,
                      top: `${pieceMoveOverlay.fromPos.row * 12.5}%`,
                      width: '12.5%',
                      height: '12.5%',
                      '--mx': pieceMoveOverlay.dxPct,
                      '--my': pieceMoveOverlay.dyPct,
                    } as React.CSSProperties
                  }
                  className="absolute flex items-center justify-center animate-rook-slide-xy"
                >
                  <div className="w-[82%] h-[82%]">
                    <PixelPieceSvg type="r" color={pieceMoveSequence.color} />
                  </div>
                </div>
              )}

              {/* 4B) ROOK CRUSH CAPTURE: Accelerates into target -> squashes & flings victim off square */}
              {pieceMoveSequence.kind === 'rook_crush' && (
                <>
                  {pieceMoveSequence.phase === 'act' ? (
                    <div
                      data-testid="rook-crush-charge"
                      style={
                        {
                          left: `${pieceMoveOverlay.fromPos.col * 12.5}%`,
                          top: `${pieceMoveOverlay.fromPos.row * 12.5}%`,
                          width: '12.5%',
                          height: '12.5%',
                          '--mx': pieceMoveOverlay.dxPct,
                          '--my': pieceMoveOverlay.dyPct,
                        } as React.CSSProperties
                      }
                      className="absolute flex items-center justify-center z-20 animate-rook-charge-xy"
                    >
                      <div className="w-[82%] h-[82%]">
                        <PixelPieceSvg type="r" color={pieceMoveSequence.color} />
                      </div>
                    </div>
                  ) : (
                    <>
                      {pieceMoveSequence.capturedPiece && pieceMoveSequence.capturedColor && (
                        <div
                          data-testid="rook-crush-victim"
                          style={
                            {
                              left: `${pieceMoveOverlay.toPos.col * 12.5}%`,
                              top: `${pieceMoveOverlay.toPos.row * 12.5}%`,
                              width: '12.5%',
                              height: '12.5%',
                              '--fx': pieceMoveOverlay.flingX,
                              '--fy': pieceMoveOverlay.flingY,
                            } as React.CSSProperties
                          }
                          className="absolute flex items-center justify-center z-10 animate-rook-crush-victim"
                        >
                          <div className="w-[82%] h-[82%]">
                            <PixelPieceSvg
                              type={pieceMoveSequence.capturedPiece}
                              color={pieceMoveSequence.capturedColor}
                            />
                          </div>
                        </div>
                      )}
                      <div
                        style={{
                          left: `${pieceMoveOverlay.toPos.col * 12.5}%`,
                          top: `${pieceMoveOverlay.toPos.row * 12.5}%`,
                          width: '12.5%',
                          height: '12.5%',
                        }}
                        className="absolute flex items-center justify-center z-20"
                      >
                        <div className="w-[82%] h-[82%]">
                          <PixelPieceSvg type="r" color={pieceMoveSequence.color} />
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}

              {/* 5A) QUEEN NORMAL MOVE: Completely Hidden Medusa — Standard Graceful Queen Step Walk (NO snakes, NO tail!) */}
              {pieceMoveSequence.kind === 'queen_glide' && (
                <div
                  data-testid="queen-glide-piece"
                  style={
                    {
                      left: `${pieceMoveOverlay.fromPos.col * 12.5}%`,
                      top: `${pieceMoveOverlay.fromPos.row * 12.5}%`,
                      width: '12.5%',
                      height: '12.5%',
                      '--mx': pieceMoveOverlay.dxPct,
                      '--my': pieceMoveOverlay.dyPct,
                    } as React.CSSProperties
                  }
                  className="absolute flex items-center justify-center z-20 animate-queen-glide-move"
                >
                  <div className="w-[82%] h-[82%]">
                    <PixelPieceSvg type="q" color={pieceMoveSequence.color} />
                  </div>
                </div>
              )}

              {/* 5B) QUEEN MEDUSA CAPTURE: Piece-Colored Crown Snakes + Forked Tongues -> Petrify & Shatter -> Serpent-Tail Glide & Retract */}
              {pieceMoveSequence.kind === 'queen_medusa' && (() => {
                const qPal =
                  pieceMoveSequence.color === 'w'
                    ? { O: '#120b1e', H: '#ffffff', M: '#f7f0dc', S: '#cbb88e', eye: '#dc2626', scale: '#786240' }
                    : { O: '#05030a', H: '#c4b5fd', M: '#221e3f', S: '#100d22', eye: '#f43f5e', scale: '#8b7cc8' };
                const isRetracting = pieceMoveSequence.phase === 'retract';
                const isGliding = pieceMoveSequence.phase === 'finish';
                const queenAnchorPos = isRetracting
                  ? pieceMoveOverlay.toPos
                  : pieceMoveOverlay.fromPos;

                return (
                  <>
                    {/* Crisp stone-gaze dashed line during 1s stare & petrification (`stare` / `act`) */}
                    {(pieceMoveSequence.phase === 'stare' || pieceMoveSequence.phase === 'act') && (
                      <svg
                        viewBox="0 0 800 800"
                        shapeRendering="crispEdges"
                        className="absolute inset-0 w-full h-full opacity-75"
                      >
                        <line
                          x1={pieceMoveOverlay.fromCenter.x}
                          y1={pieceMoveOverlay.fromCenter.y}
                          x2={pieceMoveOverlay.toCenter.x}
                          y2={pieceMoveOverlay.toCenter.y}
                          stroke="#a8a29e"
                          strokeWidth="7"
                          strokeDasharray="14 10"
                        />
                        <line
                          x1={pieceMoveOverlay.fromCenter.x}
                          y1={pieceMoveOverlay.fromCenter.y}
                          x2={pieceMoveOverlay.toCenter.x}
                          y2={pieceMoveOverlay.toCenter.y}
                          stroke="#fef9c3"
                          strokeWidth="3"
                          strokeDasharray="14 10"
                        />
                      </svg>
                    )}

                    {/* Target Square: 1s Fear Tremble (`stare`) -> Bottom-to-Top Petrify (`act`) -> Fall & Shatter (`shatter`) */}
                    {(pieceMoveSequence.phase === 'stare' ||
                      pieceMoveSequence.phase === 'act' ||
                      pieceMoveSequence.phase === 'shatter') &&
                      pieceMoveSequence.capturedPiece &&
                      pieceMoveSequence.capturedColor && (
                        <div
                          style={{
                            left: `${pieceMoveOverlay.toPos.col * 12.5}%`,
                            top: `${pieceMoveOverlay.toPos.row * 12.5}%`,
                            width: '12.5%',
                            height: '12.5%',
                          }}
                          className="absolute flex items-center justify-center"
                        >
                          {pieceMoveSequence.phase === 'stare' ? (
                            <div
                              data-testid="medusa-fear-target"
                              className="relative w-[82%] h-[82%] animate-medusa-fear-shake"
                            >
                              <PixelPieceSvg
                                type={pieceMoveSequence.capturedPiece}
                                color={pieceMoveSequence.capturedColor}
                              />
                            </div>
                          ) : pieceMoveSequence.phase === 'act' ? (
                            <div className="relative w-[82%] h-[82%]">
                              {/* Normal colored piece underneath */}
                              <PixelPieceSvg
                                type={pieceMoveSequence.capturedPiece}
                                color={pieceMoveSequence.capturedColor}
                              />
                              {/* Bottom-to-top climbing stone petrification mask (`clip-path: inset(100%->0%)`) */}
                              <div
                                data-testid="medusa-petrified-target"
                                data-stone-color={pieceMoveSequence.capturedColor}
                                className="absolute inset-0 z-10 animate-medusa-petrify-climb"
                              >
                                <PixelPieceSvg
                                  type={pieceMoveSequence.capturedPiece}
                                  color={pieceMoveSequence.capturedColor}
                                  stone
                                />
                                <svg
                                  viewBox="0 0 16 16"
                                  shapeRendering="crispEdges"
                                  className="absolute inset-0 w-full h-full"
                                >
                                  {/* Fine light-gray stone crack bevels (#a1a1aa) + dark fissures (#18181b) */}
                                  <path
                                    d="M7.6 3 L6.6 6 L9.6 8 L7.6 12"
                                    fill="none"
                                    stroke="#a1a1aa"
                                    strokeWidth="0.9"
                                  />
                                  <path
                                    d="M7 3 L6 6 L9 8 L7 12"
                                    fill="none"
                                    stroke="#18181b"
                                    strokeWidth="1.1"
                                  />
                                  <path
                                    d="M11.6 5 L9.6 8 L12.6 10"
                                    fill="none"
                                    stroke="#a1a1aa"
                                    strokeWidth="0.8"
                                  />
                                  <path
                                    d="M11 5 L9 8 L12 10"
                                    fill="none"
                                    stroke="#27272a"
                                    strokeWidth="1"
                                  />
                                  <path
                                    d="M4.6 9 L6.6 11 L5.6 14"
                                    fill="none"
                                    stroke="#a1a1aa"
                                    strokeWidth="0.8"
                                  />
                                  <path
                                    d="M4 9 L6 11 L5 14"
                                    fill="none"
                                    stroke="#27272a"
                                    strokeWidth="1"
                                  />
                                </svg>
                              </div>
                            </div>
                          ) : (
                            <div
                              data-testid="medusa-petrified-target"
                              data-stone-color={pieceMoveSequence.capturedColor}
                              className="relative w-[82%] h-[82%] animate-medusa-shatter"
                            >
                              <PixelPieceSvg
                                type={pieceMoveSequence.capturedPiece}
                                color={pieceMoveSequence.capturedColor}
                                stone
                              />
                              <svg
                                viewBox="0 0 16 16"
                                shapeRendering="crispEdges"
                                className="absolute inset-0 w-full h-full"
                              >
                                <path
                                  d="M7.6 3 L6.6 6 L9.6 8 L7.6 12"
                                  fill="none"
                                  stroke="#a1a1aa"
                                  strokeWidth="0.9"
                                />
                                <path
                                  d="M7 3 L6 6 L9 8 L7 12"
                                  fill="none"
                                  stroke="#18181b"
                                  strokeWidth="1.1"
                                />
                                <path
                                  d="M11.6 5 L9.6 8 L12.6 10"
                                  fill="none"
                                  stroke="#a1a1aa"
                                  strokeWidth="0.8"
                                />
                                <path
                                  d="M11 5 L9 8 L12 10"
                                  fill="none"
                                  stroke="#27272a"
                                  strokeWidth="1"
                                />
                                <path
                                  d="M4.6 9 L6.6 11 L5.6 14"
                                  fill="none"
                                  stroke="#a1a1aa"
                                  strokeWidth="0.8"
                                />
                                <path
                                  d="M4 9 L6 11 L5 14"
                                  fill="none"
                                  stroke="#27272a"
                                  strokeWidth="1"
                                />
                              </svg>
                            </div>
                          )}

                          {pieceMoveSequence.phase === 'shatter' && (
                            <span
                              data-testid="medusa-stone-rubble"
                              className="absolute inset-0 flex items-center justify-center"
                            >
                              {PARTICLE_VECTORS.map((vec, i) => (
                                <span
                                  key={i}
                                  style={{ '--px': vec.px, '--py': vec.py } as React.CSSProperties}
                                  className={`absolute w-2 h-2 border border-[#1c1917] animate-pixel-particle ${
                                    i % 3 === 0
                                      ? 'bg-[#a8a29e]'
                                      : i % 3 === 1
                                        ? 'bg-[#78716c]'
                                        : 'bg-[#d6d3d1]'
                                  }`}
                                />
                              ))}
                            </span>
                          )}
                        </div>
                      )}

                    {/* Queen: Piece-Colored Crown Snakes + Forked Tongues (`stare`/`act`/`shatter`) -> Long S-Curving Serpent Tail (`finish`/`retract`) */}
                    <div
                      style={
                        {
                          left: `${queenAnchorPos.col * 12.5}%`,
                          top: `${queenAnchorPos.row * 12.5}%`,
                          width: '12.5%',
                          height: '12.5%',
                          '--mx': pieceMoveOverlay.dxPct,
                          '--my': pieceMoveOverlay.dyPct,
                          '--swx': pieceMoveOverlay.slitherWaveX,
                          '--swy': pieceMoveOverlay.slitherWaveY,
                        } as React.CSSProperties
                      }
                      className={`absolute flex items-center justify-center z-20 ${
                        isGliding ? 'animate-medusa-glide' : ''
                      }`}
                    >
                      <div className="relative w-[82%] h-[82%] flex items-center justify-center">
                        {/* Long, Sleek, Sharply Tapered S-Curving Medusa Serpent Tail (Capture ONLY!) */}
                        {(isGliding || isRetracting) && (
                          <span
                            style={{
                              transform: `rotate(${pieceMoveOverlay.tailAngleDeg}deg)`,
                            }}
                            className="absolute left-1/2 top-[68%] w-0 h-0 pointer-events-none z-0"
                          >
                            <svg
                              data-testid="queen-serpent-tail"
                              data-tail-phase={isRetracting ? 'retract' : 'slither'}
                              viewBox="0 0 36 14"
                              shapeRendering="crispEdges"
                              className={`absolute left-[1px] top-0 w-16 sm:w-20 h-6 sm:h-7 ${
                                isRetracting
                                  ? 'animate-queen-tail-retract'
                                  : 'animate-queen-tail-slither'
                              }`}
                            >
                              {/* Long sleek dark outline tapering cleanly from base to needle-sharp viper tip */}
                              <rect x="0" y="4" width="7" height="6" fill={qPal.O} />
                              <rect x="6" y="2" width="8" height="5" fill={qPal.O} />
                              <rect x="13" y="5" width="2" height="2" fill={qPal.O} />
                              <rect x="13" y="6" width="8" height="4" fill={qPal.O} />
                              <rect x="20" y="6" width="1" height="2" fill={qPal.O} />
                              <rect x="20" y="4" width="7" height="4" fill={qPal.O} />
                              <rect x="26" y="6" width="5" height="3" fill={qPal.O} />
                              <rect x="30" y="5" width="3" height="3" fill={qPal.O} />
                              <rect x="33" y="5" width="2" height="2" fill={qPal.O} />
                              <rect x="35" y="5" width="1" height="1" fill={qPal.O} />
                              {/* Slender S-wave serpent body (4px -> 3px -> 2px -> 2px -> 1px) */}
                              <rect x="0" y="5" width="6" height="4" fill={qPal.M} />
                              <rect x="6" y="3" width="7" height="3" fill={qPal.M} />
                              <rect x="13" y="6" width="1" height="1" fill={qPal.M} />
                              <rect x="13" y="7" width="7" height="2" fill={qPal.M} />
                              <rect x="20" y="5" width="6" height="2" fill={qPal.M} />
                              <rect x="26" y="7" width="4" height="1" fill={qPal.M} />
                              {/* Upper highlight spine & sharp pointed tip glint */}
                              <rect x="0" y="5" width="6" height="1" fill={qPal.H} />
                              <rect x="6" y="3" width="7" height="1" fill={qPal.H} />
                              <rect x="13" y="7" width="7" height="1" fill={qPal.H} />
                              <rect x="20" y="5" width="6" height="1" fill={qPal.H} />
                              <rect x="30" y="6" width="3" height="1" fill={qPal.H} />
                              <rect x="33" y="6" width="1" height="1" fill={qPal.H} />
                              {/* Lower belly shadow */}
                              <rect x="0" y="8" width="6" height="1" fill={qPal.S} />
                              <rect x="6" y="5" width="7" height="1" fill={qPal.S} />
                              {/* 5 crisp Gorgon serpent scale/boğum stripes along the S-curve */}
                              <rect x="3" y="5" width="1" height="4" fill={qPal.scale} />
                              <rect x="9" y="3" width="1" height="3" fill={qPal.scale} />
                              <rect x="16" y="7" width="1" height="2" fill={qPal.scale} />
                              <rect x="23" y="5" width="1" height="2" fill={qPal.scale} />
                              <rect x="28" y="7" width="1" height="1" fill={qPal.scale} />
                            </svg>
                          </span>
                        )}

                        <div className="relative z-10 w-full h-full">
                          <PixelPieceSvg type="q" color={pieceMoveSequence.color} />
                        </div>

                        {/* Larger, High-Contrast Piece-Colored S-Curved Crown Snakes + Flickering Red/Pink Forked Tongues */}
                        {(pieceMoveSequence.phase === 'stare' ||
                          pieceMoveSequence.phase === 'act' ||
                          pieceMoveSequence.phase === 'shatter') && (
                          <svg
                            data-testid="queen-medusa-snakes"
                            viewBox="0 0 28 18"
                            shapeRendering="crispEdges"
                            className="absolute -top-5 left-1/2 -translate-x-1/2 w-[148%] h-[82%] z-20 animate-medusa-snakes"
                          >
                            {/* LEFT BOLD S-CURVED SERPENT */}
                            <rect x="4" y="11" width="5" height="6" fill={qPal.O} />
                            <rect x="2" y="7" width="6" height="5" fill={qPal.O} />
                            <rect x="1" y="3" width="7" height="5" fill={qPal.O} />
                            <rect x="5" y="12" width="3" height="5" fill={qPal.S} />
                            <rect x="3" y="8" width="4" height="4" fill={qPal.M} />
                            <rect x="2" y="4" width="5" height="3" fill={qPal.M} />
                            <rect x="2" y="4" width="3" height="1" fill={qPal.H} />
                            <rect x="3" y="5" width="1.4" height="1.4" fill={qPal.eye} />

                            {/* CENTER REARED KING-COBRA SERPENT */}
                            <rect x="11" y="10" width="6" height="7" fill={qPal.O} />
                            <rect x="10" y="6" width="7" height="5" fill={qPal.O} />
                            <rect x="11" y="2" width="8" height="5" fill={qPal.O} />
                            <rect x="12" y="11" width="4" height="6" fill={qPal.S} />
                            <rect x="11" y="7" width="5" height="4" fill={qPal.M} />
                            <rect x="12" y="3" width="6" height="3" fill={qPal.M} />
                            <rect x="12" y="3" width="3" height="1" fill={qPal.H} />
                            <rect x="15" y="4" width="1.4" height="1.4" fill={qPal.eye} />

                            {/* RIGHT BOLD S-CURVED SERPENT */}
                            <rect x="19" y="11" width="5" height="6" fill={qPal.O} />
                            <rect x="20" y="7" width="6" height="5" fill={qPal.O} />
                            <rect x="20" y="3" width="7" height="5" fill={qPal.O} />
                            <rect x="20" y="12" width="3" height="5" fill={qPal.S} />
                            <rect x="21" y="8" width="4" height="4" fill={qPal.M} />
                            <rect x="21" y="4" width="5" height="3" fill={qPal.M} />
                            <rect x="23" y="4" width="3" height="1" fill={qPal.H} />
                            <rect x="23.5" y="5" width="1.4" height="1.4" fill={qPal.eye} />

                            {/* FLICKERING RED/PINK FORKED PIXEL TONGUES */}
                            <g
                              data-testid="queen-snake-tongues"
                              className="animate-snake-tongue"
                            >
                              {/* Left forked tongue */}
                              <rect x="1" y="1" width="1.5" height="2.5" fill="#f43f5e" />
                              <rect x="0" y="0" width="1.2" height="1.2" fill="#fb7185" />
                              <rect x="2.2" y="0" width="1.2" height="1.2" fill="#fb7185" />
                              {/* Center forked tongue */}
                              <rect x="17.5" y="0.5" width="1.5" height="2.2" fill="#f43f5e" />
                              <rect x="16.5" y="0" width="1.2" height="1.2" fill="#fb7185" />
                              <rect x="18.8" y="0" width="1.2" height="1.2" fill="#fb7185" />
                              {/* Right forked tongue */}
                              <rect x="25.5" y="1" width="1.5" height="2.5" fill="#f43f5e" />
                              <rect x="24.5" y="0" width="1.2" height="1.2" fill="#fb7185" />
                              <rect x="26.8" y="0" width="1.2" height="1.2" fill="#fb7185" />
                            </g>
                          </svg>
                        )}
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          )}

          {/* ==============================================================
              4 CUSTOM PIXEL-ART PROMOTION ANIMATIONS (overflow-hidden clipped to board!)
              ============================================================== */}
          {promotionSequence && promotionOverlay && (
            <div
              data-testid="promotion-overlay"
              data-promo-type={promotionSequence.promotedTo}
              aria-hidden="true"
              className="absolute inset-0 z-35 pointer-events-none overflow-hidden"
            >
              <div
                style={
                  {
                    left: `${promotionOverlay.pos.col * 12.5}%`,
                    top: `${promotionOverlay.pos.row * 12.5}%`,
                    width: '12.5%',
                    height: '12.5%',
                    '--edge-y': promotionOverlay.edgeDirY,
                  } as React.CSSProperties
                }
                className="absolute flex items-center justify-center"
              >
                {/* 1) QUEEN: Golden Crown descends onto Pawn -> White-Gold Flash + Sparkles -> Queen */}
                {promotionSequence.promotedTo === 'q' && (
                  <>
                    <div className="relative w-[82%] h-[82%]">
                      {promotionSequence.stage === 'intro' ? (
                        <>
                          <PixelPieceSvg type="p" color={promotionSequence.color} />
                          <span
                            data-testid="promo-queen-crown"
                            className="absolute left-1/2 -top-1 w-7 h-5 sm:w-8 sm:h-6 animate-promo-crown"
                          >
                            <PixelCrownIcon className="w-full h-full" />
                          </span>
                        </>
                      ) : (
                        <PixelPieceSvg type="q" color={promotionSequence.color} />
                      )}
                    </div>

                    {promotionSequence.stage === 'morph' && (
                      <>
                        <span className="absolute inset-0 bg-[#fef9c3]/85 border-4 border-[#facc15] animate-promo-flash" />
                        {PARTICLE_VECTORS.map((vec, i) => (
                          <span
                            key={i}
                            style={{ '--px': vec.px, '--py': vec.py } as React.CSSProperties}
                            className={`absolute w-2 h-2 border border-[#06040d] animate-pixel-particle ${
                              i % 2 === 0 ? 'bg-[#facc15]' : 'bg-[#ffffff]'
                            }`}
                          />
                        ))}
                      </>
                    )}
                  </>
                )}

                {/* 2) ROOK: Brick-by-brick pixel castle built bottom-to-top around the Pawn (0–1.2s) -> Battlements lock in + white/gray dust (1.2–1.5s) */}
                {promotionSequence.promotedTo === 'r' && (
                  <div
                    data-testid="promo-rook-stage"
                    className="relative w-full h-full flex items-center justify-center"
                  >
                    {promotionSequence.stage === 'intro' ? (
                      <div className="relative w-[82%] h-[82%]">
                        {/* Original Pawn standing on square while bricks wrap & cover it from base upward */}
                        <PixelPieceSvg type="p" color={promotionSequence.color} />

                        {/* 16x16 Crisp Pixel-Art Stone Bricks stacking bottom-to-top into the Rook silhouette */}
                        <svg
                          data-testid="promo-rook-bricks"
                          viewBox="0 0 16 16"
                          shapeRendering="crispEdges"
                          className="absolute inset-0 w-full h-full"
                        >
                          {/* Row 1: Wide Foundation Base (y=13..15, 0.00s–0.14s) */}
                          <g className="animate-promo-brick" style={{ animationDelay: '0ms' }}>
                            <rect x="2" y="13" width="4" height="2" fill="#64748b" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="2" y="13" width="4" height="0.6" fill="#cbd5e1" />
                          </g>
                          <g className="animate-promo-brick" style={{ animationDelay: '70ms' }}>
                            <rect x="6" y="13" width="4" height="2" fill="#94a3b8" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="6" y="13" width="4" height="0.6" fill="#e2e8f0" />
                          </g>
                          <g className="animate-promo-brick" style={{ animationDelay: '140ms' }}>
                            <rect x="10" y="13" width="4" height="2" fill="#475569" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="10" y="13" width="4" height="0.6" fill="#94a3b8" />
                          </g>

                          {/* Row 2: Lower Plinth (y=11..13, 0.22s–0.36s) */}
                          <g className="animate-promo-brick" style={{ animationDelay: '220ms' }}>
                            <rect x="3" y="11" width="3.5" height="2" fill="#94a3b8" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="3" y="11" width="3.5" height="0.6" fill="#e2e8f0" />
                          </g>
                          <g className="animate-promo-brick" style={{ animationDelay: '290ms' }}>
                            <rect x="6.5" y="11" width="3" height="2" fill="#64748b" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="6.5" y="11" width="3" height="0.6" fill="#cbd5e1" />
                          </g>
                          <g className="animate-promo-brick" style={{ animationDelay: '360ms' }}>
                            <rect x="9.5" y="11" width="3.5" height="2" fill="#475569" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="9.5" y="11" width="3.5" height="0.6" fill="#94a3b8" />
                          </g>

                          {/* Row 3: Tower Shaft Lower (y=9..11, 0.44s–0.52s) */}
                          <g className="animate-promo-brick" style={{ animationDelay: '440ms' }}>
                            <rect x="4" y="9" width="4" height="2" fill="#64748b" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="4" y="9" width="4" height="0.6" fill="#cbd5e1" />
                          </g>
                          <g className="animate-promo-brick" style={{ animationDelay: '520ms' }}>
                            <rect x="8" y="9" width="4" height="2" fill="#475569" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="8" y="9" width="4" height="0.6" fill="#94a3b8" />
                          </g>

                          {/* Row 4: Tower Shaft Mid (y=7..9, 0.60s–0.74s) */}
                          <g className="animate-promo-brick" style={{ animationDelay: '600ms' }}>
                            <rect x="4" y="7" width="3" height="2" fill="#94a3b8" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="4" y="7" width="3" height="0.6" fill="#e2e8f0" />
                          </g>
                          <g className="animate-promo-brick" style={{ animationDelay: '670ms' }}>
                            <rect x="7" y="7" width="2.5" height="2" fill="#64748b" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="7" y="7" width="2.5" height="0.6" fill="#cbd5e1" />
                          </g>
                          <g className="animate-promo-brick" style={{ animationDelay: '740ms' }}>
                            <rect x="9.5" y="7" width="2.5" height="2" fill="#475569" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="9.5" y="7" width="2.5" height="0.6" fill="#94a3b8" />
                          </g>

                          {/* Row 5: Upper Crown Collar (y=5..7, 0.82s–0.96s) */}
                          <g className="animate-promo-brick" style={{ animationDelay: '820ms' }}>
                            <rect x="3" y="5" width="3.5" height="2" fill="#cbd5e1" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="3" y="5" width="3.5" height="0.6" fill="#f1f5f9" />
                          </g>
                          <g className="animate-promo-brick" style={{ animationDelay: '890ms' }}>
                            <rect x="6.5" y="5" width="3" height="2" fill="#94a3b8" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="6.5" y="5" width="3" height="0.6" fill="#e2e8f0" />
                          </g>
                          <g className="animate-promo-brick" style={{ animationDelay: '960ms' }}>
                            <rect x="9.5" y="5" width="3.5" height="2" fill="#64748b" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="9.5" y="5" width="3.5" height="0.6" fill="#cbd5e1" />
                          </g>

                          {/* Row 6: Top Crenellations / Battlements — Mazgallar (y=2..5, 1.02s–1.12s) */}
                          <g className="animate-promo-brick" style={{ animationDelay: '1020ms' }}>
                            <rect x="2.5" y="2" width="3" height="3" fill="#cbd5e1" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="2.5" y="2" width="3" height="0.7" fill="#ffffff" />
                          </g>
                          <g className="animate-promo-brick" style={{ animationDelay: '1070ms' }}>
                            <rect x="6.5" y="2" width="3" height="3" fill="#94a3b8" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="6.5" y="2" width="3" height="0.7" fill="#f1f5f9" />
                          </g>
                          <g className="animate-promo-brick" style={{ animationDelay: '1120ms' }}>
                            <rect x="10.5" y="2" width="3" height="3" fill="#64748b" stroke="#0f172a" strokeWidth="0.5" />
                            <rect x="10.5" y="2" width="3" height="0.7" fill="#e2e8f0" />
                          </g>
                        </svg>
                      </div>
                    ) : (
                      <>
                        {/* Stage 2 (1.2s–1.5s): Real Rook settles in place with crisp white/gray pixel dust burst */}
                        <div className="relative w-[82%] h-[82%] animate-promo-rook-settle">
                          <PixelPieceSvg type="r" color={promotionSequence.color} />
                        </div>
                        {PARTICLE_VECTORS.map((vec, i) => (
                          <span
                            key={i}
                            data-testid={i === 0 ? 'promo-rook-dust' : undefined}
                            style={{ '--px': vec.px, '--py': vec.py } as React.CSSProperties}
                            className={`absolute w-2 h-2 border border-[#06040d] animate-promo-brick-dust ${
                              i % 3 === 0
                                ? 'bg-[#ffffff]'
                                : i % 3 === 1
                                  ? 'bg-[#cbd5e1]'
                                  : 'bg-[#94a3b8]'
                            }`}
                          />
                        ))}
                      </>
                    )}
                  </div>
                )}

                {/* 3) KNIGHT: Pawn holds gleaming silver Fork + 8-Bit Lightning Bolts -> Electric Flash -> Knight */}
                {promotionSequence.promotedTo === 'n' && (
                  <>
                    <div className="relative w-[82%] h-[82%]">
                      {promotionSequence.stage === 'intro' ? (
                        <>
                          <PixelPieceSvg type="p" color={promotionSequence.color} />
                          <span
                            data-testid="promo-knight-fork"
                            className="absolute -right-2 -top-2 w-6 h-6 sm:w-7 sm:h-7 animate-fork-wave-right"
                          >
                            <PixelForkIcon className="w-full h-full" />
                          </span>
                          {/* 8-bit Yellow/White Pixel Lightning Bolts bursting from fork prongs */}
                          <svg
                            viewBox="0 0 32 32"
                            shapeRendering="crispEdges"
                            className="absolute -inset-4 w-[calc(100%+2rem)] h-[calc(100%+2rem)] animate-promo-lightning"
                          >
                            {/* Upward lightning bolt */}
                            <path
                              d="M16 12 L14 8 L18 6 L15 1"
                              fill="none"
                              stroke="#facc15"
                              strokeWidth="3"
                            />
                            <path
                              d="M16 12 L14 8 L18 6 L15 1"
                              fill="none"
                              stroke="#ffffff"
                              strokeWidth="1.2"
                            />
                            {/* Left lightning bolt */}
                            <path
                              d="M12 14 L7 12 L9 9 L2 7"
                              fill="none"
                              stroke="#facc15"
                              strokeWidth="2.6"
                            />
                            <path
                              d="M12 14 L7 12 L9 9 L2 7"
                              fill="none"
                              stroke="#ffffff"
                              strokeWidth="1"
                            />
                            {/* Right lightning bolt */}
                            <path
                              d="M20 14 L25 11 L23 8 L30 5"
                              fill="none"
                              stroke="#facc15"
                              strokeWidth="2.6"
                            />
                            <path
                              d="M20 14 L25 11 L23 8 L30 5"
                              fill="none"
                              stroke="#ffffff"
                              strokeWidth="1"
                            />
                          </svg>
                        </>
                      ) : (
                        <PixelPieceSvg type="n" color={promotionSequence.color} />
                      )}
                    </div>

                    {promotionSequence.stage === 'morph' && (
                      <>
                        <span className="absolute inset-0 bg-[#fef08a]/85 border-4 border-[#ffffff] animate-promo-flash" />
                        {PARTICLE_VECTORS.map((vec, i) => (
                          <span
                            key={i}
                            style={{ '--px': vec.px, '--py': vec.py } as React.CSSProperties}
                            className={`absolute w-2 h-2 border border-[#06040d] animate-pixel-particle ${
                              i % 2 === 0 ? 'bg-[#fef08a]' : 'bg-[#ffffff]'
                            }`}
                          />
                        ))}
                      </>
                    )}
                  </>
                )}

                {/* 4) BISHOP: Neon Crimson/Pink Eye-Lasers blast from Pawn's eyes -> Flash -> Bishop */}
                {promotionSequence.promotedTo === 'b' && (
                  <>
                    <div className="relative w-[82%] h-[82%]">
                      {promotionSequence.stage === 'intro' ? (
                        <>
                          <PixelPieceSvg type="p" color={promotionSequence.color} />
                          {/* Twin Neon Eye-Laser Beams shooting diagonally from pawn's eyes */}
                          <svg
                            data-testid="promo-bishop-eyelasers"
                            viewBox="0 0 40 40"
                            shapeRendering="crispEdges"
                            className="absolute -inset-5 w-[calc(100%+2.5rem)] h-[calc(100%+2.5rem)] animate-promo-eyelaser"
                          >
                            {/* Glowing red eyes on pawn head */}
                            <rect x="17" y="16" width="2" height="2" fill="#ffffff" />
                            <rect x="21" y="16" width="2" height="2" fill="#ffffff" />
                            {/* Left eye diagonal laser */}
                            <line x1="18" y1="17" x2="2" y2="2" stroke="#ec4899" strokeWidth="5" strokeOpacity="0.65" />
                            <line x1="18" y1="17" x2="2" y2="2" stroke="#f43f5e" strokeWidth="3" />
                            <line x1="18" y1="17" x2="2" y2="2" stroke="#ffffff" strokeWidth="1.2" />
                            {/* Right eye diagonal laser */}
                            <line x1="22" y1="17" x2="38" y2="2" stroke="#ec4899" strokeWidth="5" strokeOpacity="0.65" />
                            <line x1="22" y1="17" x2="38" y2="2" stroke="#f43f5e" strokeWidth="3" />
                            <line x1="22" y1="17" x2="38" y2="2" stroke="#ffffff" strokeWidth="1.2" />
                          </svg>
                        </>
                      ) : (
                        <PixelPieceSvg type="b" color={promotionSequence.color} />
                      )}
                    </div>

                    {promotionSequence.stage === 'morph' && (
                      <>
                        <span className="absolute inset-0 bg-[#fb7185]/80 border-4 border-[#ffffff] animate-promo-flash" />
                        {PARTICLE_VECTORS.map((vec, i) => (
                          <span
                            key={i}
                            style={{ '--px': vec.px, '--py': vec.py } as React.CSSProperties}
                            className={`absolute w-2 h-2 border border-[#06040d] animate-pixel-particle ${
                              i % 2 === 0 ? 'bg-[#ec4899]' : 'bg-[#ffffff]'
                            }`}
                          />
                        ))}
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* ==============================================================
              RETRO 2-STAGE CASTLING OVERLAY (Walking King + Wheeled Rook)
              Separate pointer-events-none layer so piece colors stay pure
              ============================================================== */}
          {castlingSequence && castlingOverlay && (
            <div
              data-testid="castling-overlay"
              aria-hidden="true"
              className="absolute inset-0 z-35 pointer-events-none overflow-visible"
            >
              {/* Animated Walking King (Step 1 -> Step 2 -> Resting on kingTo) */}
              {(() => {
                const { phase, color } = castlingSequence;
                const anchor =
                  phase === 'king_step_1'
                    ? castlingOverlay.kFrom
                    : phase === 'king_step_2'
                      ? castlingOverlay.kMid
                      : castlingOverlay.kTo;
                const kdx =
                  phase === 'king_step_1'
                    ? castlingOverlay.kingStep1Dx
                    : phase === 'king_step_2'
                      ? castlingOverlay.kingStep2Dx
                      : '0%';

                return (
                  <div
                    key={`castle-king-${castlingSequence.id}-${phase === 'king_step_1' || phase === 'king_step_2' ? phase : 'done'}`}
                    data-testid="castling-king"
                    style={
                      {
                        left: `${anchor.col * 12.5}%`,
                        top: `${anchor.row * 12.5}%`,
                        width: '12.5%',
                        height: '12.5%',
                        '--kdx': kdx,
                      } as React.CSSProperties
                    }
                    className={`absolute flex items-center justify-center z-10 ${
                      phase === 'king_step_1' || phase === 'king_step_2'
                        ? 'animate-king-step'
                        : ''
                    }`}
                  >
                    <div className="w-[82%] h-[82%]">
                      <PixelPieceSvg type="k" color={color} />
                    </div>
                  </div>
                );
              })()}

              {/* Animated Wheeled Rook (Waiting -> Wheels Pop Out -> Roll + Dust -> Retract) */}
              {(() => {
                const { phase, color } = castlingSequence;
                const anchor =
                  phase === 'rook_retract' ? castlingOverlay.rTo : castlingOverlay.rFrom;
                const showWheels =
                  phase === 'rook_wheels' || phase === 'rook_roll' || phase === 'rook_retract';
                const isRolling = phase === 'rook_roll';
                const isLifted = phase === 'rook_wheels' || phase === 'rook_roll';
                const dustSign = castlingOverlay.dustDirSign;

                return (
                  <div
                    key={`castle-rook-${castlingSequence.id}-${phase === 'rook_roll' ? 'roll' : phase === 'rook_retract' ? 'retract' : 'wait'}`}
                    data-testid="castling-rook"
                    style={
                      {
                        left: `${anchor.col * 12.5}%`,
                        top: `${anchor.row * 12.5}%`,
                        width: '12.5%',
                        height: '12.5%',
                        '--rdx': castlingOverlay.rookRollDx,
                      } as React.CSSProperties
                    }
                    className={`absolute flex items-center justify-center z-20 ${
                      isRolling ? 'animate-rook-glide' : ''
                    }`}
                  >
                    <div className="relative w-[82%] h-[82%] flex items-center justify-center">
                      {/* Rook lifts slightly onto its deployed wheels */}
                      <div
                        className={`w-full h-full transition-transform duration-100 ${
                          isLifted ? '-translate-y-[4px]' : 'translate-y-0'
                        }`}
                      >
                        <PixelPieceSvg type="r" color={color} />
                      </div>

                      {/* 2 Spinning Medieval Wooden Chariot Wheels + Thin Wood/Iron Axle */}
                      {showWheels && (
                        <div
                          data-testid="rook-wheels"
                          className={`absolute -bottom-1.5 left-[8%] right-[8%] flex items-center justify-between ${
                            phase === 'rook_wheels'
                              ? 'animate-wheels-deploy'
                              : phase === 'rook_retract'
                                ? 'animate-wheels-retract'
                                : ''
                          }`}
                        >
                          {/* Slim dark wood & iron connecting axle bar */}
                          <span className="absolute left-2.5 right-2.5 top-1/2 -translate-y-1/2 h-[2px] bg-[#78350f] border-y border-[#27272a]" />
                          <span
                            className={`relative z-10 w-4 h-4 sm:w-5 sm:h-5 ${
                              isRolling ? 'animate-wheel-spin' : ''
                            }`}
                          >
                            <PixelWheelSvg className="w-full h-full" />
                          </span>
                          <span
                            className={`relative z-10 w-4 h-4 sm:w-5 sm:h-5 ${
                              isRolling ? 'animate-wheel-spin' : ''
                            }`}
                          >
                            <PixelWheelSvg className="w-full h-full" />
                          </span>
                        </div>
                      )}

                      {/* Rolling Pixel Dust Puffs trailing behind the wheels */}
                      {isRolling && (
                        <div
                          data-testid="rook-dust"
                          className={`absolute bottom-0 flex items-center gap-1 ${
                            dustSign < 0 ? '-left-3' : '-right-3'
                          }`}
                        >
                          {[0, 1, 2, 3].map((dIdx) => (
                            <span
                              key={dIdx}
                              style={
                                {
                                  '--dust-x': `${dustSign * (14 + dIdx * 8)}px`,
                                  animationDelay: `${dIdx * 65}ms`,
                                } as React.CSSProperties
                              }
                              className={`w-1.5 h-1.5 sm:w-2 sm:h-2 border border-[#06040d] animate-rook-dust ${
                                dIdx % 2 === 0 ? 'bg-[#e2e8f0]' : 'bg-[#fef08a]'
                              }`}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* ==============================================================
              CHECKMATE! STAGE 1 STROBE & STAGE 3 GIANT SLAM BANNER
              ============================================================== */}
          {showCheckmateSequence && state.gameOver?.reason === 'checkmate' && (
            <>
              {/* Stage 1 (0.0s–0.25s): 2-frame white-red retro hit-stop strobe */}
              <div
                data-testid="checkmate-strobe"
                aria-hidden="true"
                className="absolute inset-0 z-40 pointer-events-none animate-checkmate-strobe"
              />

              {/* Stage 3 (0.4s–1.45s): Giant "CHECKMATE!" + WHITE/BLACK WINS! slam */}
              <div
                data-testid="checkmate-banner"
                className="absolute left-1/2 top-1/2 z-40 pointer-events-none animate-checkmate-slam"
              >
                <div className="px-6 py-4 bg-[#140718] border-[6px] border-[#06040d] shadow-[0_0_0_4px_#facc15,8px_8px_0px_#06040d] flex flex-col items-center gap-2">
                  <span className="font-pixel-title text-xl sm:text-3xl tracking-wider bg-gradient-to-b from-[#fef08a] via-[#f97316] to-[#dc2626] bg-clip-text text-transparent drop-shadow-[0_4px_0_#06040d] whitespace-nowrap">
                    CHECKMATE!
                  </span>
                  <span className="font-pixel-title text-xs sm:text-sm text-[#fef9c3] tracking-widest whitespace-nowrap">
                    {state.gameOver.winner === 'w' ? 'WHITE WINS!' : 'BLACK WINS!'}
                  </span>
                </div>
              </div>
            </>
          )}

          {/* ==============================================================
              HEROIC MOVE! (ŞAH MAT ÖNLENDİ!) HIGH Z-INDEX BANNER OVER BOARD
              ============================================================== */}
          {activeHeroicFx && (
            <div
              key={activeHeroicFx.id}
              data-testid="heroic-move-banner"
              className="absolute left-1/2 top-1/2 z-50 pointer-events-none animate-heroic-banner"
            >
              <div className="px-6 py-3.5 bg-[#290909] border-[5px] border-[#1c1917] shadow-[0_0_0_4px_#facc15,0_0_28px_rgba(250,204,21,0.75),8px_8px_0px_#0c0a09] flex flex-col items-center gap-1.5">
                <div className="flex items-center gap-2">
                  <PixelSwordIcon className="w-6 h-6 shrink-0" />
                  <span className="font-pixel-title text-lg sm:text-2xl tracking-wider bg-gradient-to-b from-[#fef9c3] via-[#facc15] to-[#f97316] bg-clip-text text-transparent drop-shadow-[0_4px_0_#1c1917] whitespace-nowrap">
                    HEROIC MOVE!
                  </span>
                  <PixelSwordIcon className="w-6 h-6 shrink-0 scale-x-[-1]" />
                </div>
                <span className="font-pixel-title text-[9px] sm:text-[11px] text-[#fef08a] tracking-wide whitespace-nowrap">
                  şah mat önlendi!
                </span>
              </div>
            </div>
          )}

          {/* ==============================================================
              CHECK!!! BIG FIERY RETRO ALERT BANNER OVER BOARD CENTER
              ============================================================== */}
          {activeCheckFx && (
            <div
              key={activeCheckFx.id}
              data-testid="check-alert-banner"
              className={`absolute left-1/2 z-40 pointer-events-none animate-check-banner ${
                activeForkTaunt ? 'top-[34%]' : 'top-1/2'
              }`}
            >
              <div className="px-5 py-2.5 bg-[#2a070f] border-4 border-[#ef4444] pixel-shadow-lg flex flex-col items-center">
                <span className="font-pixel-title text-lg sm:text-2xl text-[#fef08a] tracking-widest drop-shadow-[0_4px_0_#dc2626] whitespace-nowrap">
                  CHECK!!!
                </span>
              </div>
            </div>
          )}

          {/* ==============================================================
              BISHOP CHECK NEON PIXEL LASER BEAM OVERLAY (Separate pointer-events-none SVG)
              ============================================================== */}
          {activeCheckFx?.bishopLaserFrom && bishopLaserGeometry && (
            <svg
              key={`laser-${activeCheckFx.id}`}
              data-testid="bishop-check-laser"
              viewBox="0 0 800 800"
              shapeRendering="crispEdges"
              className="absolute inset-0 w-full h-full pointer-events-none z-35"
              aria-hidden="true"
            >
              {/* Outer Neon Pink/Crimson Glow Beam */}
              <line
                x1={bishopLaserGeometry.start.x}
                y1={bishopLaserGeometry.start.y}
                x2={bishopLaserGeometry.end.x}
                y2={bishopLaserGeometry.end.y}
                stroke="#ec4899"
                strokeWidth="18"
                strokeOpacity="0.55"
                className="animate-bishop-laser"
              />
              {/* Mid Vivid Red Laser Beam */}
              <line
                x1={bishopLaserGeometry.start.x}
                y1={bishopLaserGeometry.start.y}
                x2={bishopLaserGeometry.end.x}
                y2={bishopLaserGeometry.end.y}
                stroke="#f43f5e"
                strokeWidth="10"
                className="animate-bishop-laser"
              />
              {/* Razor-Sharp Pure White Pixel Core */}
              <line
                x1={bishopLaserGeometry.start.x}
                y1={bishopLaserGeometry.start.y}
                x2={bishopLaserGeometry.end.x}
                y2={bishopLaserGeometry.end.y}
                stroke="#ffffff"
                strokeWidth="4"
                className="animate-bishop-laser"
              />

              {/* Emitter Flare at Checking Bishop */}
              <g
                transform={`translate(${bishopLaserGeometry.start.x}, ${bishopLaserGeometry.start.y})`}
              >
                <g className="animate-laser-spark">
                  <rect x="-14" y="-14" width="28" height="28" fill="#ec4899" fillOpacity="0.7" />
                  <rect x="-8" y="-8" width="16" height="16" fill="#ffffff" />
                </g>
              </g>

              {/* Impact Target / Spark Starburst on Checked King */}
              <g transform={`translate(${bishopLaserGeometry.end.x}, ${bishopLaserGeometry.end.y})`}>
                <g className="animate-laser-spark">
                  <rect x="-32" y="-7" width="64" height="14" fill="#f43f5e" />
                  <rect x="-7" y="-32" width="14" height="64" fill="#f43f5e" />
                  <rect x="-22" y="-22" width="12" height="12" fill="#ec4899" />
                  <rect x="10" y="-22" width="12" height="12" fill="#ec4899" />
                  <rect x="-22" y="10" width="12" height="12" fill="#ec4899" />
                  <rect x="10" y="10" width="12" height="12" fill="#ec4899" />
                  <rect x="-14" y="-14" width="28" height="28" fill="#fef08a" />
                  <rect x="-7" y="-7" width="14" height="14" fill="#ffffff" />
                </g>
              </g>
            </svg>
          )}

          {/* ==============================================================
              BISHOP SNIPER FULL-BOARD PIXEL SVG OVERLAY (Laser, Muzzle, Tracer)
              ============================================================== */}
          {sniperSequence && sniperGeometry && (
            <svg
              viewBox="0 0 800 800"
              shapeRendering="crispEdges"
              className="absolute inset-0 w-full h-full pointer-events-none z-30"
              aria-hidden="true"
            >
              {sniperSequence.phase === 'aim' && (
                <g className="animate-sniper-laser">
                  <line
                    x1={sniperGeometry.muzzleX}
                    y1={sniperGeometry.muzzleY}
                    x2={sniperGeometry.end.x}
                    y2={sniperGeometry.end.y}
                    stroke="#06040d"
                    strokeWidth="9"
                    strokeDasharray="14 12"
                  />
                  <line
                    x1={sniperGeometry.muzzleX}
                    y1={sniperGeometry.muzzleY}
                    x2={sniperGeometry.end.x}
                    y2={sniperGeometry.end.y}
                    stroke="#ef4444"
                    strokeWidth="5"
                    strokeDasharray="14 12"
                  />
                  <rect
                    x={sniperGeometry.muzzleX - 7}
                    y={sniperGeometry.muzzleY - 7}
                    width="14"
                    height="14"
                    fill="#ef4444"
                    stroke="#06040d"
                    strokeWidth="3"
                  />
                </g>
              )}

              {sniperSequence.phase === 'fire' && (
                <g>
                  <line
                    x1={sniperGeometry.muzzleX}
                    y1={sniperGeometry.muzzleY}
                    x2={sniperGeometry.end.x}
                    y2={sniperGeometry.end.y}
                    stroke={sniperSequence.willPierce ? '#f43f5e' : '#f97316'}
                    strokeWidth="12"
                    className="animate-sniper-tracer"
                  />
                  <line
                    x1={sniperGeometry.muzzleX}
                    y1={sniperGeometry.muzzleY}
                    x2={sniperGeometry.end.x}
                    y2={sniperGeometry.end.y}
                    stroke="#fef9c3"
                    strokeWidth="5"
                    className="animate-sniper-tracer"
                  />

                  <g transform={`translate(${sniperGeometry.muzzleX}, ${sniperGeometry.muzzleY})`}>
                    <g className="animate-muzzle-flash">
                      <rect x="-22" y="-6" width="44" height="12" fill="#f97316" />
                      <rect x="-6" y="-22" width="12" height="44" fill="#f97316" />
                      <rect x="-15" y="-15" width="30" height="30" fill="#facc15" />
                      <rect x="-8" y="-8" width="16" height="16" fill="#ffffff" />
                    </g>
                  </g>

                  {sniperSequence.willBeBlocked ? (
                    <g>
                      <line
                        x1={sniperGeometry.end.x}
                        y1={sniperGeometry.end.y}
                        x2={sniperGeometry.ricochetX}
                        y2={sniperGeometry.ricochetY}
                        stroke="#38bdf8"
                        strokeWidth="10"
                        className="animate-sniper-ricochet"
                      />
                      <line
                        x1={sniperGeometry.end.x}
                        y1={sniperGeometry.end.y}
                        x2={sniperGeometry.ricochetX}
                        y2={sniperGeometry.ricochetY}
                        stroke="#e0f2fe"
                        strokeWidth="4"
                        className="animate-sniper-ricochet"
                      />
                      <rect
                        x={sniperGeometry.end.x - 16}
                        y={sniperGeometry.end.y - 16}
                        width="32"
                        height="32"
                        fill="#38bdf8"
                        stroke="#e0f2fe"
                        strokeWidth="4"
                        className="animate-muzzle-flash"
                      />
                    </g>
                  ) : (
                    <g transform={`translate(${sniperGeometry.end.x}, ${sniperGeometry.end.y})`}>
                      <g className="animate-muzzle-flash">
                        <rect
                          x="-24"
                          y="-8"
                          width="48"
                          height="16"
                          fill={sniperSequence.willPierce ? '#f43f5e' : '#ef4444'}
                        />
                        <rect
                          x="-8"
                          y="-24"
                          width="16"
                          height="48"
                          fill={sniperSequence.willPierce ? '#f43f5e' : '#ef4444'}
                        />
                        <rect x="-14" y="-14" width="28" height="28" fill="#facc15" />
                        <rect x="-7" y="-7" width="14" height="14" fill="#ffffff" />
                      </g>
                    </g>
                  )}
                </g>
              )}
            </svg>
          )}

          {/* ==============================================================
              RETRO ARCADE DRAW / STALEMATE POWER-DOWN + TYPEWRITER OVERLAY
              (Strictly pointer-events-none so NEW GAME / MENU stay clickable!)
              ============================================================== */}
          {isDrawGameOver && (
            <div
              data-testid="draw-sequence-overlay"
              data-draw-reason={drawReasonFull}
              data-draw-active={showDrawSequence ? 'true' : 'false'}
              aria-hidden="true"
              className="absolute inset-0 z-40 pointer-events-none overflow-hidden"
            >
              {/* CRT Desaturate / Power-Down Scanline Dimmer */}
              <div className="absolute inset-0 draw-board-dim" />

              {/* Centered Vintage Arcade DRAW + Typewriter Reason Card */}
              {showDrawSequence && (
                <div
                  data-mutual-draw={isMutualDraw ? 'true' : 'false'}
                  className={`absolute left-1/2 top-1/2 animate-draw-panel px-5 py-4 bg-[#1c1715]/95 border-4 shadow-[0_0_0_3px_#0c0a09,0_8px_0_#0c0a09] flex flex-col items-center gap-2 min-w-[230px] max-w-[92%] ${
                    isMutualDraw ? 'border-[#eab308]' : 'border-[#a8a29e]'
                  }`}
                >
                  <span
                    className={`font-pixel-title text-[8px] tracking-[0.22em] ${
                      isMutualDraw ? 'text-[#38bdf8]' : 'text-[#dc2626]'
                    }`}
                  >
                    {isMutualDraw ? 'FAIR PLAY' : 'GAME OVER'}
                  </span>
                  <span
                    className={`font-pixel-title text-xl sm:text-2xl tracking-[0.18em] drop-shadow-[0_4px_0_#0c0a09] whitespace-nowrap ${
                      isMutualDraw ? 'text-[#fef08a]' : 'text-[#d6b96e]'
                    }`}
                  >
                    DRAW
                  </span>
                  <div
                    className={`w-full h-[2px] ${
                      isMutualDraw ? 'bg-[#eab308]/60' : 'bg-[#44403c]'
                    }`}
                  />
                  <div
                    data-testid="draw-reason-typewriter"
                    className={`font-pixel-title text-[10px] sm:text-xs tracking-wider whitespace-nowrap min-h-[18px] flex items-center justify-center ${
                      isMutualDraw ? 'text-[#bae6fd]' : 'text-[#e7e0d2]'
                    }`}
                  >
                    <span>{drawReasonBase.slice(0, drawTypedLen)}</span>
                    {drawReasonHasEllipsis && drawTypedLen >= drawReasonBase.length ? (
                      <span
                        data-testid="draw-ellipsis"
                        className="text-[#facc15] animate-draw-dots"
                      >
                        ...
                      </span>
                    ) : (
                      <span className="inline-block w-2 h-3 ml-0.5 bg-[#facc15] animate-pulse" />
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
