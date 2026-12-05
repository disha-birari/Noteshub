"use client";

import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (confirmed: boolean) => void;
}

let activeListener: ((req: PendingConfirm) => void) | null = null;

/**
 * Opens an accessible in-app confirmation modal instead of blocking `window.confirm()`.
 */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (typeof window === 'undefined' || !activeListener) {
    return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    activeListener?.({ ...options, resolve });
  });
}

export function ConfirmDialogHost() {
  const [pending, setPending] = useState<PendingConfirm | null>(null);

  useEffect(() => {
    activeListener = (req) => setPending(req);
    return () => {
      activeListener = null;
    };
  }, []);

  if (!pending) return null;

  const closeWith = (value: boolean) => {
    const current = pending;
    setPending(null);
    current.resolve(value);
  };

  return (
    <div className="fixed inset-0 z-[200] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#1C1C1A] border border-[#E5E5DF] dark:border-[#2E2E2A] rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                pending.destructive
                  ? 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]'
                  : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
              }`}
            >
              <AlertTriangle size={17} />
            </div>
            <h3 className="text-base font-bold text-[#141413] dark:text-[#F6F6F3]">
              {pending.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => closeWith(false)}
            className="text-[#8A8A83] hover:text-[#141413] dark:hover:text-white cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <p className="text-xs text-[#575752] dark:text-[#A1A1AA] leading-relaxed">
          {pending.description}
        </p>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => closeWith(false)}
            className="h-9 px-4 rounded-lg border border-[#E5E5DF] dark:border-[#2E2E2A] text-xs font-semibold text-[#575752] dark:text-[#D4D4D8] hover:bg-[#F1F1EC] dark:hover:bg-[#272725] cursor-pointer"
          >
            {pending.cancelLabel || 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => closeWith(true)}
            className={`h-9 px-4 rounded-lg text-xs font-semibold text-white cursor-pointer ${
              pending.destructive
                ? 'bg-[#BE123C] hover:bg-[#9F1239]'
                : 'bg-[#141413] hover:bg-[#272725]'
            }`}
          >
            {pending.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}
