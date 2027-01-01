import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Square } from 'chess.js';
import {
  PixelBoltIcon,
  PixelCoinIcon,
  PixelShieldIcon,
  PixelSwordIcon,
} from './PixelPieces';
import {
  COLOR_NAMES_TR,
  UPGRADE_LIST,
  type GameState,
  type UpgradeDefinition,
  type UpgradeType,
} from '../types/game';
import { canApplyUpgrade, getEligibleSquaresForUpgrade } from '../logic/upgradeEngine';

interface MarketPanelProps {
  state: GameState;
  selectedSquare: Square | null;
  targetingUpgrade: UpgradeType | null;
  onSelectUpgrade: (upgradeType: UpgradeType) => void;
  onCancelTargeting: () => void;
  onRejectedClick: () => void;
}

const UPGRADE_ICONS: Record<UpgradeType, React.ReactNode> = {
  shield: <PixelShieldIcon className="w-5 h-5" />,
  double_step: <PixelBoltIcon className="w-5 h-5" />,
  armor_piercing: <PixelSwordIcon className="w-5 h-5" />,
  gold_mine: <PixelCoinIcon className="w-5 h-5" />,
};

const ACCENT_STYLES: Record<
  UpgradeDefinition['accent'],
  {
    iconBox: string;
    activeCard: string;
    hoverCard: string;
    priceBadge: string;
  }
> = {
  sky: {
    iconBox: 'bg-[#0b233d] border-2 border-[#38bdf8]',
    activeCard: 'border-[#38bdf8] bg-[#0c2744]',
    hoverCard: 'hover:border-[#38bdf8] hover:bg-[#1e1838]',
    priceBadge: 'bg-[#0b233d] border-[#38bdf8] text-[#fef08a]',
  },
  amber: {
    iconBox: 'bg-[#2b1c07] border-2 border-[#facc15]',
    activeCard: 'border-[#facc15] bg-[#332209]',
    hoverCard: 'hover:border-[#facc15] hover:bg-[#1e1838]',
    priceBadge: 'bg-[#2b1c07] border-[#facc15] text-[#fef08a]',
  },
  rose: {
    iconBox: 'bg-[#310a18] border-2 border-[#fb7185]',
    activeCard: 'border-[#fb7185] bg-[#3a0d1d]',
    hoverCard: 'hover:border-[#fb7185] hover:bg-[#1e1838]',
    priceBadge: 'bg-[#310a18] border-[#fb7185] text-[#fef08a]',
  },
  emerald: {
    iconBox: 'bg-[#08291b] border-2 border-[#4ade80]',
    activeCard: 'border-[#4ade80] bg-[#0a3121]',
    hoverCard: 'hover:border-[#4ade80] hover:bg-[#1e1838]',
    priceBadge: 'bg-[#08291b] border-[#4ade80] text-[#fef08a]',
  },
};

export const MarketPanel: React.FC<MarketPanelProps> = ({
  state,
  selectedSquare,
  targetingUpgrade,
  onSelectUpgrade,
  onCancelTargeting,
  onRejectedClick,
}) => {
  const [rejectedKey, setRejectedKey] = useState<{ type: UpgradeType; seq: number } | null>(
    null,
  );

  useEffect(() => {
    if (!rejectedKey) return;
    const timer = window.setTimeout(() => setRejectedKey(null), 320);
    return () => window.clearTimeout(timer);
  }, [rejectedKey]);

  const activeCoins = state.scores[state.turn];
  const marketLocked = Boolean(state.gameOver || state.doubleStep);
  const affordableCount = marketLocked
    ? 0
    : UPGRADE_LIST.filter(
        (def) =>
          activeCoins >= def.cost &&
          getEligibleSquaresForUpgrade(state, def.type).length > 0,
      ).length;
  const hasAffordableUpgrade = affordableCount > 0;

  return (
    <section
      data-testid="market-panel"
      data-has-affordable={hasAffordableUpgrade ? 'true' : 'false'}
      className={`rounded-none bg-[#17122b] border-4 p-3.5 sm:p-4 pixel-shadow transition-colors ${
        hasAffordableUpgrade ? 'border-[#facc15]' : 'border-[#5a468c]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-3 pb-2.5 border-b-2 border-[#2f2552]">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 bg-[#08291b] border-2 border-[#4ade80]">
            <PixelCoinIcon className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-pixel-title text-[11px] sm:text-xs text-[#fef9c3] tracking-wide">
                MARKET
              </h2>
              {hasAffordableUpgrade && (
                <span className="px-1.5 py-0.5 bg-[#2b1c07] border border-[#facc15] text-[#facc15] font-pixel-title text-[7px] animate-pixel-target">
                  {affordableCount} HAZIR!
                </span>
              )}
            </div>
            <p className="text-xs text-[#a599d4] mt-0.5">
              Aktif Oyuncu:{' '}
              <span className="text-[#4ade80] font-bold">
                {COLOR_NAMES_TR[state.turn]}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#291b07] border-2 border-[#facc15] text-[#fef08a] font-pixel-title text-[10px] pixel-shadow-sm">
          <PixelCoinIcon className="w-3.5 h-3.5" />
          <span>{activeCoins} COIN</span>
        </div>
      </div>

      {state.doubleStep && (
        <div className="mb-3 px-3 py-2 bg-[#2b1c07] border-2 border-[#facc15] text-xs text-[#fef08a]">
          Çift Adım 2. hamlesi aktifken market kilitlidir.
        </div>
      )}

      {targetingUpgrade && (
        <div className="mb-3 px-3 py-2 bg-[#231b42] border-2 border-[#4ade80] flex items-center justify-between gap-2 text-xs">
          <span className="text-[#f4f1ff] font-bold">
            Tahtadan uygun taşını seç!
          </span>
          <button
            type="button"
            onClick={onCancelTargeting}
            className="inline-flex items-center gap-1 px-2 py-1 bg-[#3a2d66] hover:bg-[#4e3d85] border-2 border-[#06040d] text-[#fef9c3] font-bold cursor-pointer"
          >
            <X className="w-3 h-3" />
            İptal
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3">
        {UPGRADE_LIST.map((def) => {
          const accent = ACCENT_STYLES[def.accent];
          const eligibleSquares = getEligibleSquaresForUpgrade(state, def.type);
          const canAfford = activeCoins >= def.cost;
          const isAvailable = !marketLocked && canAfford && eligibleSquares.length > 0;
          const isTargeting = targetingUpgrade === def.type;
          const isShaking = rejectedKey?.type === def.type;

          const directTargetOk =
            selectedSquare !== null && canApplyUpgrade(state, selectedSquare, def.type).ok;

          const handleClick = () => {
            if (!isAvailable) {
              setRejectedKey((prev) => ({ type: def.type, seq: (prev?.seq ?? 0) + 1 }));
              onRejectedClick();
              return;
            }
            onSelectUpgrade(def.type);
          };

          return (
            <button
              key={isShaking ? `${def.type}-rej-${rejectedKey?.seq}` : def.type}
              type="button"
              aria-disabled={!isAvailable}
              onClick={handleClick}
              className={[
                'group text-left rounded-none p-3 border-4 flex flex-col justify-between gap-2 pixel-btn',
                isShaking ? 'animate-pixel-reject border-[#ef4444]' : '',
                isTargeting
                  ? accent.activeCard
                  : isAvailable
                    ? `bg-[#191433] border-[#facc15] ${accent.hoverCard} cursor-pointer`
                    : 'bg-[#100c1e] border-[#282042] opacity-55 cursor-not-allowed',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className={`p-1.5 shrink-0 ${accent.iconBox}`}>
                    {UPGRADE_ICONS[def.type]}
                  </div>
                  <div className="min-w-0">
                    <div className="font-pixel-title text-[9px] sm:text-[10px] text-[#f8fafc] leading-snug truncate">
                      {def.name}
                    </div>
                    <div className="text-[11px] text-[#a599d4] truncate mt-0.5">
                      {def.eligibleLabel}
                    </div>
                  </div>
                </div>
              </div>

              <p className="text-xs leading-snug text-[#d9d2f5]">
                {def.shortDesc}
              </p>

              <div className="flex items-center justify-between gap-2 pt-2 border-t-2 border-[#2a2147]">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 border-2 font-pixel-title text-[8px] ${
                    canAfford
                      ? accent.priceBadge
                      : 'bg-[#1b1530] border-[#423663] text-[#8d82b0]'
                  }`}
                >
                  <PixelCoinIcon className="w-3 h-3" />
                  <span>{def.cost} COIN</span>
                </span>

                <span className="text-[11px] font-bold truncate">
                  {isTargeting ? (
                    <span className="text-[#4ade80]">HEDEF SEÇ...</span>
                  ) : directTargetOk && selectedSquare ? (
                    <span className="text-[#facc15]">
                      {selectedSquare.toUpperCase()} UYGULA ▶
                    </span>
                  ) : !canAfford ? (
                    <span className="text-[#fb7185]">
                      -{def.cost - activeCoins} Coin
                    </span>
                  ) : eligibleSquares.length === 0 ? (
                    <span className="text-[#7c719e]">Uygun taş yok</span>
                  ) : (
                    <span className="text-[#a599d4] group-hover:text-[#fef9c3]">
                      {eligibleSquares.length} taş ▶
                    </span>
                  )}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
