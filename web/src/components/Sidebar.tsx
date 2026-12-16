"use client";

import React, { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import {
  Folder,
  LogOut,
  Compass,
  Clock,
  Settings,
  Bookmark,
  Users,
  MessageSquareText,
  Menu,
  X,
  Brain,
  CalendarRange,
  Timer,
  ShieldCheck,
  Mic,
  Activity,
  Search,
  Sun,
  Moon,
  Target,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { openCommandPalette } from '@/components/CommandPalette';
import { signOut } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { useAuth } from '@/hooks/useAuth';
import { checkIsAdminRole } from '@/lib/storage';
import BrandLogo from '@/components/BrandLogo';

const NAV_GROUPS = [
  {
    label: 'Workspace',
    items: [
      { name: 'For You', icon: Compass, path: '/dashboard' },
      { name: 'My Library', icon: Folder, path: '/dashboard/library' },
      { name: 'Saved Notes', icon: Bookmark, path: '/dashboard/saved' },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { name: 'AI Tutor', icon: MessageSquareText, path: '/dashboard/ai' },
      { name: 'Voice Assistant', icon: Mic, path: '/dashboard/voice' },
      { name: 'AI Study Center', icon: Brain, path: '/dashboard/ai-tools' },
      { name: 'Study Planner', icon: CalendarRange, path: '/dashboard/planner' },
      { name: 'PYQ Predictor', icon: Target, path: '/dashboard/pyq' },
      { name: 'Performance AI', icon: Activity, path: '/dashboard/performance' },
    ],
  },
  {
    label: 'Community & Habits',
    items: [
      { name: 'Study Circles', icon: Users, path: '/dashboard/circles' },
      { name: 'Focus Space', icon: Timer, path: '/dashboard/focus' },
      { name: 'Activity', icon: Clock, path: '/dashboard/activity' },
    ],
  },
  {
    label: 'Moderation',
    items: [{ name: 'Admin Console', icon: ShieldCheck, path: '/dashboard/admin' }],
  },
];

const Sidebar = () => {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [verifiedAdminUid, setVerifiedAdminUid] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    checkIsAdminRole()
      .then((allowed) => {
        if (!cancelled) {
          setVerifiedAdminUid(allowed ? user.uid : null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVerifiedAdminUid(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const isAdmin = Boolean(user && verifiedAdminUid === user.uid);

  const handleSignOut = async () => {
    await signOut(auth);
    router.push('/');
  };

  const handleNavigate = (path: string) => {
    router.push(path);
    setIsMobileOpen(false);
  };

  const isRouteActive = (path: string) => {
    if (path === '/dashboard') return pathname === '/dashboard';
    return pathname === path || pathname.startsWith(`${path}/`);
  };

  const initials =
    user?.displayName
      ?.split(' ')
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() ||
    user?.email?.[0]?.toUpperCase() ||
    'S';

  return (
    <>
      {/* Mobile Top Bar */}
      <div className="lg:hidden fixed top-0 inset-x-0 h-14 bg-[#FBFBF9]/95 backdrop-blur-md border-b border-[#E5E5DF] px-4 flex items-center justify-between z-30">
        <button
          type="button"
          onClick={() => handleNavigate('/dashboard')}
          className="cursor-pointer"
        >
          <BrandLogo size="sm" />
        </button>
        <button
          type="button"
          onClick={() => setIsMobileOpen(true)}
          aria-label="Open navigation menu"
          className="w-9 h-9 bg-white border border-[#E5E5DF] rounded-lg flex items-center justify-center text-[#141413] hover:bg-[#F1F1EC] transition-colors cursor-pointer"
        >
          <Menu size={18} />
        </button>
      </div>

      {/* Mobile Backdrop */}
      {isMobileOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-[#141413]/35 backdrop-blur-xs z-40"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      {/* Architectural Left Rail */}
      <aside
        className={`w-64 bg-[#FBFBF9] border-r border-[#E5E5DF] flex flex-col fixed inset-y-0 left-0 z-50 transition-transform duration-200 ease-out ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-[#E5E5DF]/70 shrink-0">
          <button
            type="button"
            onClick={() => handleNavigate('/dashboard')}
            className="cursor-pointer"
          >
            <BrandLogo size="md" />
          </button>
          <button
            type="button"
            onClick={() => setIsMobileOpen(false)}
            aria-label="Close menu"
            className="lg:hidden p-1.5 text-[#8A8A83] hover:text-[#141413] rounded-md cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5 scrollbar-none">
          <button
            type="button"
            onClick={() => {
              setIsMobileOpen(false);
              openCommandPalette();
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-[#E5E5DF] text-xs text-[#575752] hover:border-[#1D4ED8] transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <Search size={14} className="text-[#8A8A83]" />
              Quick Jump...
            </span>
            <kbd className="px-1.5 py-0.5 rounded bg-[#F1F1EC] text-[10px] font-mono text-[#8A8A83]">
              Ctrl K
            </kbd>
          </button>

          {NAV_GROUPS.filter((group) => group.label !== 'Moderation' || isAdmin).map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="px-3 pb-1 text-[11px] font-semibold text-[#8A8A83] tracking-wide">
                {group.label}
              </div>
              {group.items.map((item) => {
                const active = isRouteActive(item.path);
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => handleNavigate(item.path)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] transition-all relative cursor-pointer ${
                      active
                        ? 'bg-[#FFFFFF] text-[#141413] font-semibold border border-[#E5E5DF] shadow-xs'
                        : 'text-[#575752] font-medium hover:bg-[#F1F1EC] hover:text-[#141413] border border-transparent'
                    }`}
                  >
                    {active && (
                      <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#1D4ED8]" />
                    )}
                    <item.icon
                      size={16}
                      strokeWidth={active ? 2.1 : 1.75}
                      className={active ? 'text-[#1D4ED8]' : 'text-[#8A8A83]'}
                    />
                    <span className="truncate">{item.name}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Identity & Actions */}
        <div className="p-3 border-t border-[#E5E5DF] bg-[#FBFBF9] space-y-1.5 shrink-0">
          {user && (
            <div className="px-2.5 py-2 rounded-lg bg-white border border-[#E5E5DF] flex items-center gap-2.5 mb-1.5">
              <div className="w-7 h-7 rounded-md bg-[#141413] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#141413] truncate">
                  {user.displayName || 'Student'}
                </p>
                <p className="text-[11px] text-[#8A8A83] truncate">{user.email}</p>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            className="w-full flex items-center justify-center gap-2 px-2.5 py-1.5 rounded-lg border border-[#E5E5DF] bg-white text-xs font-medium text-[#575752] hover:text-[#141413] transition-colors cursor-pointer"
          >
            {resolvedTheme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            {resolvedTheme === 'dark' ? 'Light Mode' : 'Night Mode'}
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => handleNavigate('/dashboard/settings')}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                pathname === '/dashboard/settings'
                  ? 'bg-white border-[#E5E5DF] text-[#141413] font-semibold'
                  : 'border-transparent text-[#575752] hover:bg-[#F1F1EC] hover:text-[#141413]'
              }`}
            >
              <Settings size={14} />
              Settings
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium text-[#BE123C] hover:bg-[#FFF1F2] transition-colors cursor-pointer"
            >
              <LogOut size={14} />
              Sign out
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
