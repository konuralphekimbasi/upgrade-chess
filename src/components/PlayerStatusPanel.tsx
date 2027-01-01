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
  coinGainByColor: Partial<Record<Color, CoinGainBadge>>;
  inlineAlert: ToastNotification | null;
  onSkipDoubleStep: () => void;
}

const ALERT_STYLES: Record<ToastVariant, { box: string; icon: React.ReactNode }> = {
  info: {
    box: 'bg-[#1b1536] border-[#a78bfa] text-[#f4f1ff]',
    icon: <PixelBoltIcon className="w-4 h-4" />,
  },
  success: {
    box: 'bg-[#08291b] border-[#4ade80] text-[#dcfce7]',
    icon: <PixelCoinIcon className="w-4 h-4" />,
  },
  shield: {
    box: 'bg-[#0b233d] border-[#38bdf8] text-[#e0f2fe]',
    icon: <PixelShieldIcon className="w-4 h-4" />,
  },
  pierce: {
    box: 'bg-[#310a18] border-[#fb7185] text-[#ffe4e6]',
    icon: <PixelSwordIcon className="w-4 h-4" />,
  },
  gold: {
    box: 'bg-[#2b1c07] border-[#facc15] text-[#fef9c3]',
    icon: <PixelCoinIcon className="w-4 h-4" />,
  },
  warning: {
    box: 'bg-[#2b1c07] border-[#f59e0b] text-[#fef3c7]',
    icon: <PixelBoltIcon className="w-4 h-4" />,
  },
  danger: {
    box: 'bg-[#380b12] border-[#ef4444] text-[#fee2e2]',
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
  coinGainByColor,
  inlineAlert,
  onSkipDoubleStep,
}) => {
  const whiteMines = countGoldMines(state, 'w');
  const blackMines = countGoldMines(state, 'b');

  const players: Array<{ color: Color; mines: number }> = [
    { color: 'w', mines: whiteMines },
    { color: 'b', mines: blackMines },
  ];

  return (
    <section className="rounded-none bg-[#17122b] border-4 border-[#5a468c] p-3.5 sm:p-4 pixel-shadow space-y-3">
      {/* Arcade Turn Indicator Bar */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b-2 border-[#2f2552]">
        <div className="flex items-center gap-2.5">
          <span
            className={`w-4 h-4 border-2 border-[#06040d] ${
              state.turn === 'w'
                ? 'bg-[#f7d98b] shadow-[0_0_0_2px_#4ade80]'
                : 'bg-[#2d2952] shadow-[0_0_0_2px_#facc15]'
            }`}
          />
          <div>
            <div className="font-pixel-title text-[8px] text-[#a599d4] tracking-wider">
              TUR #{state.turnNumber}
            </div>
            <div className="font-pixel-title text-[10px] sm:text-xs text-[#fef9c3] mt-1 flex items-center gap-2">
              <span>SIRA: {COLOR_NAMES_TR[state.turn].toUpperCase()}</span>
              {state.inCheck && !state.gameOver && (
                <span className="px-1.5 py-0.5 bg-[#dc2626] border-2 border-[#fef2f2] text-[#fef2f2] text-[8px] animate-pixel-target">
                  ŞAH!
                </span>
              )}
            </div>
          </div>
        </div>

        <span className="px-2 py-1 bg-[#231b42] border-2 border-[#5a468c] font-pixel-title text-[8px] text-[#c4b5fd]">
          2P ARCADE
        </span>
      </div>

      {/* Double Step Active Callout */}
      {state.doubleStep && (
        <div className="p-3 bg-[#2b1c07] border-4 border-[#facc15] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[#fef9c3]">
            <PixelBoltIcon className="w-5 h-5 animate-pixel-bounce" />
            <span>
              <strong className="font-pixel-title text-[9px] text-[#facc15]">
                ÇİFT ADIM 2/2!
              </strong>{' '}
              <span className="uppercase font-bold text-[#fde047]">
                {state.doubleStep.activeSquare}
              </span>{' '}
              taşıyla 2. hamleni yap!
            </span>
          </div>
          <button
            type="button"
            onClick={onSkipDoubleStep}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#facc15] hover:bg-[#fde047] border-2 border-[#06040d] text-[#06040d] font-pixel-title text-[8px] pixel-btn cursor-pointer"
          >
            <FastForward className="w-3.5 h-3.5" />
            PAS GEÇ
          </button>
        </div>
      )}

      {/* White & Black Arcade Coin Cards */}
      <div className="grid grid-cols-2 gap-3">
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
                'rounded-none p-3 border-4',
                isActive
                  ? 'bg-[#20183d] border-[#4ade80] pixel-shadow-sm'
                  : 'bg-[#110d21] border-[#2e2450]',
              ].join(' ')}
            >
              <div className="flex items-center justify-between gap-1 mb-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-3 h-3 border-2 border-[#06040d] ${
                      color === 'w' ? 'bg-[#f7d98b]' : 'bg-[#2d2952] ring-1 ring-[#c4b5fd]'
                    }`}
                  />
                  <span className="font-pixel-title text-[9px] text-[#f4f1ff]">
                    {COLOR_NAMES_TR[color].toUpperCase()}
                  </span>
                </div>
                {state.gameOver?.winner === color && (
                  <PixelCrownIcon className="w-5 h-4" />
                )}
              </div>

              <div className="flex items-center justify-between gap-1 flex-wrap">
                <div className="flex items-center gap-1.5 text-[#facc15] font-pixel-title text-sm leading-none">
                  <PixelCoinIcon className="w-4 h-4" />
                  <span>{state.scores[color]}</span>
                  <span className="text-[8px] text-[#fde047]">COIN</span>

                  {/* Non-occluding inline Coin gain flash right beside the player's Coin counter */}
                  {coinGain && (
                    <span
                      key={coinGain.id}
                      data-testid={`coin-gain-flash-${color}`}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-[#08291b] border-2 border-[#4ade80] text-[#4ade80] font-pixel-title text-[8px] animate-pixel-toast"
                    >
                      <span>+{coinGain.amount}</span>
                      <PixelCoinIcon className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>

                {mines > 0 && (
                  <span
                    title={`${mines} aktif Altın Madeni piyonu`}
                    className="px-1.5 py-0.5 bg-[#08291b] border-2 border-[#4ade80] text-[#4ade80] font-pixel-title text-[7px]"
                  >
                    +{mines}M
                  </span>
                )}
              </div>

              {/* Captured pieces pixel mini-tray */}
              <div className="mt-2.5 pt-2 border-t-2 border-[#2a2147] min-h-[24px] flex flex-wrap items-center gap-0.5">
                {sortedCaptured.length === 0 ? (
                  <span className="text-[11px] text-[#7c719e]">Alınan taş yok</span>
                ) : (
                  sortedCaptured.map((piece, idx) => (
                    <span key={`${piece}-${idx}`} className="w-4 h-4 inline-block">
                      <PixelPieceSvg type={piece} color={capturedColor} />
                    </span>
                  ))
                )}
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
          className={`px-2.5 py-2 border-2 flex items-start gap-2 animate-pixel-toast ${ALERT_STYLES[inlineAlert.variant].box}`}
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
