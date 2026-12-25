import React from 'react';

type PresetTone = 'oat' | 'clay' | 'sage' | 'heather';

interface ToneIllustrationProps {
  tone?: string;
  compact?: boolean;
  className?: string;
}

const TONE_BG_VAR: Record<PresetTone, string> = {
  oat: 'var(--ui-tone-oat)',
  clay: 'var(--ui-tone-clay)',
  sage: 'var(--ui-tone-sage)',
  heather: 'var(--ui-tone-heather)',
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function resolveCoverBg(tone?: string): string {
  const trimmed = (tone || '').trim();
  if (trimmed === 'oat' || trimmed === 'clay' || trimmed === 'sage' || trimmed === 'heather') {
    return TONE_BG_VAR[trimmed];
  }
  if (HEX_COLOR_RE.test(trimmed)) {
    return trimmed;
  }
  return TONE_BG_VAR.oat;
}

export const ToneIllustration: React.FC<ToneIllustrationProps> = ({
  tone = 'oat',
  compact = false,
  className = '',
}) => {
  const bg = resolveCoverBg(tone);
  const svgTone: PresetTone =
    tone === 'clay' || tone === 'sage' || tone === 'heather' ? tone : 'oat';

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden select-none ${className}`}
      style={{ backgroundColor: bg }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 160 120"
        className={compact ? 'w-11 h-9' : 'w-[62%] max-w-[164px] h-auto'}
        fill="none"
      >
        {svgTone === 'oat' && (
          <>
            <path
              d="M39 77C33 56 46 37 68 35C92 33 113 47 110 69C107 88 86 96 63 92C49 90 42 86 39 77Z"
              fill="var(--ui-spot-clay)"
              opacity="0.88"
            />
            <rect
              x="46"
              y="38"
              width="68"
              height="46"
              rx="9"
              stroke="var(--ui-fg)"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M46 53H114"
              stroke="var(--ui-fg)"
              strokeWidth="2.25"
              strokeLinecap="round"
            />
            <path
              d="M58 68H76"
              stroke="var(--ui-fg)"
              strokeWidth="2.25"
              strokeLinecap="round"
            />
            <circle cx="99" cy="68" r="4" stroke="var(--ui-fg)" strokeWidth="2.25" />
            <path
              d="M124 27L129 22M128 34L135 33M121 21L122 15"
              stroke="var(--ui-fg)"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </>
        )}

        {svgTone === 'clay' && (
          <>
            <path
              d="M48 80C38 64 46 42 66 36C89 29 116 42 117 64C118 84 95 95 72 92C59 90 52 87 48 80Z"
              fill="var(--ui-spot-clay)"
              opacity="0.88"
            />
            <path
              d="M54 66L72 48L106 48L106 82L72 82L54 66Z"
              stroke="var(--ui-fg)"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="74" cy="65" r="5" stroke="var(--ui-fg)" strokeWidth="2.25" />
            <path
              d="M86 60H96M86 70H94"
              stroke="var(--ui-fg)"
              strokeWidth="2.25"
              strokeLinecap="round"
            />
            <path
              d="M36 33L42 36M39 25L44 30M31 41L38 42"
              stroke="var(--ui-fg)"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </>
        )}

        {svgTone === 'sage' && (
          <>
            <path
              d="M43 72C40 50 56 34 79 34C102 34 118 49 114 70C110 89 88 96 66 91C51 88 44 82 43 72Z"
              fill="var(--ui-spot-clay)"
              opacity="0.86"
            />
            <path
              d="M80 32L108 43V65C108 80 95 90 80 95C65 90 52 80 52 65V43L80 32Z"
              stroke="var(--ui-fg)"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M69 63L77 71L93 54"
              stroke="var(--ui-fg)"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M122 33L128 29M125 41L132 41M118 26L121 20"
              stroke="var(--ui-fg)"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </>
        )}

        {svgTone === 'heather' && (
          <>
            <path
              d="M44 76C36 58 49 36 73 35C97 34 117 48 114 70C111 89 91 95 69 91C55 89 48 84 44 76Z"
              fill="var(--ui-spot-clay)"
              opacity="0.86"
            />
            <rect
              x="50"
              y="35"
              width="60"
              height="52"
              rx="10"
              stroke="var(--ui-fg)"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M64 55L74 63L64 71"
              stroke="var(--ui-fg)"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M81 71H96"
              stroke="var(--ui-fg)"
              strokeWidth="2.25"
              strokeLinecap="round"
            />
            <path
              d="M36 31L42 35M40 23L44 29M32 39L38 41"
              stroke="var(--ui-fg)"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
    </div>
  );
};
