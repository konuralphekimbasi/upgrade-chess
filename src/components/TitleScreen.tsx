import React, { useState } from 'react';
import { BookOpen, Bot, Play, Users } from 'lucide-react';
import {
  PixelCoinIcon,
  PixelCrownIcon,
  PixelPieceSvg,
  PixelShieldIcon,
  PixelSwordIcon,
} from './PixelPieces';
import type { GameMode } from '../types/game';
import type { SideChoice } from './GameModals';

type BotDifficulty = Exclude<GameMode, '2p'>;

const BOT_DIFFICULTIES: ReadonlyArray<{ mode: BotDifficulty; label: string }> = [
  { mode: 'bot-easy', label: 'KOLAY' },
  { mode: 'bot-medium', label: 'ORTA' },
  { mode: 'bot-hard', label: 'ZOR' },
  { mode: 'bot-extra-hard', label: 'EKSTRA ZOR' },
];

const SIDE_CHOICES: ReadonlyArray<{ choice: SideChoice; label: string }> = [
  { choice: 'w', label: 'BEYAZ' },
  { choice: 'b', label: 'SİYAH' },
  { choice: 'random', label: 'RASTGELE' },
];

interface TitleScreenProps {
  initialBotDifficulty: BotDifficulty;
  onStart2P: () => void;
  onStartBot: (difficulty: BotDifficulty, side: SideChoice) => void;
  onOpenHowToPlay: () => void;
  onMenuClickSfx: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  initialBotDifficulty,
  onStart2P,
  onStartBot,
  onOpenHowToPlay,
  onMenuClickSfx,
}) => {
  const [vsBotOpen, setVsBotOpen] = useState(false);
  const [selectedDifficulty, setSelectedDifficulty] =
    useState<BotDifficulty>(initialBotDifficulty);
  const [selectedSide, setSelectedSide] = useState<SideChoice>('w');

  return (
    <div
      data-testid="title-screen"
      className="relative z-10 w-full min-h-[min(636px,calc(100vh-208px))] flex flex-col items-center justify-center px-3 py-4 sm:py-6"
    >
      {/* Subtle vintage checkered floor emblem behind title card */}
      <div className="w-full max-w-[580px] rounded-md bg-[#1d1815]/95 border-4 border-[#eab308] p-5 sm:p-7 pixel-shadow-lg flex flex-col items-center text-center relative">
        {/* Decorative Corner Rivets */}
        <span aria-hidden="true" className="absolute top-2 left-2 w-2 h-2 bg-[#eab308] border border-[#0c0a09]" />
        <span aria-hidden="true" className="absolute top-2 right-2 w-2 h-2 bg-[#eab308] border border-[#0c0a09]" />
        <span aria-hidden="true" className="absolute bottom-2 left-2 w-2 h-2 bg-[#eab308] border border-[#0c0a09]" />
        <span aria-hidden="true" className="absolute bottom-2 right-2 w-2 h-2 bg-[#eab308] border border-[#0c0a09]" />

        {/* Retro Pixel Chess Crest */}
        <div className="flex items-center justify-center gap-3 sm:gap-4 mb-3">
          <div className="w-10 h-10 sm:w-12 sm:h-12 bg-[#2b2521] border-2 border-[#f5f0e1] p-1 pixel-shadow-sm">
            <PixelPieceSvg type="n" color="w" />
          </div>
          <div className="w-12 h-12 sm:w-14 sm:h-14 bg-[#7f1d1d] border-[3px] border-[#eab308] p-1.5 flex items-center justify-center pixel-shadow">
            <PixelCrownIcon className="w-9 h-8" />
          </div>
          <div className="w-10 h-10 sm:w-12 sm:h-12 bg-[#2b2521] border-2 border-[#78716c] p-1 pixel-shadow-sm">
            <PixelPieceSvg type="q" color="b" />
          </div>
        </div>

        {/* Arcade Logo Title */}
        <h2 className="font-pixel-title text-base sm:text-xl md:text-2xl text-[#fef9c3] tracking-wider leading-snug arcade-marquee-title">
          TACTICAL UPGRADE CHESS
        </h2>

        {/* Blinking Retro PRESS START Prompt */}
        <p
          data-testid="press-start-label"
          className="mt-2 font-pixel-title text-[8px] sm:text-[10px] text-[#facc15] tracking-widest animate-press-start"
        >
          PRESS START / SELECT MODE
        </p>

        {/* Decorative Thin Gold Divider with Pixel Icons */}
        <div className="w-full flex items-center gap-2 my-4">
          <span className="flex-1 h-[2px] bg-[#44403c]" />
          <PixelShieldIcon className="w-3.5 h-3.5 opacity-90" />
          <PixelSwordIcon className="w-3.5 h-3.5 opacity-90" />
          <PixelCoinIcon className="w-3.5 h-3.5 opacity-90" />
          <span className="flex-1 h-[2px] bg-[#44403c]" />
        </div>

        {/* Primary Arcade Menu Buttons */}
        <div className="w-full max-w-[440px] flex flex-col gap-2.5">
          {/* 1) 2P VERSUS */}
          <button
            type="button"
            data-testid="menu-2p-btn"
            onClick={onStart2P}
            className="w-full py-3 px-4 rounded-md bg-[#dc2626] hover:bg-[#ef4444] border-[3px] border-[#1c1917] text-[#fef9c3] font-pixel-title text-[10px] sm:text-xs tracking-wider flex items-center justify-center gap-2.5 arcade-btn cursor-pointer"
          >
            <Users className="w-4 h-4 text-[#fef08a] shrink-0" />
            <span>2P VERSUS</span>
          </button>

          {/* 2) VS BOT Toggle */}
          <button
            type="button"
            data-testid="menu-vs-bot-btn"
            aria-expanded={vsBotOpen}
            onClick={() => {
              onMenuClickSfx();
              setVsBotOpen((open) => !open);
            }}
            className={[
              'w-full py-3 px-4 rounded-md border-[3px] font-pixel-title text-[10px] sm:text-xs tracking-wider flex items-center justify-center gap-2.5 arcade-btn cursor-pointer',
              vsBotOpen
                ? 'bg-[#eab308] border-[#fef08a] text-[#1c1917]'
                : 'bg-[#292524] hover:bg-[#3b3530] border-[#eab308] text-[#fef9c3]',
            ].join(' ')}
          >
            <Bot
              className={`w-4 h-4 shrink-0 ${vsBotOpen ? 'text-[#991b1b]' : 'text-[#facc15]'}`}
            />
            <span>VS BOT</span>
          </button>

          {/* Inline VS BOT Sub-Options Drawer (Difficulty + Side + START GAME) */}
          {vsBotOpen && (
            <div
              data-testid="menu-vs-bot-panel"
              className="rounded-md bg-[#14110f] border-[3px] border-[#eab308] p-3.5 space-y-3 text-left animate-pixel-toast"
            >
              {/* Difficulty Selector */}
              <div>
                <div className="font-pixel-title text-[7px] sm:text-[8px] text-[#eab308] tracking-wider mb-1.5">
                  ZORLUK SEÇİMİ
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {BOT_DIFFICULTIES.map((diff) => {
                    const active = selectedDifficulty === diff.mode;
                    return (
                      <button
                        key={diff.mode}
                        type="button"
                        data-testid={`menu-diff-${diff.mode}`}
                        data-active={active ? 'true' : 'false'}
                        aria-pressed={active}
                        onClick={() => {
                          onMenuClickSfx();
                          setSelectedDifficulty(diff.mode);
                        }}
                        className={[
                          'py-1.5 px-1.5 rounded-sm border-2 font-pixel-title text-[7px] tracking-tight arcade-btn cursor-pointer text-center',
                          active
                            ? 'bg-[#eab308] border-[#fef08a] text-[#1c1917]'
                            : 'bg-[#26211e] border-[#57534e] text-[#e7e0d2] hover:border-[#eab308]',
                        ].join(' ')}
                      >
                        {diff.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Side Selector */}
              <div>
                <div className="font-pixel-title text-[7px] sm:text-[8px] text-[#eab308] tracking-wider mb-1.5">
                  TARAF SEÇİMİ
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {SIDE_CHOICES.map((opt) => {
                    const active = selectedSide === opt.choice;
                    return (
                      <button
                        key={opt.choice}
                        type="button"
                        data-testid={`menu-side-${opt.choice}`}
                        data-active={active ? 'true' : 'false'}
                        aria-pressed={active}
                        onClick={() => {
                          onMenuClickSfx();
                          setSelectedSide(opt.choice);
                        }}
                        className={[
                          'py-1.5 px-2 rounded-sm border-2 font-pixel-title text-[7px] sm:text-[8px] flex items-center justify-center gap-1.5 arcade-btn cursor-pointer',
                          active
                            ? 'bg-[#b91c1c] border-[#fef08a] text-[#fef9c3]'
                            : 'bg-[#26211e] border-[#57534e] text-[#e7e0d2] hover:border-[#eab308]',
                        ].join(' ')}
                      >
                        {opt.choice === 'w' && (
                          <span className="w-3.5 h-3.5 shrink-0 inline-block">
                            <PixelPieceSvg type="k" color="w" />
                          </span>
                        )}
                        {opt.choice === 'b' && (
                          <span className="w-3.5 h-3.5 shrink-0 inline-block">
                            <PixelPieceSvg type="k" color="b" />
                          </span>
                        )}
                        {opt.choice === 'random' && (
                          <span className="font-pixel-title text-[9px] text-[#facc15]">?</span>
                        )}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* START GAME Button */}
              <button
                type="button"
                data-testid="menu-start-bot-btn"
                onClick={() => onStartBot(selectedDifficulty, selectedSide)}
                className="w-full py-2.5 px-4 rounded-full bg-[#16a34a] hover:bg-[#22c55e] border-2 border-[#1c1917] text-[#fefce8] font-pixel-title text-[9px] sm:text-[10px] tracking-wider flex items-center justify-center gap-2 arcade-btn cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>START GAME</span>
              </button>
            </div>
          )}

          {/* 3) HOW TO PLAY */}
          <button
            type="button"
            data-testid="menu-how-to-play-btn"
            onClick={() => {
              onMenuClickSfx();
              onOpenHowToPlay();
            }}
            className="w-full py-2.5 px-4 rounded-md bg-[#f5f0e1] hover:bg-[#fffbeb] border-[3px] border-[#1c1917] text-[#1c1917] font-pixel-title text-[9px] sm:text-[10px] tracking-wider flex items-center justify-center gap-2 arcade-btn cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[#b91c1c] shrink-0" />
            <span>HOW TO PLAY</span>
          </button>
        </div>
      </div>
    </div>
  );
};
