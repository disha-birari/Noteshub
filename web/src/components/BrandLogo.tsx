"use client";

import React from 'react';

interface BrandLogoProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  showTag?: boolean;
}

/**
 * Custom architectural folio + bookmark brand mark for Noteshub.
 */
export default function BrandLogo({
  variant = 'dark',
  size = 'md',
  showTag = false,
}: BrandLogoProps) {
  const iconBox =
    size === 'sm' ? 'w-7 h-7 rounded-md' : size === 'lg' ? 'w-10 h-10 rounded-xl' : 'w-8 h-8 rounded-lg';
  const textSize =
    size === 'sm' ? 'text-base' : size === 'lg' ? 'text-xl' : 'text-[17px]';
  const isLightText = variant === 'light';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className={`${iconBox} flex items-center justify-center shrink-0 ${
          isLightText
            ? 'bg-white text-[#141413]'
            : 'bg-[#141413] text-white shadow-xs'
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          className={size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-5 h-5' : 'w-[18px] h-[18px]'}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M5 4.75C5 3.7835 5.7835 3 6.75 3H17.25C18.2165 3 19 3.7835 19 4.75V20.25L12 16.5L5 20.25V4.75Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M9 8.25H15M9 11.75H13"
            stroke={isLightText ? '#1D4ED8' : '#93C5FD'}
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <div className="flex items-center gap-2">
        <span
          className={`${textSize} font-bold tracking-tight ${
            isLightText ? 'text-white' : 'text-[#141413]'
          }`}
        >
          Noteshub
        </span>
        {showTag && (
          <span
            className={`text-[10px] font-mono font-medium px-1.5 py-0.5 rounded border ${
              isLightText
                ? 'border-white/20 text-white/75 bg-white/10'
                : 'border-[#E5E5DF] text-[#575752] bg-[#F1F1EC]'
            }`}
          >
            STUDY OS
          </span>
        )}
      </div>
    </div>
  );
}
