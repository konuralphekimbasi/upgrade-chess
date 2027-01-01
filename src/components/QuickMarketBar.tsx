import React from 'react';
import { X } from 'lucide-react';
import {
  PixelBoltIcon,
  PixelCoinIcon,
  PixelShieldIcon,
  PixelSwordIcon,
} from './PixelPieces';
import {
  COLOR_NAMES_TR,
  type Color,
  type UpgradeDefinition,
  type UpgradeType,
} from '../types/game';

interface QuickMarketBarProps {
  turn: Color;
  coins: number;
  affordableUpgrades: UpgradeDefinition[];
  onPickUpgrade: (type: UpgradeType) => void;
  onDismiss: () => void;
}

const ICONS: Record<UpgradeType, React.ReactNode> = {
  shield: <PixelShieldIcon className="w-4 h-4" />,
  double_step: <PixelBoltIcon className="w-4 h-4" />,
  armor_piercing: <PixelSwordIcon className="w-4 h-4" />,
  gold_mine: <PixelCoinIcon className="w-4 h-4" />,
};

const PILL_ACCENT: Record<UpgradeDefinition['accent'], string> = {
  sky: 'bg-[#0b233d] hover:bg-[#103459] border-[#38bdf8] text-[#e0f2fe]',
  amber: 'bg-[#2b1c07] hover:bg-[#3f290a] border-[#facc15] text-[#fef9c3]',
  rose: 'bg-[#310a18] hover:bg-[#491024] border-[#fb7185] text-[#ffe4e6]',
  emerald: 'bg-[#08291b] hover:bg-[#0e3f2a] border-[#4ade80] text-[#dcfce7]',
};

/**
 * Compact, non-intrusive Atari suggestion bar that appears when the active player
 * has enough Coins for at least one upgrade with eligible pieces on the board.
 */
export const QuickMarketBar: React.FC<QuickMarketBarProps> = ({
  turn,
  coins,
  affordableUpgrades,
  onPickUpgrade,
  onDismiss,
}) => {
  if (affordableUpgrades.length === 0) return null;

  return (
    <div
      data-testid="quick-market-bar"
      className="w-full max-w-[660px] rounded-none bg-[#1c1538] border-4 border-[#facc15] pixel-shadow px-3 py-2.5 animate-pixel-toast"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <span className="inline-block animate-pixel-coin-spin">
            <PixelCoinIcon className="w-4 h-4" />
          </span>
          <span className="font-pixel-title text-[9px] sm:text-[10px] text-[#fef08a]">
            {COLOR_NAMES_TR[turn].toUpperCase()} • {coins} COIN HAZIR!
          </span>
          <span className="text-xs text-[#c4b5fd] hidden sm:inline">
            Hemen yükseltme seç:
          </span>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex items-center gap-1 px-2 py-1 bg-[#2b224f] hover:bg-[#3c306e] border-2 border-[#06040d] text-[#d9d2f5] text-[11px] font-bold pixel-btn cursor-pointer"
        >
          <X className="w-3 h-3" />
          <span>Şimdi Değil / Geç</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {affordableUpgrades.map((def) => (
          <button
            key={def.type}
            type="button"
            onClick={() => onPickUpgrade(def.type)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 border-2 font-pixel-body text-xs font-bold pixel-btn cursor-pointer ${PILL_ACCENT[def.accent]}`}
          >
            {ICONS[def.type]}
            <span>{def.name}</span>
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-[#06040d]/55 text-[#facc15] font-pixel-title text-[8px]">
              {def.cost}
              <PixelCoinIcon className="w-2.5 h-2.5" />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
