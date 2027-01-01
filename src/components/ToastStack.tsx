import React from 'react';
import { X } from 'lucide-react';
import {
  PixelBoltIcon,
  PixelCoinIcon,
  PixelShieldIcon,
  PixelSwordIcon,
} from './PixelPieces';
import type { ToastNotification, ToastVariant } from '../types/game';

interface ToastStackProps {
  toasts: ToastNotification[];
  onDismiss: (id: string) => void;
}

const VARIANT_STYLES: Record<ToastVariant, { container: string; icon: React.ReactNode }> = {
  info: {
    container: 'bg-[#1b1536] border-[#a78bfa] text-[#f4f1ff]',
    icon: <PixelBoltIcon className="w-5 h-5" />,
  },
  success: {
    container: 'bg-[#08291b] border-[#4ade80] text-[#dcfce7]',
    icon: <PixelCoinIcon className="w-5 h-5" />,
  },
  shield: {
    container: 'bg-[#0b233d] border-[#38bdf8] text-[#e0f2fe]',
    icon: <PixelShieldIcon className="w-5 h-5" />,
  },
  pierce: {
    container: 'bg-[#310a18] border-[#fb7185] text-[#ffe4e6]',
    icon: <PixelSwordIcon className="w-5 h-5" />,
  },
  gold: {
    container: 'bg-[#2b1c07] border-[#facc15] text-[#fef9c3]',
    icon: <PixelCoinIcon className="w-5 h-5" />,
  },
  warning: {
    container: 'bg-[#2b1c07] border-[#f59e0b] text-[#fef3c7]',
    icon: <PixelBoltIcon className="w-5 h-5" />,
  },
  danger: {
    container: 'bg-[#380b12] border-[#ef4444] text-[#fee2e2]',
    icon: <PixelSwordIcon className="w-5 h-5" />,
  },
};

export const ToastStack: React.FC<ToastStackProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col-reverse gap-2.5 max-w-xs w-[calc(100vw-2rem)] pointer-events-none">
      {toasts.map((toast) => {
        const style = VARIANT_STYLES[toast.variant];
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto animate-pixel-toast rounded-none border-4 px-3.5 py-2.5 pixel-shadow flex items-start gap-2.5 ${style.container}`}
          >
            <div className="mt-0.5 shrink-0">{style.icon}</div>
            <div className="min-w-0 flex-1">
              <div className="font-pixel-title text-[9px] leading-snug tracking-wide">
                {toast.title}
              </div>
              {toast.subtitle && (
                <div className="text-xs opacity-90 mt-1 leading-snug">
                  {toast.subtitle}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              aria-label="Bildirimi kapat"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
