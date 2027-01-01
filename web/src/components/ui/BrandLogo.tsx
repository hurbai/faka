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
  const iconSize = size === 'sm' ? 24 : 30;
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <img
        src="/favicon-192x192.png"
        alt=""
        width={iconSize}
        height={iconSize}
        decoding="async"
        draggable={false}
        className="shrink-0 object-contain"
        style={{ width: iconSize, height: iconSize }}
        aria-hidden="true"
      />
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
