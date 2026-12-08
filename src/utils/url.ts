export const DEFAULT_WHATSAPP_MESSAGE =
  'Assalamualaikum admin, saya dari sosmed Instagram / Tiktok Qin Hotel Banjarbaru, mau pesan kamar, apakah ada promo?';

export function isSafeHref(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

export function getSafeHref(rawUrl: string): string {
  return isSafeHref(rawUrl) ? rawUrl.trim() : '#';
}

export function getWhatsAppHref(
  rawUrl: string,
  options?: { isWhatsApp?: boolean; fallbackPhone?: string }
): string {
  const safe = getSafeHref(rawUrl);

  if (
    (safe === '#' || safe.startsWith('#')) &&
    options?.isWhatsApp &&
    options.fallbackPhone
  ) {
    const digits = options.fallbackPhone.replace(/\D+/g, '');
    if (digits) {
      return `https://wa.me/${digits}?text=${encodeURIComponent(DEFAULT_WHATSAPP_MESSAGE)}`;
    }
  }

  if (safe === '#' || safe.startsWith('#') || safe.startsWith('/')) {
    return safe;
  }

  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();

    if (options?.isWhatsApp && parsed.protocol === 'tel:') {
      const digits = parsed.pathname.replace(/\D+/g, '');
      if (digits) {
        return `https://wa.me/${digits}?text=${encodeURIComponent(DEFAULT_WHATSAPP_MESSAGE)}`;
      }
    }

    const isWaHost =
      host === 'wa.me' ||
      host === 'www.wa.me' ||
      host === 'api.whatsapp.com' ||
      ((host === 'whatsapp.com' || host === 'www.whatsapp.com') &&
        parsed.pathname.startsWith('/send'));

    if (isWaHost) {
      const existingText = parsed.searchParams.get('text');
      if (!existingText || !existingText.trim()) {
        parsed.searchParams.delete('text');
        const base = parsed.toString();
        const sep = base.includes('?') ? '&' : '?';
        return `${base}${sep}text=${encodeURIComponent(DEFAULT_WHATSAPP_MESSAGE)}`;
      }
    }
  } catch {
    return safe;
  }

  return safe;
}

