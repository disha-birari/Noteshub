"use client";

import React, { useEffect, useState } from 'react';
import { ThemeProvider } from 'next-themes';
import { Toaster } from 'sonner';
import { ConfirmDialogHost } from './ConfirmDialogProvider';
import CommandPalette from './CommandPalette';
import { WifiOff } from 'lucide-react';

export default function AppProviders({ children }: { children: React.ReactNode }) {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const syncOnline = () => setIsOffline(!navigator.onLine);
    syncOnline();
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('Service worker registration skipped:', err);
      });
    }

    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      {isOffline && (
        <div className="fixed bottom-4 left-4 z-[180] px-3 py-2 rounded-lg bg-[#141413] text-white text-xs font-semibold flex items-center gap-2 shadow-lg">
          <WifiOff size={13} className="text-amber-400" />
          Offline Mode · Saved notes &amp; flashcards available from cache
        </div>
      )}
      {children}
      <ConfirmDialogHost />
      <CommandPalette />
      <Toaster richColors position="top-right" closeButton />
    </ThemeProvider>
  );
}
