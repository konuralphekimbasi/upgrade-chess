import React from 'react';
import { RotateCcw, X } from 'lucide-react';
import {
  PixelBoltIcon,
  PixelCoinIcon,
  PixelCrownIcon,
  PixelPieceSvg,
  PixelShieldIcon,
  PixelSwordIcon,
} from './PixelPieces';
import {
  PIECE_NAMES_TR,
  PROMOTION_BONUS_COINS,
  UPGRADE_LIST,
  type Color,
  type GameOverState,
  type MatchStats,
  type PieceSymbol,
  type PromotionPiece,
} from '../types/game';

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040d]/80 p-4"
    >
      <div className="w-full max-w-md rounded-none bg-[#17122b] border-4 border-[#facc15] p-5 pixel-shadow-lg">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-pixel-title text-xs text-[#fef08a]">
            PİYON TERFİSİ
          </h3>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 bg-[#261e47] border-2 border-[#06040d] text-[#c4b5fd] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-[#c4b5fd] mb-4">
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
                className="flex flex-col items-center gap-1.5 p-2.5 rounded-none bg-[#110d21] hover:bg-[#08291b] border-4 border-[#3c2f66] hover:border-[#4ade80] pixel-btn cursor-pointer"
              >
                <div className="w-11 h-11">
                  <PixelPieceSvg type={piece} color={color} />
                </div>
                <span className="font-pixel-title text-[8px] text-[#fef9c3]">
                  {PIECE_NAMES_TR[piece].toUpperCase()}
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#291b07] border-2 border-[#facc15] text-[#facc15] font-pixel-title text-[8px]">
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
  onClose: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  gameOver,
  turnNumber,
  stats,
  onNewGame,
  onClose,
}) => {
  const totalCoinsEarned = stats.pointsEarned.w + stats.pointsEarned.b;
  const arcadeWinnerTitle =
    gameOver.winner === 'w'
      ? 'WHITE WINS!'
      : gameOver.winner === 'b'
        ? 'BLACK WINS!'
        : 'DRAW GAME';

  return (
    <div
      data-testid="game-over-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040d]/55 p-4 animate-pixel-toast"
    >
      <div className="w-full max-w-md rounded-none bg-[#17122b]/95 border-4 border-[#facc15] p-6 pixel-shadow-lg relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 bg-[#261e47] border-2 border-[#06040d] text-[#c4b5fd] hover:text-white cursor-pointer"
          aria-label="Kapat"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-col items-center text-center mb-5">
          <div className="w-16 h-14 bg-[#2b1c07] border-4 border-[#facc15] flex items-center justify-center mb-3 pixel-shadow-sm">
            <PixelCrownIcon className="w-10 h-8" />
          </div>
          {gameOver.reason === 'checkmate' && (
            <div className="font-pixel-title text-[10px] text-[#fb923c] tracking-widest mb-1">
              CHECKMATE!
            </div>
          )}
          <h2 className="font-pixel-title text-base sm:text-lg text-[#fef08a] leading-snug">
            {arcadeWinnerTitle}
          </h2>
          <p className="text-xs font-bold text-[#4ade80] mt-1">
            {gameOver.headline}
          </p>
          <p className="text-xs text-[#d9d2f5] mt-1">{gameOver.detail}</p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 mb-5">
          <div className="bg-[#110d21] border-2 border-[#3c2f66] p-3 text-center">
            <div className="text-[11px] text-[#a599d4]">Toplam Tur</div>
            <div className="font-pixel-title text-sm text-[#f4f1ff] mt-1">
              {turnNumber}
            </div>
          </div>
          <div className="bg-[#110d21] border-2 border-[#3c2f66] p-3 text-center">
            <div className="text-[11px] text-[#a599d4]">Toplam Coin</div>
            <div className="font-pixel-title text-sm text-[#facc15] mt-1 inline-flex items-center gap-1.5">
              <PixelCoinIcon className="w-4 h-4" />
              <span>{totalCoinsEarned}</span>
            </div>
          </div>
          <div className="bg-[#110d21] border-2 border-[#3c2f66] p-3 text-center">
            <div className="text-[11px] text-[#a599d4]">Beyaz Coin (+ / -)</div>
            <div className="font-pixel-title text-[10px] text-[#facc15] mt-1.5 inline-flex items-center gap-1">
              <PixelCoinIcon className="w-3.5 h-3.5" />
              <span>
                +{stats.pointsEarned.w} / -{stats.pointsSpent.w}
              </span>
            </div>
          </div>
          <div className="bg-[#110d21] border-2 border-[#3c2f66] p-3 text-center">
            <div className="text-[11px] text-[#a599d4]">Siyah Coin (+ / -)</div>
            <div className="font-pixel-title text-[10px] text-[#facc15] mt-1.5 inline-flex items-center gap-1">
              <PixelCoinIcon className="w-3.5 h-3.5" />
              <span>
                +{stats.pointsEarned.b} / -{stats.pointsSpent.b}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            data-testid="rematch-btn"
            onClick={onNewGame}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-none bg-[#4ade80] hover:bg-[#86efac] border-4 border-[#06040d] text-[#06040d] font-pixel-title text-[9px] sm:text-[10px] pixel-btn cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            REMATCH / YENİ OYUN
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-3 rounded-none bg-[#231b42] hover:bg-[#31265c] border-4 border-[#06040d] text-[#f4f1ff] font-pixel-title text-[9px] pixel-btn cursor-pointer"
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040d]/85 p-4">
      <div className="w-full max-w-lg rounded-none bg-[#17122b] border-4 border-[#5a468c] p-5 sm:p-6 pixel-shadow-lg max-h-[88vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4 pb-3 border-b-2 border-[#2f2552]">
          <div className="flex items-center gap-2.5">
            <PixelCoinIcon className="w-5 h-5" />
            <h2 className="font-pixel-title text-xs sm:text-sm text-[#fef08a]">
              ARCADE KURALLARI
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 bg-[#261e47] border-2 border-[#06040d] text-[#c4b5fd] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4 text-xs sm:text-sm text-[#d9d2f5]">
          <div className="bg-[#110d21] border-2 border-[#facc15] p-3.5">
            <h3 className="font-pixel-title text-[10px] text-[#facc15] mb-2 flex items-center gap-2">
              <PixelCoinIcon className="w-4 h-4" />
              COIN EKONOMİSİ
            </h3>
            <p className="text-xs text-[#d9d2f5] leading-relaxed mb-3">
              Rakip taşları ele geçirdikçe hazinene Coin eklenir. Kendi sıran geldiğinde hamle yapmadan önce Marketten taşlarına güçlendirme alabilirsin.
            </p>
            <div className="grid grid-cols-4 gap-1.5 text-center font-pixel-title text-[8px]">
              <div className="bg-[#17122b] border-2 border-[#3c2f66] py-2">
                PİYON
                <div className="text-[#facc15] mt-1">+1 COIN</div>
              </div>
              <div className="bg-[#17122b] border-2 border-[#3c2f66] py-2">
                AT / FİL
                <div className="text-[#facc15] mt-1">+3 COIN</div>
              </div>
              <div className="bg-[#17122b] border-2 border-[#3c2f66] py-2">
                KALE
                <div className="text-[#facc15] mt-1">+5 COIN</div>
              </div>
              <div className="bg-[#17122b] border-2 border-[#3c2f66] py-2">
                VEZİR
                <div className="text-[#facc15] mt-1">+9 COIN</div>
              </div>
            </div>
            <p className="text-[11px] text-[#4ade80] mt-2.5 font-bold">
              ★ En Passant (Geçerken Alma) özel bonusu: +2 COIN!
            </p>
            <p className="text-[11px] text-[#38bdf8] mt-1">
              ★ Blöf Kuralı: Kalkan ve Zırh Delici yalnızca taş sahibinin sırası geldiğinde görünür.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="font-pixel-title text-[10px] text-[#fef9c3]">
              MARKET GÜÇLENDİRMELERİ
            </h3>
            {UPGRADE_LIST.map((u) => (
              <div
                key={u.type}
                className="bg-[#110d21] border-2 border-[#3c2f66] p-3 flex items-start gap-2.5"
              >
                <div className="mt-0.5 shrink-0">
                  {u.type === 'shield' && <PixelShieldIcon className="w-5 h-5" />}
                  {u.type === 'double_step' && <PixelBoltIcon className="w-5 h-5" />}
                  {u.type === 'armor_piercing' && <PixelSwordIcon className="w-5 h-5" />}
                  {u.type === 'gold_mine' && <PixelCoinIcon className="w-5 h-5" />}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-pixel-title text-[9px] text-[#f4f1ff]">
                      {u.name.toUpperCase()}
                    </span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#291b07] border border-[#facc15] text-[#fef08a] font-pixel-title text-[8px]">
                      <PixelCoinIcon className="w-2.5 h-2.5" />
                      {u.cost} COIN
                    </span>
                    <span className="text-[11px] text-[#a599d4]">({u.eligibleLabel})</span>
                  </div>
                  <p className="text-xs text-[#d9d2f5] mt-1 leading-snug">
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
          className="mt-5 w-full py-3 rounded-none bg-[#4ade80] hover:bg-[#86efac] border-4 border-[#06040d] text-[#06040d] font-pixel-title text-[10px] pixel-btn cursor-pointer"
        >
          ANLAŞILDI, OYUNA DÖN ▶
        </button>
      </div>
    </div>
  );
};
