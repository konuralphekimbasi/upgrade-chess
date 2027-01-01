import React from 'react';
import { X } from 'lucide-react';
import {
  PixelBoltIcon,
  PixelCoinIcon,
  PixelDecoyMineIcon,
  PixelFreezeIcon,
  PixelMineIcon,
  PixelRadarIcon,
  PixelShieldIcon,
  PixelSwordIcon,
} from './PixelPieces';
import {
  UPGRADE_CATALOG,
  type Color,
  type UpgradeDefinition,
  type UpgradeType,
} from '../types/game';

interface QuickMarketBarProps {
  turn: Color;
  coins: number;
  affordableUpgrades: UpgradeDefinition[];
  targetingUpgrade: UpgradeType | null;
  doubleStepActive: boolean;
  gameOver: boolean;
  dismissedForTurn: boolean;
  onPickUpgrade: (type: UpgradeType) => void;
  onCancelTargeting: () => void;
  onDismiss: () => void;
  onReopen: () => void;
}

const ICONS: Record<UpgradeType, React.ReactNode> = {
  shield: <PixelShieldIcon className="w-3.5 h-3.5" />,
  double_step: <PixelBoltIcon className="w-3.5 h-3.5" />,
  armor_piercing: <PixelSwordIcon className="w-3.5 h-3.5" />,
  gold_mine: <PixelCoinIcon className="w-3.5 h-3.5" />,
  decoyGoldMine: <PixelDecoyMineIcon className="w-3.5 h-3.5" />,
  landmine: <PixelMineIcon className="w-3.5 h-3.5" />,
  freeze: <PixelFreezeIcon className="w-3.5 h-3.5" />,
  radar: <PixelRadarIcon className="w-3.5 h-3.5" />,
};

const PILL_ACCENT: Record<UpgradeDefinition['accent'], string> = {
  sky: 'bg-[#2563eb] hover:bg-[#3b82f6] border-[#1c1917] text-[#fefce8]',
  amber: 'bg-[#eab308] hover:bg-[#facc15] border-[#1c1917] text-[#1c1917]',
  rose: 'bg-[#dc2626] hover:bg-[#ef4444] border-[#1c1917] text-[#fefce8]',
  emerald: 'bg-[#16a34a] hover:bg-[#22c55e] border-[#1c1917] text-[#fefce8]',
  yellow: 'bg-[#ca8a04] hover:bg-[#eab308] border-[#1c1917] text-[#fefce8]',
  orange: 'bg-[#ea580c] hover:bg-[#f97316] border-[#1c1917] text-[#fefce8]',
  cyan: 'bg-[#0891b2] hover:bg-[#06b6d4] border-[#1c1917] text-[#fefce8]',
  lime: 'bg-[#4d7c0f] hover:bg-[#65a30d] border-[#1c1917] text-[#fefce8]',
};

/**
 * In-flow, fixed-height Quick Market bar placed directly below the chessboard.
 * Never uses fixed/absolute positioning over the board, and keeps a steady
 * minimum height in its passive state so the board never jumps vertically.
 */
export const QuickMarketBar: React.FC<QuickMarketBarProps> = ({
  coins,
  affordableUpgrades,
  targetingUpgrade,
  doubleStepActive,
  gameOver,
  dismissedForTurn,
  onPickUpgrade,
  onCancelTargeting,
  onDismiss,
  onReopen,
}) => {
  // State 1: Actively selecting a target piece on the board
  if (targetingUpgrade && !gameOver) {
    const def = UPGRADE_CATALOG[targetingUpgrade];
    return (
      <div
        data-testid="quick-market-bar"
        data-qm-state="targeting"
        className="w-full max-w-[min(540px,calc(100vh-308px))] min-h-[44px] rounded-sm bg-[#052e16] border-[3px] border-[#22c55e] pixel-shadow-sm px-2.5 py-1 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2 text-xs text-[#dcfce7]">
          {ICONS[targetingUpgrade]}
          <span className="font-pixel-title text-[8px] sm:text-[9px] text-[#4ade80]">
            {def.name.toUpperCase()}
          </span>
        </div>

        <button
          type="button"
          onClick={onCancelTargeting}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#dc2626] hover:bg-[#ef4444] border-2 border-[#1c1917] text-[#fef9c3] text-[11px] font-bold arcade-btn cursor-pointer"
        >
          <X className="w-3 h-3" />
          <span>İptal</span>
        </button>
      </div>
    );
  }

  // State 2: Active glowing Quick Market with affordable upgrades
  if (!gameOver && !doubleStepActive && !dismissedForTurn && affordableUpgrades.length > 0) {
    return (
      <div
        data-testid="quick-market-bar"
        data-qm-state="active"
        className="w-full max-w-[min(540px,calc(100vh-308px))] min-h-[44px] rounded-sm bg-[#2b2521] border-[3px] border-[#eab308] pixel-shadow-sm px-2.5 py-1 flex flex-wrap items-center justify-between gap-1.5"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 mr-1">
            <span className="inline-block animate-pixel-coin-spin">
              <PixelCoinIcon className="w-3.5 h-3.5" />
            </span>
            <span className="font-pixel-title text-[8px] text-[#fef08a] whitespace-nowrap">
              QUICK MARKET
            </span>
          </div>

          {affordableUpgrades.map((def) => (
            <button
              key={def.type}
              type="button"
              data-testid={`quick-market-${def.type}`}
              onClick={() => onPickUpgrade(def.type)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border-2 font-pixel-body text-[11px] font-bold arcade-btn cursor-pointer ${PILL_ACCENT[def.accent]}`}
            >
              {ICONS[def.type]}
              <span>{def.name}</span>
              <span className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded-full bg-[#1c1917]/80 text-[#facc15] font-pixel-title text-[7px]">
                {def.cost}c
              </span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#44403c] hover:bg-[#57534e] border-2 border-[#1c1917] text-[#f5f0e1] text-[11px] font-bold arcade-btn cursor-pointer shrink-0"
        >
          <X className="w-3 h-3" />
          <span>Geç</span>
        </button>
      </div>
    );
  }

  // State 3: Minimal passive bar (title + coin count only, constant height so board never jumps)
  return (
    <div
      data-testid="quick-market-bar"
      data-qm-state="passive"
      className="w-full max-w-[min(540px,calc(100vh-308px))] min-h-[44px] rounded-sm bg-[#1c1816] border-[3px] border-[#3b3530] px-2.5 py-1 flex items-center justify-between gap-2"
    >
      <div className="flex items-center gap-2">
        <PixelCoinIcon className="w-3.5 h-3.5 opacity-80" />
        <span className="font-pixel-title text-[8px] text-[#eab308]">QUICK MARKET</span>
      </div>

      {!gameOver && !doubleStepActive && dismissedForTurn && affordableUpgrades.length > 0 ? (
        <button
          type="button"
          onClick={onReopen}
          className="px-2.5 py-0.5 rounded-full bg-[#eab308] hover:bg-[#facc15] border-2 border-[#1c1917] text-[#1c1917] font-pixel-title text-[8px] arcade-btn cursor-pointer"
        >
          AÇ ({affordableUpgrades.length})
        </button>
      ) : (
        <span className="font-pixel-title text-[8px] text-[#a8a29e]">
          {coins} COIN
        </span>
      )}
    </div>
  );
};
