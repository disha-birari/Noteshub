"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Building2, CheckCircle2, Loader2, Search, X } from 'lucide-react';
import {
  REAL_UNIVERSITIES,
  searchRealUniversities,
  UniversityOption,
} from '@/lib/universities';

interface UniversitySelectProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

export default function UniversitySelect({
  value,
  onChange,
  placeholder = 'Search real university (e.g. Savitribai Phule Pune University, IIT Bombay)...',
  className = '',
  disabled = false,
}: UniversitySelectProps) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<UniversityOption[]>(REAL_UNIVERSITIES.slice(0, 10));
  const [searching, setSearching] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    if (!open) return;
    const trimmed = value.trim();
    if (trimmed.length < 2) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const results = await searchRealUniversities(trimmed, controller.signal);
        setOptions(results);
      } catch {
        // Ignore abort errors
      } finally {
        setSearching(false);
      }
    }, 260);

    return () => {
      clearTimeout(timer);
      controller.abort();
      setSearching(false);
    };
  }, [value, open]);

  const isExactVerified = Boolean(
    value.trim() &&
      (REAL_UNIVERSITIES.some(
        (opt) =>
          opt.name.toLowerCase() === value.trim().toLowerCase() ||
          opt.aliases?.some((a) => a.toLowerCase() === value.trim().toLowerCase())
      ) ||
        options.some((opt) => opt.name.toLowerCase() === value.trim().toLowerCase()))
  );

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative">
        <Search
          size={14}
          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
        />
        <input
          type="text"
          disabled={disabled}
          value={value}
          onFocus={() => {
            setOpen(true);
            const q = value.trim().toLowerCase();
            if (q.length < 2) {
              setOptions(REAL_UNIVERSITIES.slice(0, 12));
            } else {
              const instant = REAL_UNIVERSITIES.filter(
                (u) =>
                  u.name.toLowerCase().includes(q) ||
                  u.city?.toLowerCase().includes(q) ||
                  u.aliases?.some((a) => a.toLowerCase().includes(q))
              );
              if (instant.length > 0) setOptions(instant);
            }
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            onChange(nextVal);
            if (!open) setOpen(true);
            const q = nextVal.trim().toLowerCase();
            if (q.length < 2) {
              setOptions(REAL_UNIVERSITIES.slice(0, 12));
            } else {
              const instant = REAL_UNIVERSITIES.filter(
                (u) =>
                  u.name.toLowerCase().includes(q) ||
                  u.city?.toLowerCase().includes(q) ||
                  u.aliases?.some((a) => a.toLowerCase().includes(q))
              );
              setOptions(instant);
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full pl-9 pr-14 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500 disabled:opacity-50"
        />
        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
          {searching && <Loader2 size={13} className="animate-spin text-indigo-500" />}
          {!searching && isExactVerified && (
            <span title="Verified existing university">
              <CheckCircle2 size={14} className="text-emerald-600" />
            </span>
          )}
          {value && !disabled && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(true);
              }}
              className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              title="Clear university"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl z-[120] max-h-60 overflow-y-auto divide-y divide-slate-100">
          <div className="px-3 py-2 bg-slate-50/80 flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-400">
            <span>Verified Existing Universities (ROR Registry)</span>
            {searching && <span className="text-indigo-600">Searching...</span>}
          </div>

          {options.length > 0 ? (
            options.map((opt) => (
              <button
                key={`${opt.name}-${opt.country}`}
                type="button"
                onClick={() => {
                  onChange(opt.name);
                  setOpen(false);
                }}
                className="w-full px-3.5 py-2.5 text-left hover:bg-indigo-50/70 transition-colors flex items-center justify-between gap-2 cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Building2 size={14} className="text-indigo-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800 truncate">{opt.name}</p>
                    <p className="text-[10px] font-semibold text-slate-400 truncate">
                      {opt.city ? `${opt.city} · ${opt.country}` : opt.country}
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[9px] font-black uppercase shrink-0">
                  Verified
                </span>
              </button>
            ))
          ) : (
            <div className="p-4 text-center text-xs font-semibold text-slate-400">
              {searching
                ? 'Searching real university directory...'
                : 'No matching real university found. Try the full official university name.'}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
