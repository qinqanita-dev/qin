import { useState } from 'react';
import { Globe } from 'lucide-react';
import type { SocialLogoItem, SocialPresetIcon } from '../types';

export function SocialPresetSvg({
  preset,
  className = 'w-6 h-6',
}: {
  preset?: SocialPresetIcon;
  className?: string;
}) {
  switch (preset) {
    case 'whatsapp':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 20.5l1.5-5.3A8.5 8.5 0 1 1 21 11.5Z" />
          <path d="M9.3 8.8c.2-.4.4-.4.6-.4h.5c.2 0 .4.1.5.4l.7 1.7c.1.2.1.4-.1.6l-.4.5c-.1.1-.2.3-.1.5.4.7 1 1.4 1.8 1.9.2.1.4.1.5-.1l.6-.6c.2-.2.4-.2.6-.1l1.6.8c.3.1.4.3.4.5 0 .6-.4 1.3-1 1.5-.6.2-1.4.2-2.4-.2-1.5-.6-3-2-3.9-3.6-.6-1-.8-1.9-.6-2.6.1-.4.4-.7.7-1Z" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'tiktok':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M16.6 5.8A4.4 4.4 0 0 1 15 2.5h-3v12.2a2.6 2.6 0 1 1-2-2.5V9.1a5.7 5.7 0 1 0 5 5.6V8.9a7.3 7.3 0 0 0 4.2 1.3V7.2a4.4 4.4 0 0 1-2.6-1.4Z" />
        </svg>
      );
    case 'facebook':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M13.5 21v-7.8h2.6l.4-3h-3V8.3c0-.9.3-1.5 1.5-1.5h1.6V4.1c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1v2.1H7.6v3h2.6V21h3.3Z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.3" cy="6.7" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'email':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M4 5.5A2.5 2.5 0 0 0 1.5 8v8A2.5 2.5 0 0 0 4 18.5h16a2.5 2.5 0 0 0 2.5-2.5V8A2.5 2.5 0 0 0 20 5.5H4Zm0 2 8 5 8-5v1.6l-8 5-8-5V7.5Z" />
        </svg>
      );
    case 'phone':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M6.6 2.8c.4-.4 1-.5 1.5-.3l2.6 1.1c.5.2.8.8.7 1.3l-.5 2.4c-.1.4-.4.8-.8.9l-1.1.4a12.3 12.3 0 0 0 6.4 6.4l.4-1.1c.1-.4.5-.7.9-.8l2.4-.5c.5-.1 1.1.2 1.3.7l1.1 2.6c.2.5.1 1.1-.3 1.5l-1.5 1.5c-.9.9-2.2 1.3-3.5 1-4.8-1.1-9.6-5.9-10.7-10.7-.3-1.3.1-2.6 1-3.5l1.5-1.9Z" />
        </svg>
      );
    case 'website':
    default:
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" />
          <ellipse cx="12" cy="12" rx="4.2" ry="9.5" />
          <path d="M2.8 9.2h18.4M2.8 14.8h18.4" />
        </svg>
      );
  }
}

function SocialLogoButton({
  item,
  onClick,
}: {
  item: SocialLogoItem;
  onClick: (item: SocialLogoItem) => void;
}) {
  const [imgErr, setImgErr] = useState(false);

  return (
    <button
      type="button"
      onClick={() => onClick(item)}
      aria-label={item.label}
      title={item.label}
      className="w-11 h-11 rounded-full flex items-center justify-center text-white/95 hover:text-white hover:scale-110 active:scale-95 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
    >
      {item.iconUrl && !imgErr ? (
        <img
          src={item.iconUrl}
          alt={item.label}
          referrerPolicy="no-referrer"
          onError={() => setImgErr(true)}
          className="w-7 h-7 sm:w-8 sm:h-8 object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
        />
      ) : item.presetIcon && item.presetIcon !== 'custom' ? (
        <SocialPresetSvg
          preset={item.presetIcon}
          className="w-6 h-6 sm:w-7 sm:h-7 drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
        />
      ) : (
        <Globe
          className="w-6 h-6 sm:w-7 sm:h-7 drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
          aria-hidden="true"
        />
      )}
    </button>
  );
}

interface SocialLogoBarProps {
  items: SocialLogoItem[];
  onItemClick: (item: SocialLogoItem) => void;
}

export function SocialLogoBar({ items, onItemClick }: SocialLogoBarProps) {
  if (items.length === 0) return null;

  return (
    <nav
      aria-label="Tautan Sosial & Kontak Hotel"
      className="mt-5 flex flex-wrap items-center justify-center gap-3 sm:gap-5"
    >
      {items.map((item) => (
        <SocialLogoButton key={item.id} item={item} onClick={onItemClick} />
      ))}
    </nav>
  );
}
