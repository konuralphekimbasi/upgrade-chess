import React from 'react';
import { FastForward } from 'lucide-react';
import { Chess } from 'chess.js';
import {
  PixelBoltIcon,
  PixelCoinIcon,
  PixelCrownIcon,
  PixelPieceSvg,
  PixelShieldIcon,
  PixelSwordIcon,
} from './PixelPieces';
import {
  CAPTURE_POINTS,
  COLOR_NAMES_TR,
  type Color,
  type GameMode,
  type GameState,
  type ToastNotification,
  type ToastVariant,
} from '../types/game';

export interface CoinGainBadge {
  id: string;
  amount: number;
}

interface PlayerStatusPanelProps {
  state: GameState;
  gameMode: GameMode;
  botColor: Color;
  coinGainByColor: Partial<Record<Color, CoinGainBadge>>;
  inlineAlert: ToastNotification | null;
  coinDropSeq: number;
  coinSlotErrorSeq: number;
  onInsertCoin: () => void;
  onSkipDoubleStep: () => void;
  onConcedeCheckmateDanger: () => void;
}

const ALERT_STYLES: Record<ToastVariant, { box: string; icon: React.ReactNode }> = {
  info: {
    box: 'bg-[#292524] border-[#eab308] text-[#f5f0e1]',
    icon: <PixelBoltIcon className="w-4 h-4" />,
  },
  success: {
    box: 'bg-[#052e16] border-[#22c55e] text-[#dcfce7]',
    icon: <PixelCoinIcon className="w-4 h-4" />,
  },
  shield: {
    box: 'bg-[#0c2744] border-[#38bdf8] text-[#e0f2fe]',
    icon: <PixelShieldIcon className="w-4 h-4" />,
  },
  pierce: {
    box: 'bg-[#450a0a] border-[#ef4444] text-[#fee2e2]',
    icon: <PixelSwordIcon className="w-4 h-4" />,
  },
  gold: {
    box: 'bg-[#422006] border-[#eab308] text-[#fef9c3]',
    icon: <PixelCoinIcon className="w-4 h-4" />,
  },
  warning: {
    box: 'bg-[#422006] border-[#f59e0b] text-[#fef3c7]',
    icon: <PixelBoltIcon className="w-4 h-4" />,
  },
  danger: {
    box: 'bg-[#450a0a] border-[#ef4444] text-[#fee2e2]',
    icon: <PixelSwordIcon className="w-4 h-4" />,
  },
};

function countGoldMines(state: GameState, color: Color): number {
  const chess = new Chess(state.fen);
  let count = 0;
  for (const [sq, mods] of Object.entries(state.pieceModifiers)) {
    const piece = chess.get(sq as Parameters<Chess['get']>[0]);
    if (piece?.color === color && piece.type === 'p' && mods.some((m) => m.type === 'gold_mine')) {
      count += 1;
    }
  }
  return count;
}

export const PlayerStatusPanel: React.FC<PlayerStatusPanelProps> = ({
  state,
  gameMode,
  botColor,
  coinGainByColor,
  inlineAlert,
  coinDropSeq,
  coinSlotErrorSeq,
  onInsertCoin,
  onSkipDoubleStep,
  onConcedeCheckmateDanger,
}) => {
  const isBotMode = gameMode !== '2p';
  const whiteMines = countGoldMines(state, 'w');
  const blackMines = countGoldMines(state, 'b');

  const players: Array<{ color: Color; mines: number }> = [
    { color: 'w', mines: whiteMines },
    { color: 'b', mines: blackMines },
  ];

  return (
    <section className="shrink-0 rounded-sm bg-[#211d1a] border-[3px] border-[#57534e] p-2 pixel-shadow space-y-2">
      {/* Vintage Turn Indicator & Coin-Op Header */}
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b-2 border-[#3b3530]">
        <div className="flex items-center gap-2">
          <span
            className={`w-3.5 h-3.5 border-2 border-[#0c0a09] ${
              state.turn === 'w'
                ? 'bg-[#f5f0e1] shadow-[0_0_0_2px_#eab308]'
                : 'bg-[#292524] shadow-[0_0_0_2px_#ef4444]'
            }`}
          />
          <div>
            <div className="font-pixel-title text-[7px] text-[#eab308] tracking-wider">
              TUR #{state.turnNumber}
            </div>
            <div className="font-pixel-title text-[9px] sm:text-[10px] text-[#f5f0e1] mt-0.5 flex items-center gap-2">
              <span>SIRA: {COLOR_NAMES_TR[state.turn].toUpperCase()}</span>
              {state.inCheck && !state.gameOver && (
                <span className="px-1.5 py-0.5 bg-[#dc2626] border-2 border-[#fef2f2] text-[#fef2f2] text-[7px] animate-pixel-target">
                  ŞAH!
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Interactive Illuminated Red INSERT COIN Slot + Vertical Spinning Coin-Drop Chute */}
        <div className="relative shrink-0">
          <button
            key={coinSlotErrorSeq > 0 ? `ic-err-${coinSlotErrorSeq}` : 'ic-normal'}
            type="button"
            data-testid="insert-coin-btn"
            data-error-seq={coinSlotErrorSeq}
            onClick={onInsertCoin}
            title="Marketi vurgula"
            className={`arcade-coin-slot px-2.5 py-1 flex items-center gap-1.5 cursor-pointer relative ${
              coinSlotErrorSeq > 0 ? 'animate-coin-slot-error' : ''
            }`}
          >
            {/* Vertical Dark Coin Slit */}
            <span className="w-1.5 h-3.5 bg-[#0c0a09] border border-[#fecaca]/70 inline-block shadow-inner shrink-0" />
            <span className="font-pixel-title text-[7px] text-[#fef9c3] tracking-tight">
              INSERT COIN
            </span>
          </button>

          {/* Clipped Vertical Drop Chute: spinning embossed gold token drops straight into the slit on purchase */}
          {coinDropSeq > 0 && (
            <>
              <span
                aria-hidden="true"
                className="absolute left-[4px] -top-[12px] w-[18px] h-[30px] overflow-hidden pointer-events-none z-20 flex items-end justify-center"
              >
                <span
                  key={coinDropSeq}
                  data-testid="coin-slot-drop"
                  className="w-4 h-4 inline-block animate-coin-drop-slot"
                >
                  <svg
                    viewBox="0 0 12 12"
                    shapeRendering="crispEdges"
                    className="w-full h-full block"
                  >
                    {/* Dark pixel outline */}
                    <rect x="3" y="0" width="6" height="1" fill="#1c1917" />
                    <rect x="1" y="1" width="2" height="2" fill="#1c1917" />
                    <rect x="9" y="1" width="2" height="2" fill="#1c1917" />
                    <rect x="0" y="3" width="1" height="6" fill="#1c1917" />
                    <rect x="11" y="3" width="1" height="6" fill="#1c1917" />
                    <rect x="1" y="9" width="2" height="2" fill="#1c1917" />
                    <rect x="9" y="9" width="2" height="2" fill="#1c1917" />
                    <rect x="3" y="11" width="6" height="1" fill="#1c1917" />
                    {/* Rich gold coin body */}
                    <rect x="3" y="1" width="6" height="10" fill="#facc15" />
                    <rect x="1" y="3" width="10" height="6" fill="#facc15" />
                    <rect x="2" y="2" width="8" height="8" fill="#facc15" />
                    {/* Bright upper-left highlight & inner shadow rim */}
                    <rect x="3" y="2" width="5" height="1" fill="#fef9c3" />
                    <rect x="2" y="3" width="1" height="4" fill="#fef9c3" />
                    <rect x="8" y="3" width="1" height="6" fill="#ca8a04" />
                    <rect x="3" y="9" width="6" height="1" fill="#ca8a04" />
                    {/* Raised vertical embossed token ridge */}
                    <rect x="5" y="3" width="1" height="6" fill="#fef9c3" />
                    <rect x="6" y="3" width="1" height="6" fill="#b45309" />
                  </svg>
                </span>
              </span>

              {/* Golden Pixel Sparkle Flash right at the mouth of the red coin slit */}
              <span
                key={`spark-${coinDropSeq}`}
                data-testid="coin-slot-spark"
                aria-hidden="true"
                className="absolute left-[4px] top-[2px] w-[18px] h-[18px] pointer-events-none z-30 flex items-center justify-center animate-coin-slot-spark"
              >
                <svg viewBox="0 0 12 12" shapeRendering="crispEdges" className="w-full h-full">
                  <rect x="5" y="0" width="2" height="12" fill="#facc15" />
                  <rect x="0" y="5" width="12" height="2" fill="#facc15" />
                  <rect x="4" y="4" width="4" height="4" fill="#fef9c3" />
                  <rect x="5" y="5" width="2" height="2" fill="#ffffff" />
                </svg>
              </span>
            </>
          )}
        </div>
      </div>

      {/* Checkmate Danger Last-Chance Sword Rescue Callout */}
      {state.checkmateDanger && !state.gameOver && (
        <div
          data-testid="checkmate-danger-callout"
          className="p-2 bg-[#450a0a] border-[3px] border-[#facc15] flex flex-wrap items-center justify-between gap-2 animate-pixel-toast"
        >
          <div className="flex items-center gap-1.5 text-xs text-[#fef9c3]">
            <PixelSwordIcon className="w-4 h-4 shrink-0 animate-pixel-bounce" />
            <span>
              <strong className="font-pixel-title text-[8px] text-[#facc15]">
                MAT TEHLİKESİ!
              </strong>{' '}
              Zırh Delici alıp{' '}
              <span className="uppercase font-bold text-[#fde047]">
                {state.checkmateDanger.targetSquare}
              </span>{' '}
              taşını kır!
            </span>
          </div>
          <button
            type="button"
            data-testid="concede-danger-btn"
            onClick={onConcedeCheckmateDanger}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#dc2626] hover:bg-[#ef4444] border-2 border-[#1c1917] text-[#fef9c3] font-pixel-title text-[7px] arcade-btn cursor-pointer"
          >
            PAS GEÇ
          </button>
        </div>
      )}

      {/* Double Step Active Callout */}
      {state.doubleStep && (
        <div className="p-2 bg-[#422006] border-4 border-[#eab308] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[#fef9c3]">
            <PixelBoltIcon className="w-4 h-4 animate-pixel-bounce" />
            <span>
              <strong className="font-pixel-title text-[8px] text-[#facc15]">
                ÇİFT ADIM 2/2!
              </strong>{' '}
              <span className="uppercase font-bold text-[#fde047]">
                {state.doubleStep.activeSquare}
              </span>{' '}
              taşıyla 2. hamle!
            </span>
          </div>
          <button
            type="button"
            onClick={onSkipDoubleStep}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#eab308] hover:bg-[#facc15] border-2 border-[#1c1917] text-[#1c1917] font-pixel-title text-[7px] arcade-btn cursor-pointer"
          >
            <FastForward className="w-3 h-3" />
            PAS GEÇ
          </button>
        </div>
      )}

      {/* White & Black Classic Red/Orange LED CREDIT Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        {players.map(({ color, mines }) => {
          const isActive = state.turn === color && !state.gameOver;
          const captured = state.capturedBy[color];
          const capturedColor: Color = color === 'w' ? 'b' : 'w';
          const sortedCaptured = [...captured].sort(
            (a, b) => CAPTURE_POINTS[b] - CAPTURE_POINTS[a],
          );
          const coinGain = coinGainByColor[color];

          return (
            <div
              key={color}
              className={[
                'rounded-sm p-2 border-[3px]',
                isActive
                  ? 'bg-[#2b2521] border-[#eab308] pixel-shadow-sm'
                  : 'bg-[#171412] border-[#3b3530]',
              ].join(' ')}
            >
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-2.5 h-2.5 border-2 border-[#0c0a09] ${
                      color === 'w' ? 'bg-[#f5f0e1]' : 'bg-[#292524] ring-1 ring-[#a8a29e]'
                    }`}
                  />
                  <span className="font-pixel-title text-[8px] text-[#f5f0e1]">
                    {color === 'w' ? 'P1' : 'P2'} {COLOR_NAMES_TR[color].toUpperCase()}
                  </span>
                  {isBotMode && color === botColor && (
                    <span
                      data-testid={color === 'b' ? 'p2-cpu-badge' : 'p1-cpu-badge'}
                      data-cpu-color={color}
                      className="px-1 py-0.5 bg-[#991b1b] border border-[#facc15] text-[#fef08a] font-pixel-title text-[6px] leading-none"
                    >
                      CPU
                    </span>
                  )}
                </div>
                {state.gameOver?.winner === color ? (
                  <PixelCrownIcon className="w-4 h-3" />
                ) : mines > 0 ? (
                  <span
                    title={`${mines} aktif Altın Madeni piyonu`}
                    className="px-1 py-0.5 bg-[#052e16] border border-[#22c55e] text-[#4ade80] font-pixel-title text-[7px]"
                  >
                    +{mines}M
                  </span>
                ) : null}
              </div>

              {/* Classic Red/Orange Retro LED CREDIT: X Readout Box */}
              <div className="arcade-led-box px-2 py-1.5 flex items-center justify-between gap-1 flex-wrap">
                <div className="flex items-center gap-1.5 font-pixel-title text-xs leading-none arcade-led-text">
                  <PixelCoinIcon className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-[7px] text-[#f87171]">CREDIT:</span>
                  <span>{state.scores[color]}</span>
                </div>

                {/* Non-occluding inline Coin gain flash right beside the player's LED CREDIT counter */}
                {coinGain && (
                  <span
                    key={coinGain.id}
                    data-testid={`coin-gain-flash-${color}`}
                    className="inline-flex items-center gap-0.5 px-1 py-0.5 bg-[#052e16] border-2 border-[#22c55e] text-[#4ade80] font-pixel-title text-[7px] animate-pixel-toast"
                  >
                    <span>+{coinGain.amount}</span>
                    <PixelCoinIcon className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>

              {/* Captured pieces pixel mini-tray (clean empty space until pieces are captured) */}
              <div className="mt-1.5 pt-1.5 border-t-2 border-[#332e2a] min-h-[18px] flex flex-wrap items-center gap-0.5">
                {sortedCaptured.map((piece, idx) => (
                  <span key={`${piece}-${idx}`} className="w-3.5 h-3.5 inline-block">
                    <PixelPieceSvg type={piece} color={capturedColor} />
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Inline Sidebar Status Strip (never floats over the chessboard!) */}
      {inlineAlert && (
        <div
          key={inlineAlert.id}
          data-testid="sidebar-status-alert"
          className={`px-2.5 py-1.5 border-2 flex items-start gap-2 animate-pixel-toast ${ALERT_STYLES[inlineAlert.variant].box}`}
        >
          <span className="mt-0.5 shrink-0">{ALERT_STYLES[inlineAlert.variant].icon}</span>
          <div className="min-w-0 flex-1">
            <div className="font-pixel-title text-[8px] leading-snug">
              {inlineAlert.title}
            </div>
            {inlineAlert.subtitle && (
              <div className="text-[11px] opacity-90 mt-0.5 leading-snug">
                {inlineAlert.subtitle}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
