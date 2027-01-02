import React from 'react';
import { Home, RotateCcw, X } from 'lucide-react';
import {
  PixelBoltIcon,
  PixelCoinIcon,
  PixelCrownIcon,
  PixelDecoyMineIcon,
  PixelFreezeIcon,
  PixelMineIcon,
  PixelPieceSvg,
  PixelRadarIcon,
  PixelShieldIcon,
  PixelSwordIcon,
} from './PixelPieces';
import {
  GAME_MODE_OPTIONS,
  PIECE_NAMES_TR,
  PROMOTION_BONUS_COINS,
  UPGRADE_LIST,
  type Color,
  type GameMode,
  type GameOverState,
  type MatchStats,
  type PieceSymbol,
  type PromotionPiece,
} from '../types/game';

export type SideChoice = 'w' | 'b' | 'random';

interface SideSelectionModalProps {
  mode: GameMode;
  onSelect: (choice: SideChoice) => void;
  onCancel: () => void;
}

export const SideSelectionModal: React.FC<SideSelectionModalProps> = ({
  mode,
  onSelect,
  onCancel,
}) => {
  const modeLabel =
    GAME_MODE_OPTIONS.find((opt) => opt.mode === mode)?.label ?? 'VS BOT';

  return (
    <div
      data-testid="side-selection-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0c0a09]/80 p-4 animate-pixel-toast"
    >
      <div className="w-full max-w-md rounded-md bg-[#211d1a] border-4 border-[#eab308] p-5 pixel-shadow-lg">
        <div className="flex items-center justify-between gap-2 mb-2 pb-2 border-b-2 border-[#3b3530]">
          <div className="flex items-center gap-2">
            <span className="px-1.5 py-0.5 bg-[#991b1b] border border-[#facc15] text-[#fef08a] font-pixel-title text-[7px]">
              {modeLabel}
            </span>
            <h3 className="font-pixel-title text-[10px] sm:text-xs text-[#fef08a]">
              TARAF SEÇ
            </h3>
          </div>
          <button
            type="button"
            data-testid="choose-side-cancel"
            onClick={onCancel}
            aria-label="İptal"
            className="p-1 bg-[#44403c] border-2 border-[#1c1917] text-[#f5f0e1] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5 mt-3">
          <button
            type="button"
            data-testid="choose-side-w"
            onClick={() => onSelect('w')}
            className="flex flex-col items-center gap-2 p-3 rounded-md bg-[#171412] hover:bg-[#2c2622] border-[3px] border-[#f5f0e1] hover:border-[#eab308] arcade-btn cursor-pointer"
          >
            <div className="w-11 h-11">
              <PixelPieceSvg type="k" color="w" />
            </div>
            <span className="font-pixel-title text-[8px] text-[#fef9c3]">
              BEYAZ (P1)
            </span>
            <span className="text-[10px] text-[#a8a29e]">İlk hamle</span>
          </button>

          <button
            type="button"
            data-testid="choose-side-b"
            onClick={() => onSelect('b')}
            className="flex flex-col items-center gap-2 p-3 rounded-md bg-[#171412] hover:bg-[#2c2622] border-[3px] border-[#78716c] hover:border-[#eab308] arcade-btn cursor-pointer"
          >
            <div className="w-11 h-11">
              <PixelPieceSvg type="k" color="b" />
            </div>
            <span className="font-pixel-title text-[8px] text-[#fef9c3]">
              SİYAH (P2)
            </span>
            <span className="text-[10px] text-[#a8a29e]">CPU başlar</span>
          </button>

          <button
            type="button"
            data-testid="choose-side-random"
            onClick={() => onSelect('random')}
            className="flex flex-col items-center gap-2 p-3 rounded-md bg-[#450a0a] hover:bg-[#7f1d1d] border-[3px] border-[#eab308] arcade-btn cursor-pointer"
          >
            <div className="w-11 h-11 flex items-center justify-center bg-[#171412] border-2 border-[#eab308] font-pixel-title text-lg text-[#facc15]">
              ?
            </div>
            <span className="font-pixel-title text-[8px] text-[#fef08a]">
              RASTGELE
            </span>
            <span className="text-[10px] text-[#fde68a]">50 / 50</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface PromotionModalProps {
  color: Color;
  onSelect: (piece: PieceSymbol) => void;
  onCancel: () => void;
}

const PROMOTION_CHOICES: PromotionPiece[] = ['q', 'r', 'b', 'n'];

export const PromotionModal: React.FC<PromotionModalProps> = ({
  color,
  onSelect,
  onCancel,
}) => {
  return (
    <div
      data-testid="promotion-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0c0a09]/80 p-4"
    >
      <div className="w-full max-w-md rounded-md bg-[#211d1a] border-4 border-[#eab308] p-5 pixel-shadow-lg">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-pixel-title text-xs text-[#fef08a]">
            PİYON TERFİSİ
          </h3>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 bg-[#44403c] border-2 border-[#1c1917] text-[#f5f0e1] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-[#d6cfc2] mb-4">
          Dönüşeceğin taşı seç — alt terfi (down-promotion) daha fazla Coin kazandırır!
        </p>
        <div className="grid grid-cols-4 gap-2.5">
          {PROMOTION_CHOICES.map((piece) => {
            const bonus = PROMOTION_BONUS_COINS[piece];
            return (
              <button
                key={piece}
                type="button"
                data-testid={`promo-choice-${piece}`}
                onClick={() => onSelect(piece)}
                className="flex flex-col items-center gap-1.5 p-2.5 rounded-md bg-[#171412] hover:bg-[#052e16] border-4 border-[#57534e] hover:border-[#22c55e] arcade-btn cursor-pointer"
              >
                <div className="w-11 h-11">
                  <PixelPieceSvg type={piece} color={color} />
                </div>
                <span className="font-pixel-title text-[8px] text-[#f5f0e1]">
                  {PIECE_NAMES_TR[piece].toUpperCase()}
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#422006] border-2 border-[#eab308] text-[#facc15] font-pixel-title text-[8px]">
                  <span>+{bonus}</span>
                  <PixelCoinIcon className="w-3 h-3" />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface GameOverModalProps {
  gameOver: GameOverState;
  turnNumber: number;
  stats: MatchStats;
  onNewGame: () => void;
  onMenu?: () => void;
  onClose: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  gameOver,
  turnNumber,
  stats,
  onNewGame,
  onMenu,
  onClose,
}) => {
  const totalCoinsEarned = stats.pointsEarned.w + stats.pointsEarned.b;
  const isDraw = gameOver.winner === null;
  const arcadeWinnerTitle =
    gameOver.winner === 'w'
      ? 'WHITE WINS!'
      : gameOver.winner === 'b'
        ? 'BLACK WINS!'
        : 'DRAW';

  return (
    <div
      data-testid="game-over-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0c0a09]/60 p-4 animate-pixel-toast"
    >
      <div className="w-full max-w-md rounded-md bg-[#211d1a]/95 border-4 border-[#eab308] p-6 pixel-shadow-lg relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 bg-[#44403c] border-2 border-[#1c1917] text-[#f5f0e1] hover:text-white cursor-pointer"
          aria-label="Kapat"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-col items-center text-center mb-5">
          <div className="w-16 h-14 bg-[#450a0a] border-4 border-[#eab308] flex items-center justify-center mb-3 pixel-shadow-sm">
            <PixelCrownIcon className="w-10 h-8" />
          </div>
          {gameOver.reason === 'checkmate' && (
            <div className="font-pixel-title text-[10px] text-[#fb923c] tracking-widest mb-1">
              CHECKMATE!
            </div>
          )}
          {isDraw && (
            <div
              className={`font-pixel-title text-[9px] tracking-[0.2em] mb-1 ${
                gameOver.reason === 'draw_mutual' ? 'text-[#38bdf8]' : 'text-[#dc2626]'
              }`}
            >
              {gameOver.reason === 'draw_mutual' ? 'FAIR PLAY' : 'GAME OVER'}
            </div>
          )}
          <h2 className="font-pixel-title text-base sm:text-lg text-[#fef08a] leading-snug">
            {arcadeWinnerTitle}
          </h2>
          {isDraw && gameOver.drawReason ? (
            <p
              data-testid="game-over-draw-reason"
              className={`font-pixel-title text-[10px] mt-1.5 tracking-wider ${
                gameOver.reason === 'draw_mutual' ? 'text-[#bae6fd]' : 'text-[#facc15]'
              }`}
            >
              {gameOver.drawReason}
            </p>
          ) : (
            <p className="text-xs font-bold text-[#4ade80] mt-1">
              {gameOver.headline}
            </p>
          )}
          <p className="text-xs text-[#e7e0d2] mt-1">{gameOver.detail}</p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 mb-5">
          <div className="bg-[#171412] border-2 border-[#44403c] p-3 text-center">
            <div className="text-[11px] text-[#a8a29e]">Toplam Tur</div>
            <div className="font-pixel-title text-sm text-[#f5f0e1] mt-1">
              {turnNumber}
            </div>
          </div>
          <div className="bg-[#171412] border-2 border-[#44403c] p-3 text-center">
            <div className="text-[11px] text-[#a8a29e]">Toplam Coin</div>
            <div className="font-pixel-title text-sm text-[#facc15] mt-1 inline-flex items-center gap-1.5">
              <PixelCoinIcon className="w-4 h-4" />
              <span>{totalCoinsEarned}</span>
            </div>
          </div>
          <div className="bg-[#171412] border-2 border-[#44403c] p-3 text-center">
            <div className="text-[11px] text-[#a8a29e]">Beyaz Coin (+ / -)</div>
            <div className="font-pixel-title text-[10px] text-[#facc15] mt-1.5 inline-flex items-center gap-1">
              <PixelCoinIcon className="w-3.5 h-3.5" />
              <span>
                +{stats.pointsEarned.w} / -{stats.pointsSpent.w}
              </span>
            </div>
          </div>
          <div className="bg-[#171412] border-2 border-[#44403c] p-3 text-center">
            <div className="text-[11px] text-[#a8a29e]">Siyah Coin (+ / -)</div>
            <div className="font-pixel-title text-[10px] text-[#facc15] mt-1.5 inline-flex items-center gap-1">
              <PixelCoinIcon className="w-3.5 h-3.5" />
              <span>
                +{stats.pointsEarned.b} / -{stats.pointsSpent.b}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="rematch-btn"
            onClick={onNewGame}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-3 rounded-full bg-[#16a34a] hover:bg-[#22c55e] border-2 border-[#1c1917] text-[#fefce8] font-pixel-title text-[8px] sm:text-[9px] arcade-btn cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            NEW GAME
          </button>
          {onMenu && (
            <button
              type="button"
              data-testid="game-over-menu-btn"
              onClick={onMenu}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-3 rounded-full bg-[#7f1d1d] hover:bg-[#991b1b] border-2 border-[#eab308] text-[#fef9c3] font-pixel-title text-[8px] sm:text-[9px] arcade-btn cursor-pointer"
            >
              <Home className="w-3.5 h-3.5 text-[#fef08a]" />
              MENU
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-3 rounded-full bg-[#44403c] hover:bg-[#57534e] border-2 border-[#1c1917] text-[#f5f0e1] font-pixel-title text-[8px] sm:text-[9px] arcade-btn cursor-pointer"
          >
            TAHTA
          </button>
        </div>
      </div>
    </div>
  );
};

interface RulesModalProps {
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ onClose }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0c0a09]/85 p-4">
      <div className="w-full max-w-lg rounded-md bg-[#211d1a] border-4 border-[#eab308] p-5 sm:p-6 pixel-shadow-lg max-h-[88vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4 pb-3 border-b-2 border-[#3b3530]">
          <div className="flex items-center gap-2.5">
            <PixelCoinIcon className="w-5 h-5" />
            <h2 className="font-pixel-title text-xs sm:text-sm text-[#fef08a]">
              ARCADE KURALLARI
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 bg-[#44403c] border-2 border-[#1c1917] text-[#f5f0e1] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4 text-xs sm:text-sm text-[#e7e0d2]">
          <div className="bg-[#171412] border-2 border-[#eab308] p-3.5">
            <h3 className="font-pixel-title text-[10px] text-[#facc15] mb-2 flex items-center gap-2">
              <PixelCoinIcon className="w-4 h-4" />
              COIN EKONOMİSİ
            </h3>
            <p className="text-xs text-[#e7e0d2] leading-relaxed mb-3">
              Rakip taşları ele geçirdikçe hazinene Coin eklenir. Kendi sıran geldiğinde hamle yapmadan önce Marketten taşlarına güçlendirme alabilirsin.
            </p>
            <div className="grid grid-cols-4 gap-1.5 text-center font-pixel-title text-[8px]">
              <div className="bg-[#211d1a] border-2 border-[#44403c] py-2">
                PİYON
                <div className="text-[#facc15] mt-1">+1 COIN</div>
              </div>
              <div className="bg-[#211d1a] border-2 border-[#44403c] py-2">
                AT / FİL
                <div className="text-[#facc15] mt-1">+3 COIN</div>
              </div>
              <div className="bg-[#211d1a] border-2 border-[#44403c] py-2">
                KALE
                <div className="text-[#facc15] mt-1">+5 COIN</div>
              </div>
              <div className="bg-[#211d1a] border-2 border-[#44403c] py-2">
                VEZİR
                <div className="text-[#facc15] mt-1">+9 COIN</div>
              </div>
            </div>
            <p className="text-[11px] text-[#4ade80] mt-2.5 font-bold">
              ★ En Passant (Geçerken Alma) özel bonusu: +2 COIN!
            </p>
            <p className="text-[11px] text-[#facc15] mt-1">
              ★ Blöf Kuralı: Kalkan ve Zırh Delici yalnızca taş sahibinin sırası geldiğinde görünür.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="font-pixel-title text-[10px] text-[#f5f0e1]">
              MARKET GÜÇLENDİRMELERİ
            </h3>
            {UPGRADE_LIST.map((u) => (
              <div
                key={u.type}
                className="bg-[#171412] border-2 border-[#44403c] p-3 flex items-start gap-2.5"
              >
                <div className="mt-0.5 shrink-0">
                  {u.type === 'shield' && <PixelShieldIcon className="w-5 h-5" />}
                  {u.type === 'double_step' && <PixelBoltIcon className="w-5 h-5" />}
                  {u.type === 'armor_piercing' && <PixelSwordIcon className="w-5 h-5" />}
                  {u.type === 'gold_mine' && <PixelCoinIcon className="w-5 h-5" />}
                  {u.type === 'decoyGoldMine' && <PixelDecoyMineIcon className="w-5 h-5" />}
                  {u.type === 'landmine' && <PixelMineIcon className="w-5 h-5" />}
                  {u.type === 'freeze' && <PixelFreezeIcon className="w-5 h-5" />}
                  {u.type === 'radar' && <PixelRadarIcon className="w-5 h-5" />}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-pixel-title text-[9px] text-[#f5f0e1]">
                      {u.name.toUpperCase()}
                    </span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#422006] border border-[#eab308] text-[#fef08a] font-pixel-title text-[8px]">
                      <PixelCoinIcon className="w-2.5 h-2.5" />
                      {u.cost} COIN
                    </span>
                    <span className="text-[11px] text-[#a8a29e]">({u.eligibleLabel})</span>
                  </div>
                  <p className="text-xs text-[#e7e0d2] mt-1 leading-snug">
                    {u.detailedDesc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full py-3 rounded-full bg-[#16a34a] hover:bg-[#22c55e] border-2 border-[#1c1917] text-[#fefce8] font-pixel-title text-[10px] arcade-btn cursor-pointer"
        >
          ANLAŞILDI, OYUNA DÖN ▶
        </button>
      </div>
    </div>
  );
};
