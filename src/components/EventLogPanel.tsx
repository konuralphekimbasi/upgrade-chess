import React from 'react';
import {
  PixelBoltIcon,
  PixelCoinIcon,
  PixelCrownIcon,
  PixelDecoyMineIcon,
  PixelFreezeIcon,
  PixelMineIcon,
  PixelRadarIcon,
  PixelShieldIcon,
  PixelSwordIcon,
} from './PixelPieces';
import type { GameEventKind, GameEventLog } from '../types/game';

interface EventLogPanelProps {
  logs: GameEventLog[];
}

const KIND_META: Record<
  GameEventKind,
  { border: string; bg: string; icon: React.ReactNode | null }
> = {
  move: {
    border: 'border-l-[#78716c]',
    bg: 'bg-[#191614] text-[#e7e0d2]',
    icon: null,
  },
  capture: {
    border: 'border-l-[#22c55e]',
    bg: 'bg-[#0b2316] text-[#dcfce7]',
    icon: <PixelCoinIcon className="w-3.5 h-3.5" />,
  },
  upgrade: {
    border: 'border-l-[#eab308]',
    bg: 'bg-[#2c210b] text-[#fef9c3]',
    icon: <PixelCoinIcon className="w-3.5 h-3.5" />,
  },
  shield_break: {
    border: 'border-l-[#38bdf8]',
    bg: 'bg-[#0c2744] text-[#e0f2fe]',
    icon: <PixelShieldIcon className="w-3.5 h-3.5" />,
  },
  armor_pierce: {
    border: 'border-l-[#ef4444]',
    bg: 'bg-[#450a0a] text-[#fee2e2]',
    icon: <PixelSwordIcon className="w-3.5 h-3.5" />,
  },
  gold_mine: {
    border: 'border-l-[#facc15]',
    bg: 'bg-[#362208] text-[#fef9c3]',
    icon: <PixelCoinIcon className="w-3.5 h-3.5" />,
  },
  decoyGoldMine: {
    border: 'border-l-[#facc15]',
    bg: 'bg-[#362208] text-[#fef08a]',
    icon: <PixelDecoyMineIcon className="w-3.5 h-3.5" />,
  },
  double_step: {
    border: 'border-l-[#f59e0b]',
    bg: 'bg-[#362008] text-[#fef08a]',
    icon: <PixelBoltIcon className="w-3.5 h-3.5" />,
  },
  landmine: {
    border: 'border-l-[#f97316]',
    bg: 'bg-[#431407] text-[#ffedd5]',
    icon: <PixelMineIcon className="w-3.5 h-3.5" />,
  },
  freeze: {
    border: 'border-l-[#22d3ee]',
    bg: 'bg-[#083344] text-[#cffafe]',
    icon: <PixelFreezeIcon className="w-3.5 h-3.5" />,
  },
  radar: {
    border: 'border-l-[#84cc16]',
    bg: 'bg-[#1a2e05] text-[#ecfccb]',
    icon: <PixelRadarIcon className="w-3.5 h-3.5" />,
  },
  check: {
    border: 'border-l-[#ef4444]',
    bg: 'bg-[#450a0a] text-[#fee2e2]',
    icon: null,
  },
  game_over: {
    border: 'border-l-[#eab308]',
    bg: 'bg-[#422006] text-[#fef08a]',
    icon: <PixelCrownIcon className="w-4 h-3" />,
  },
};

export const EventLogPanel: React.FC<EventLogPanelProps> = ({ logs }) => {
  return (
    <section className="rounded-sm bg-[#211d1a] border-[3px] border-[#57534e] p-2 pixel-shadow flex flex-col flex-1 min-h-[96px] lg:min-h-0 overflow-hidden">
      <div className="flex items-center justify-between gap-2 mb-1 pb-1 border-b-2 border-[#3b3530] shrink-0">
        <h2 className="font-pixel-title text-[9px] text-[#eab308]">
          SAVAŞ LOGU
        </h2>
        <span className="font-pixel-title text-[7px] text-[#a8a29e]">
          {logs.length} KAYIT
        </span>
      </div>

      <div className="overflow-y-auto space-y-1 pr-1 flex-1">
        {logs.map((entry) => {
          const meta = KIND_META[entry.kind];
          return (
            <div
              key={entry.id}
              className={`rounded-none px-2 py-1.5 border border-[#332e2a] border-l-4 text-[11px] flex items-start justify-between gap-2 ${meta.border} ${meta.bg}`}
            >
              <div className="flex items-start gap-1.5 min-w-0">
                <span className="font-pixel-title text-[7px] opacity-75 mt-0.5 shrink-0">
                  #{entry.turnNumber}
                </span>
                {meta.icon && <span className="mt-0.5 shrink-0">{meta.icon}</span>}
                <p className="leading-snug break-words">{entry.message}</p>
              </div>

              {entry.pointsDelta !== undefined && entry.pointsDelta !== 0 && (
                <span
                  className={`shrink-0 inline-flex items-center gap-0.5 font-pixel-title text-[7px] ${
                    entry.pointsDelta > 0 ? 'text-[#facc15]' : 'text-[#fb7185]'
                  }`}
                >
                  <span>
                    {entry.pointsDelta > 0 ? `+${entry.pointsDelta}` : entry.pointsDelta}
                  </span>
                  <PixelCoinIcon className="w-2.5 h-2.5" />
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
