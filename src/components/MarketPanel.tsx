import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Square } from 'chess.js';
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
  UPGRADE_LIST,
  type Color,
  type GameState,
  type UpgradeDefinition,
  type UpgradeType,
} from '../types/game';
import { canApplyUpgrade, getEligibleSquaresForUpgrade } from '../logic/upgradeEngine';

interface MarketPanelProps {
  state: GameState;
  viewerColor: Color;
  isBotTurn?: boolean;
  selectedSquare: Square | null;
  targetingUpgrade: UpgradeType | null;
  focusPulseSeq?: number;
  onSelectUpgrade: (upgradeType: UpgradeType) => void;
  onCancelTargeting: () => void;
  onRejectedClick: () => void;
}

const UPGRADE_ICONS: Record<UpgradeType, React.ReactNode> = {
  shield: <PixelShieldIcon className="w-4 h-4" />,
  double_step: <PixelBoltIcon className="w-4 h-4" />,
  armor_piercing: <PixelSwordIcon className="w-4 h-4" />,
  gold_mine: <PixelCoinIcon className="w-4 h-4" />,
  decoyGoldMine: <PixelDecoyMineIcon className="w-4 h-4" />,
  landmine: <PixelMineIcon className="w-4 h-4" />,
  freeze: <PixelFreezeIcon className="w-4 h-4" />,
  radar: <PixelRadarIcon className="w-4 h-4" />,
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
    iconBox: 'bg-[#172554] border-2 border-[#38bdf8]',
    activeCard: 'border-[#38bdf8] bg-[#172554]',
    hoverCard: 'hover:border-[#38bdf8] hover:bg-[#2c2622]',
    priceBadge: 'bg-[#172554] border-[#38bdf8] text-[#fef08a]',
  },
  amber: {
    iconBox: 'bg-[#422006] border-2 border-[#eab308]',
    activeCard: 'border-[#eab308] bg-[#451a03]',
    hoverCard: 'hover:border-[#eab308] hover:bg-[#2c2622]',
    priceBadge: 'bg-[#422006] border-[#eab308] text-[#fef08a]',
  },
  rose: {
    iconBox: 'bg-[#450a0a] border-2 border-[#ef4444]',
    activeCard: 'border-[#ef4444] bg-[#450a0a]',
    hoverCard: 'hover:border-[#ef4444] hover:bg-[#2c2622]',
    priceBadge: 'bg-[#450a0a] border-[#ef4444] text-[#fef08a]',
  },
  emerald: {
    iconBox: 'bg-[#052e16] border-2 border-[#22c55e]',
    activeCard: 'border-[#22c55e] bg-[#052e16]',
    hoverCard: 'hover:border-[#22c55e] hover:bg-[#2c2622]',
    priceBadge: 'bg-[#052e16] border-[#22c55e] text-[#fef08a]',
  },
  yellow: {
    iconBox: 'bg-[#422006] border-2 border-[#facc15]',
    activeCard: 'border-[#facc15] bg-[#422006]',
    hoverCard: 'hover:border-[#facc15] hover:bg-[#2c2622]',
    priceBadge: 'bg-[#422006] border-[#facc15] text-[#fef08a]',
  },
  orange: {
    iconBox: 'bg-[#431407] border-2 border-[#f97316]',
    activeCard: 'border-[#f97316] bg-[#431407]',
    hoverCard: 'hover:border-[#f97316] hover:bg-[#2c2622]',
    priceBadge: 'bg-[#431407] border-[#f97316] text-[#fef08a]',
  },
  cyan: {
    iconBox: 'bg-[#083344] border-2 border-[#22d3ee]',
    activeCard: 'border-[#22d3ee] bg-[#083344]',
    hoverCard: 'hover:border-[#22d3ee] hover:bg-[#2c2622]',
    priceBadge: 'bg-[#083344] border-[#22d3ee] text-[#fef08a]',
  },
  lime: {
    iconBox: 'bg-[#1a2e05] border-2 border-[#84cc16]',
    activeCard: 'border-[#84cc16] bg-[#1a2e05]',
    hoverCard: 'hover:border-[#84cc16] hover:bg-[#2c2622]',
    priceBadge: 'bg-[#1a2e05] border-[#84cc16] text-[#fef08a]',
  },
};

export const MarketPanel: React.FC<MarketPanelProps> = ({
  state,
  viewerColor,
  isBotTurn = false,
  selectedSquare,
  targetingUpgrade,
  focusPulseSeq = 0,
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

  const activeCoins = state.scores[viewerColor];
  const marketLocked = Boolean(state.gameOver || state.doubleStep || isBotTurn);
  const swordRescueActive =
    !marketLocked && state.checkmateDanger?.defenderColor === viewerColor;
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
      key={focusPulseSeq > 0 ? `market-focus-${focusPulseSeq}` : 'market-static'}
      data-testid="market-panel"
      data-has-affordable={hasAffordableUpgrade ? 'true' : 'false'}
      className={`shrink-0 rounded-sm bg-[#211d1a] border-[3px] p-2 pixel-shadow transition-colors ${
        hasAffordableUpgrade ? 'border-[#eab308]' : 'border-[#57534e]'
      } ${focusPulseSeq > 0 ? 'animate-market-focus' : ''}`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5 pb-1.5 border-b-2 border-[#3b3530]">
        <div className="flex items-center gap-2">
          <div className="p-1 bg-[#450a0a] border-2 border-[#eab308]">
            <PixelCoinIcon className="w-4 h-4" />
          </div>
          <div className="flex items-center gap-2">
            <h2 className="font-pixel-title text-[10px] text-[#f5f0e1] tracking-wide">
              UPGRADE SHOP
            </h2>
            {hasAffordableUpgrade && (
              <span className="px-1.5 py-0.5 bg-[#422006] border border-[#eab308] text-[#facc15] font-pixel-title text-[7px] animate-pixel-target">
                {affordableCount} HAZIR!
              </span>
            )}
          </div>
        </div>

        <div className="arcade-led-box flex items-center gap-1.5 px-2 py-1 font-pixel-title text-[9px] arcade-led-text">
          <PixelCoinIcon className="w-3 h-3" />
          <span>{activeCoins} COIN</span>
        </div>
      </div>

      {state.doubleStep && (
        <div className="mb-1.5 px-2 py-1 bg-[#422006] border-2 border-[#eab308] text-[10px] text-[#fef08a]">
          Çift Adım 2. hamlesi aktifken market kilitlidir.
        </div>
      )}

      {targetingUpgrade && (
        <div className="mb-1.5 px-2 py-1 bg-[#292524] border-2 border-[#22c55e] flex items-center justify-between gap-2 text-xs">
          <span className="text-[#f5f0e1] font-bold">
            {targetingUpgrade === 'landmine'
              ? 'Yarı sahandan boş kare seç!'
              : targetingUpgrade === 'freeze' || targetingUpgrade === 'radar'
                ? 'Tahtadan rakip taş seç!'
                : 'Tahtadan uygun taşını seç!'}
          </span>
          <button
            type="button"
            onClick={onCancelTargeting}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#dc2626] hover:bg-[#ef4444] border-2 border-[#1c1917] text-[#fef9c3] font-bold arcade-btn cursor-pointer"
          >
            <X className="w-3 h-3" />
            İptal
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        {UPGRADE_LIST.map((def) => {
          const accent = ACCENT_STYLES[def.accent];
          const eligibleSquares = getEligibleSquaresForUpgrade(state, def.type);
          const isShieldUsed =
            def.type === 'shield' && state.shieldPurchasedBy[viewerColor];
          const canAfford = activeCoins >= def.cost;
          const isAvailable =
            !marketLocked && !isShieldUsed && canAfford && eligibleSquares.length > 0;
          const isTargeting = targetingUpgrade === def.type;
          const isShaking = rejectedKey?.type === def.type;

          const directTargetOk =
            selectedSquare !== null && canApplyUpgrade(state, selectedSquare, def.type).ok;
          const isSwordRescueCard =
            swordRescueActive && def.type === 'armor_piercing' && isAvailable;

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
              title={`${def.name} (${def.cost}c) — ${def.shortDesc}`}
              data-testid={`market-card-${def.type}`}
              data-sword-rescue={isSwordRescueCard ? 'true' : undefined}
              data-shield-used={isShieldUsed ? 'true' : undefined}
              aria-disabled={!isAvailable}
              onClick={handleClick}
              className={[
                'group text-left rounded-md px-2 py-1.5 border-[3px] flex items-center justify-between gap-1.5 arcade-btn',
                isShaking ? 'animate-pixel-reject border-[#ef4444]' : '',
                isSwordRescueCard ? 'animate-market-focus border-[#facc15] bg-[#450a0a]' : '',
                isTargeting
                  ? accent.activeCard
                  : isAvailable
                    ? `bg-[#2b2521] border-[#eab308] ${accent.hoverCard} cursor-pointer`
                    : 'bg-[#171412] border-[#332e2a] opacity-60 cursor-not-allowed',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <div className={`p-1 shrink-0 ${accent.iconBox}`}>
                  {UPGRADE_ICONS[def.type]}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="font-pixel-title text-[8px] text-[#f5f0e1] leading-snug truncate">
                      {def.name}
                    </span>
                    {isSwordRescueCard && (
                      <span className="px-1 py-0.5 bg-[#eab308] text-[#1c1917] font-pixel-title text-[6px] shrink-0 animate-pixel-target">
                        KILIÇ!
                      </span>
                    )}
                  </div>
                  {isShieldUsed ? (
                    <span className="font-pixel-title text-[6px] text-[#f87171]">
                      KULLANILDI
                    </span>
                  ) : isTargeting ? (
                    <span className="text-[10px] font-bold text-[#4ade80]">SEÇ...</span>
                  ) : directTargetOk && selectedSquare ? (
                    <span className="text-[10px] font-bold text-[#facc15]">
                      {selectedSquare.toUpperCase()} ▶
                    </span>
                  ) : null}
                </div>
              </div>

              <span
                className={`shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 border font-pixel-title text-[7px] ${
                  canAfford && !isShieldUsed
                    ? accent.priceBadge
                    : 'bg-[#211d1a] border-[#44403c] text-[#a8a29e]'
                }`}
              >
                <span>{def.cost}c</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
