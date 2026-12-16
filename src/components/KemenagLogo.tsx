import React from 'react';

interface KemenagLogoProps {
  className?: string;
}

/**
 * Vector emblem inspired by Kementerian Agama Republik Indonesia ("Ikhlas Beramal").
 */
export function KemenagLogo({ className = 'w-12 h-12' }: KemenagLogoProps) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="Logo Kementerian Agama Republik Indonesia"
    >
      {/* Outer Gold & Dark Emerald Pentagonal Crest */}
      <path
        d="M60 6L110 42L91 103H29L10 42L60 6Z"
        fill="#045D3A"
        stroke="#FACC15"
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
      <path
        d="M60 12L103.5 43.5L87 97H33L16.5 43.5L60 12Z"
        fill="#067247"
        stroke="#FEF08A"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Five-pointed Star at Top */}
      <path
        d="M60 20L62.8 26.8L70 27.3L64.4 32L66.2 39L60 35.1L53.8 39L55.6 32L50 27.3L57.2 26.8L60 20Z"
        fill="#FACC15"
      />

      {/* Left Rice Stalks (Padi) */}
      <path
        d="M35 80C26 68 25 53 33 41"
        stroke="#FACC15"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <ellipse cx="29" cy="48" rx="3" ry="1.8" transform="rotate(-30 29 48)" fill="#FDE047" />
      <ellipse cx="27" cy="56" rx="3" ry="1.8" transform="rotate(-15 27 56)" fill="#FDE047" />
      <ellipse cx="28" cy="64" rx="3" ry="1.8" transform="rotate(5 28 64)" fill="#FDE047" />
      <ellipse cx="31" cy="72" rx="3" ry="1.8" transform="rotate(20 31 72)" fill="#FDE047" />

      {/* Right Cotton Branch (Kapas) */}
      <path
        d="M85 80C94 68 95 53 87 41"
        stroke="#FACC15"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="91" cy="48" r="3.2" fill="#FFFFFF" stroke="#DCFCE7" strokeWidth="1" />
      <circle cx="93" cy="56" r="3.2" fill="#FFFFFF" stroke="#DCFCE7" strokeWidth="1" />
      <circle cx="92" cy="64" r="3.2" fill="#FFFFFF" stroke="#DCFCE7" strokeWidth="1" />
      <circle cx="89" cy="72" r="3.2" fill="#FFFFFF" stroke="#DCFCE7" strokeWidth="1" />

      {/* Open Book / Al-Qur'an */}
      <path
        d="M39 51C46 49 54 51 60 55C66 51 74 49 81 51V68C74 66 66 68 60 72C54 68 46 66 39 68V51Z"
        fill="#FFFFFF"
        stroke="#FACC15"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <line x1="60" y1="55" x2="60" y2="72" stroke="#045D3A" strokeWidth="1.8" />
      <line x1="44" y1="56" x2="55" y2="57.5" stroke="#047857" strokeWidth="1.4" strokeLinecap="round" />
      <line x1="44" y1="61" x2="55" y2="62.5" stroke="#047857" strokeWidth="1.4" strokeLinecap="round" />
      <line x1="65" y1="57.5" x2="76" y2="56" stroke="#047857" strokeWidth="1.4" strokeLinecap="round" />
      <line x1="65" y1="62.5" x2="76" y2="61" stroke="#047857" strokeWidth="1.4" strokeLinecap="round" />

      {/* Lotus / Pedestal */}
      <path
        d="M46 76C51 73 56 75 60 78C64 75 69 73 74 76C70 81 65 82 60 82C55 82 50 81 46 76Z"
        fill="#FACC15"
      />

      {/* Bottom Ribbon */}
      <rect
        x="24"
        y="85"
        width="72"
        height="13"
        rx="4"
        fill="#FFFFFF"
        stroke="#FACC15"
        strokeWidth="1.8"
      />
      <text
        x="60"
        y="94"
        textAnchor="middle"
        fill="#045D3A"
        fontSize="6.6"
        fontWeight="800"
        fontFamily="sans-serif"
        letterSpacing="0.4"
      >
        IKHLAS BERAMAL
      </text>
    </svg>
  );
}
