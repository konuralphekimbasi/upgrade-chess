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
 * In-flow, fixed-height Quick Market bar placed directly below the chessboard.
 * Never uses fixed/absolute positioning over the board, and keeps a steady
 * minimum height in its passive state so the board never jumps vertically.
 */
export const QuickMarketBar: React.FC<QuickMarketBarProps> = ({
  turn,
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
        className="w-full max-w-[660px] min-h-[62px] rounded-none bg-[#0a261b] border-4 border-[#4ade80] pixel-shadow px-3 py-2 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2 text-xs text-[#dcfce7]">
          {ICONS[targetingUpgrade]}
          <span className="font-pixel-title text-[9px] text-[#4ade80]">
            {def.name.toUpperCase()} SEÇİLDİ
          </span>
          <span className="text-[#fef9c3]">
            — Tahtada parlayan taşını seç (veya boş kareye tıkla)
          </span>
        </div>

        <button
          type="button"
          onClick={onCancelTargeting}
          className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#1b3a2d] hover:bg-[#244f3d] border-2 border-[#06040d] text-[#fef9c3] text-[11px] font-bold pixel-btn cursor-pointer"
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
        className="w-full max-w-[660px] min-h-[62px] rounded-none bg-[#1e153d] border-4 border-[#facc15] pixel-shadow px-3 py-2 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 mr-1">
            <span className="inline-block animate-pixel-coin-spin">
              <PixelCoinIcon className="w-4 h-4" />
            </span>
            <span className="font-pixel-title text-[8px] sm:text-[9px] text-[#fef08a] whitespace-nowrap">
              QUICK MARKET ({coins} COIN):
            </span>
          </div>

          {affordableUpgrades.map((def) => (
            <button
              key={def.type}
              type="button"
              onClick={() => onPickUpgrade(def.type)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 border-2 font-pixel-body text-xs font-bold pixel-btn cursor-pointer ${PILL_ACCENT[def.accent]}`}
            >
              {ICONS[def.type]}
              <span>{def.name}</span>
              <span className="inline-flex items-center gap-0.5 px-1 py-0.5 bg-[#06040d]/60 text-[#facc15] font-pixel-title text-[8px]">
                {def.cost}
                <PixelCoinIcon className="w-2.5 h-2.5" />
              </span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex items-center gap-1 px-2 py-1 bg-[#2b224f] hover:bg-[#3c306e] border-2 border-[#06040d] text-[#d9d2f5] text-[11px] font-bold pixel-btn cursor-pointer shrink-0"
        >
          <X className="w-3 h-3" />
          <span>Kapat / Geç</span>
        </button>
      </div>
    );
  }

  // State 3: Compact passive placeholder (keeps constant height so the board never jumps!)
  return (
    <div
      data-testid="quick-market-bar"
      data-qm-state="passive"
      className="w-full max-w-[660px] min-h-[62px] rounded-none bg-[#130e24] border-4 border-[#322757] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8e82b8]"
    >
      <div className="flex items-center gap-2">
        <PixelCoinIcon className="w-4 h-4 opacity-70" />
        <span className="font-pixel-title text-[8px] text-[#a599d4]">QUICK MARKET</span>
        <span className="text-xs">
          {gameOver
            ? 'Maç sona erdi.'
            : doubleStepActive
              ? 'Çift Adım 2/2 devam ediyor — hamleni tamamla.'
              : dismissedForTurn && affordableUpgrades.length > 0
                ? `${COLOR_NAMES_TR[turn]} için bu tur gizlendi.`
                : `${COLOR_NAMES_TR[turn]} (${coins} Coin) — 2+ Coin olunca yükseltmeler burada parlar.`}
        </span>
      </div>

      {!gameOver && !doubleStepActive && dismissedForTurn && affordableUpgrades.length > 0 && (
        <button
          type="button"
          onClick={onReopen}
          className="px-2.5 py-1 bg-[#231b42] hover:bg-[#32275c] border-2 border-[#facc15] text-[#fef08a] font-pixel-title text-[8px] pixel-btn cursor-pointer"
        >
          AÇ ({affordableUpgrades.length})
        </button>
      )}
    </div>
  );
};
