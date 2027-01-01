import React from 'react';
import {
  PixelBoltIcon,
  PixelCoinIcon,
  PixelCrownIcon,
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
    border: 'border-l-[#6b5b9e]',
    bg: 'bg-[#120e24] text-[#d9d2f5]',
    icon: null,
  },
  capture: {
    border: 'border-l-[#4ade80]',
    bg: 'bg-[#0b2319] text-[#dcfce7]',
    icon: <PixelCoinIcon className="w-3.5 h-3.5" />,
  },
  upgrade: {
    border: 'border-l-[#c084fc]',
    bg: 'bg-[#211238] text-[#f3e8ff]',
    icon: <PixelCoinIcon className="w-3.5 h-3.5" />,
  },
  shield_break: {
    border: 'border-l-[#38bdf8]',
    bg: 'bg-[#0b233d] text-[#e0f2fe]',
    icon: <PixelShieldIcon className="w-3.5 h-3.5" />,
  },
  armor_pierce: {
    border: 'border-l-[#fb7185]',
    bg: 'bg-[#310a18] text-[#ffe4e6]',
    icon: <PixelSwordIcon className="w-3.5 h-3.5" />,
  },
  gold_mine: {
    border: 'border-l-[#facc15]',
    bg: 'bg-[#291b07] text-[#fef9c3]',
    icon: <PixelCoinIcon className="w-3.5 h-3.5" />,
  },
  double_step: {
    border: 'border-l-[#f59e0b]',
    bg: 'bg-[#2b1c07] text-[#fef08a]',
    icon: <PixelBoltIcon className="w-3.5 h-3.5" />,
  },
  check: {
    border: 'border-l-[#ef4444]',
    bg: 'bg-[#330b11] text-[#fee2e2]',
    icon: null,
  },
  game_over: {
    border: 'border-l-[#facc15]',
    bg: 'bg-[#2b1c07] text-[#fef08a]',
    icon: <PixelCrownIcon className="w-4 h-3" />,
  },
};

export const EventLogPanel: React.FC<EventLogPanelProps> = ({ logs }) => {
  return (
    <section className="rounded-none bg-[#17122b] border-4 border-[#5a468c] p-3.5 sm:p-4 pixel-shadow flex flex-col min-h-[200px] max-h-[270px]">
      <div className="flex items-center justify-between gap-2 mb-2.5 pb-2 border-b-2 border-[#2f2552] shrink-0">
        <h2 className="font-pixel-title text-[10px] text-[#fef9c3]">
          SAVAŞ LOGU
        </h2>
        <span className="font-pixel-title text-[8px] text-[#a599d4]">
          {logs.length} KAYIT
        </span>
      </div>

      <div className="overflow-y-auto space-y-1.5 pr-1 flex-1">
        {logs.map((entry) => {
          const meta = KIND_META[entry.kind];
          return (
            <div
              key={entry.id}
              className={`rounded-none px-2.5 py-2 border-2 border-[#241b42] border-l-4 text-xs flex items-start justify-between gap-2 ${meta.border} ${meta.bg}`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <span className="font-pixel-title text-[8px] opacity-75 mt-0.5 shrink-0">
                  #{entry.turnNumber}
                </span>
                {meta.icon && <span className="mt-0.5 shrink-0">{meta.icon}</span>}
                <p className="leading-snug break-words">{entry.message}</p>
              </div>

              {entry.pointsDelta !== undefined && entry.pointsDelta !== 0 && (
                <span
                  className={`shrink-0 inline-flex items-center gap-1 font-pixel-title text-[8px] ${
                    entry.pointsDelta > 0 ? 'text-[#facc15]' : 'text-[#fb7185]'
                  }`}
                >
                  <span>
                    {entry.pointsDelta > 0 ? `+${entry.pointsDelta}` : entry.pointsDelta}
                  </span>
                  <PixelCoinIcon className="w-3 h-3" />
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
