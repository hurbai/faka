import React from 'react';

interface BrandLogoProps {
  name?: string;
  size?: 'sm' | 'md';
  showText?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  name = 'Faka',
  size = 'md',
  showText = true,
}) => {
  const iconSize = size === 'sm' ? 24 : 28;
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span
        className="inline-flex items-center justify-center rounded-[9px] shrink-0"
        style={{
          width: iconSize,
          height: iconSize,
          backgroundColor: 'var(--ui-primary)',
          color: 'var(--ui-fg-on-primary)',
        }}
        aria-hidden="true"
      >
        <svg
          width={iconSize - 10}
          height={iconSize - 10}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <path d="M3 10h18" />
          <circle cx="8" cy="14.5" r="1.2" fill="#D97757" stroke="none" />
        </svg>
      </span>
      {showText && (
        <span
          className="ui-serif font-semibold tracking-tight whitespace-nowrap"
          style={{
            fontSize: size === 'sm' ? '15px' : '17px',
            color: 'var(--ui-fg)',
          }}
        >
          {name}
        </span>
      )}
    </span>
  );
};
