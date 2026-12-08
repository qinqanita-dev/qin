import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type {
  BackgroundSettings,
  FirebaseMediaAsset,
  HotelLinkItem,
  HotelProfile,
  LinkSection,
  PublicHubData,
  SocialLogoItem,
  SocialPresetIcon,
  SubscriberItem,
} from '../types';
import {
  OperationType,
  db,
  handleFirestoreError,
  isBootstrappedAdminUser,
} from './firebase';

// Blueprint volumetric constraints (synchronized verbatim with firebase-blueprint.json & firestore.rules)
export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_\-]+$/,
  EMAIL_PATTERN: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  MAX_ID_LENGTH: 128,
  MAX_SECTIONS: 30,
  MAX_LINKS: 100,
  MAX_SOCIAL_LINKS: 30,
  MAX_URL_LENGTH: 2048,
  MAX_BRAND_LENGTH: 80,
  MAX_SUBTITLE_LENGTH: 160,
  MAX_TAGLINE_LENGTH: 300,
  MAX_ADDRESS_LENGTH: 280,
  MAX_PHONE_LENGTH: 80,
  MAX_EMAIL_LENGTH: 160,
  MAX_SECTION_TITLE_LENGTH: 100,
  MAX_LINK_TITLE_LENGTH: 160,
  MAX_SOCIAL_LABEL_LENGTH: 80,
  MAX_MEDIA_NAME_LENGTH: 200,
  MAX_STORAGE_PATH_LENGTH: 500,
  MAX_MEDIA_BYTES: 80 * 1024 * 1024,
} as const;

const ALLOWED_PRESETS = new Set<SocialPresetIcon>([
  'whatsapp',
  'tiktok',
  'facebook',
  'instagram',
  'email',
  'website',
  'phone',
  'custom',
]);

function normalizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, BLUEPRINT_LIMITS.MAX_ID_LENGTH);
  if (cleaned && BLUEPRINT_LIMITS.ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}_${Date.now().toString(36)}`;
}

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').slice(0, maxLen);
}

export function sanitizeHubPayloadForFirestore(data: {
  profile: HotelProfile;
  background: BackgroundSettings;
  sections: LinkSection[];
  links: HotelLinkItem[];
  socialLinks: SocialLogoItem[];
}) {
  const cleanBrandLogoUrl = clampString(data.profile.brandLogoUrl, BLUEPRINT_LIMITS.MAX_URL_LENGTH);
  const profile: HotelProfile = {
    headerMode: data.profile.headerMode === 'image' && cleanBrandLogoUrl ? 'image' : 'text',
    brandLogoUrl: cleanBrandLogoUrl,
    brandPrimary: clampString(data.profile.brandPrimary, BLUEPRINT_LIMITS.MAX_BRAND_LENGTH),
    brandSecondary: clampString(data.profile.brandSecondary, BLUEPRINT_LIMITS.MAX_BRAND_LENGTH),
    subtitle: clampString(data.profile.subtitle, BLUEPRINT_LIMITS.MAX_SUBTITLE_LENGTH),
    tagline: clampString(data.profile.tagline, BLUEPRINT_LIMITS.MAX_TAGLINE_LENGTH),
    avatarUrl: clampString(data.profile.avatarUrl, BLUEPRINT_LIMITS.MAX_URL_LENGTH),
    hotelAddress: clampString(data.profile.hotelAddress, BLUEPRINT_LIMITS.MAX_ADDRESS_LENGTH),
    hotelPhone: clampString(data.profile.hotelPhone, BLUEPRINT_LIMITS.MAX_PHONE_LENGTH),
    hotelEmail: clampString(data.profile.hotelEmail, BLUEPRINT_LIMITS.MAX_EMAIL_LENGTH),
  };

  const cleanVideoUrl = clampString(data.background.videoUrl, BLUEPRINT_LIMITS.MAX_URL_LENGTH);
  const background: BackgroundSettings = {
    mode: data.background.mode === 'video' && cleanVideoUrl ? 'video' : 'image',
    imageUrl: clampString(data.background.imageUrl, BLUEPRINT_LIMITS.MAX_URL_LENGTH),
    videoUrl: cleanVideoUrl,
    blurAmount: Math.min(24, Math.max(0, Number(data.background.blurAmount) || 0)),
    overlayOpacity: Math.min(85, Math.max(10, Number(data.background.overlayOpacity) || 38)),
  };

  const sections: LinkSection[] = data.sections
    .slice(0, BLUEPRINT_LIMITS.MAX_SECTIONS)
    .map((sec, idx) => ({
      id: normalizeId(sec.id || `sec_${idx}`, 'sec'),
      title: clampString(sec.title ?? '', BLUEPRINT_LIMITS.MAX_SECTION_TITLE_LENGTH).trim(),
      order: Number.isFinite(sec.order) ? sec.order : idx,
    }));

  const defaultSectionId = sections[0]?.id || 'sec-uncategorized';

  const links: HotelLinkItem[] = data.links
    .slice(0, BLUEPRINT_LIMITS.MAX_LINKS)
    .map((link, idx) => ({
      id: normalizeId(link.id || `link_${idx}`, 'link'),
      sectionId: normalizeId(link.sectionId || defaultSectionId, 'sec'),
      title: clampString(link.title || 'Menu', BLUEPRINT_LIMITS.MAX_LINK_TITLE_LENGTH) || 'Menu',
      url: clampString(link.url || '#', BLUEPRINT_LIMITS.MAX_URL_LENGTH) || '#',
      thumbnailUrl: clampString(link.thumbnailUrl, BLUEPRINT_LIMITS.MAX_URL_LENGTH),
      description: clampString(link.description, 400),
      subLinks: Array.isArray(link.subLinks)
        ? link.subLinks
            .filter((sub) => sub && typeof sub.title === 'string' && sub.title.trim())
            .slice(0, 20)
            .map((sub, subIdx) => ({
              id: normalizeId(sub.id || `sub_${subIdx}`, 'sub'),
              title: clampString(sub.title.trim(), 120),
              url: clampString(sub.url || '#', BLUEPRINT_LIMITS.MAX_URL_LENGTH) || '#',
            }))
        : [],
      active: Boolean(link.active),
      clicks: typeof link.clicks === 'number' ? link.clicks : 0,
      lastClickedAt: link.lastClickedAt ?? null,
      order: typeof link.order === 'number' ? link.order : idx,
    }));

  const socialLinks: SocialLogoItem[] = data.socialLinks
    .slice(0, BLUEPRINT_LIMITS.MAX_SOCIAL_LINKS)
    .map((item, idx) => {
      const iconUrl = clampString(item.iconUrl, BLUEPRINT_LIMITS.MAX_URL_LENGTH);
      const preset = ALLOWED_PRESETS.has(item.presetIcon) ? item.presetIcon : 'custom';
      return {
        id: normalizeId(item.id || `soc_${idx}`, 'soc'),
        label: clampString(item.label || 'Logo', BLUEPRINT_LIMITS.MAX_SOCIAL_LABEL_LENGTH) || 'Logo',
        url: clampString(item.url || '#', BLUEPRINT_LIMITS.MAX_URL_LENGTH) || '#',
        iconUrl,
        presetIcon: iconUrl ? 'custom' : preset,
        active: Boolean(item.active),
        clicks: typeof item.clicks === 'number' ? item.clicks : 0,
        order: typeof item.order === 'number' ? item.order : idx,
      };
    });

  return { profile, background, sections, links, socialLinks };
}

export async function loadPublicHubFromFirestore(): Promise<PublicHubData | null> {
  const path = 'hub_config/public';
  try {
    const snap = await getDoc(doc(db, 'hub_config', 'public'));
    if (!snap.exists()) return null;
    const raw = snap.data() as Partial<PublicHubData>;
    if (!raw.profile || !raw.background) return null;
    return {
      profile: raw.profile,
      background: raw.background,
      sections: Array.isArray(raw.sections)
        ? [...raw.sections].sort((a, b) => a.order - b.order)
        : [],
      links: Array.isArray(raw.links)
        ? [...raw.links].filter((l) => l.active).sort((a, b) => a.order - b.order)
        : [],
      socialLinks: Array.isArray(raw.socialLinks)
        ? [...raw.socialLinks].filter((s) => s.active).sort((a, b) => a.order - b.order)
        : [],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('offline') || msg.includes('Failed to get document')) {
      return null;
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveHubConfigToFirestore(
  data: {
    profile: HotelProfile;
    background: BackgroundSettings;
    sections: LinkSection[];
    links: HotelLinkItem[];
    socialLinks: SocialLogoItem[];
  },
  user: User
): Promise<void> {
  const path = 'hub_config/public';
  const docRef = doc(db, 'hub_config', 'public');
  const clean = sanitizeHubPayloadForFirestore(data);

  let existsAlready = false;
  try {
    const snap = await getDoc(docRef);
    existsAlready = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (existsAlready) {
    try {
      await updateDoc(docRef, {
        profile: clean.profile,
        background: clean.background,
        sections: clean.sections,
        links: clean.links,
        socialLinks: clean.socialLinks,
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  } else {
    try {
      await setDoc(docRef, {
        profile: clean.profile,
        background: clean.background,
        sections: clean.sections,
        links: clean.links,
        socialLinks: clean.socialLinks,
        createdByUid: user.uid,
        updatedByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  }
}

export async function listMediaAssetsFromFirestore(
  user: User
): Promise<FirebaseMediaAsset[]> {
  const path = 'media_assets';
  try {
    const colRef = collection(db, 'media_assets');
    const q = isBootstrappedAdminUser(user)
      ? query(colRef, limit(200))
      : query(colRef, where('ownerUid', '==', user.uid), limit(200));
    const snap = await getDocs(q);
    const items: FirebaseMediaAsset[] = snap.docs.map((d) => {
      const data = d.data() as FirebaseMediaAsset;
      return {
        ...data,
        id: data.id || d.id,
      };
    });
    return items.sort((a, b) => {
      const aSec =
        typeof a.createdAt === 'object' && a.createdAt !== null && 'seconds' in a.createdAt
          ? Number((a.createdAt as { seconds?: number }).seconds ?? 0)
          : 0;
      const bSec =
        typeof b.createdAt === 'object' && b.createdAt !== null && 'seconds' in b.createdAt
          ? Number((b.createdAt as { seconds?: number }).seconds ?? 0)
          : 0;
      return bSec - aSec;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function recordDriveMediaAssetInFirestore(
  params: {
    fileId: string;
    name: string;
    kind: 'image' | 'video';
    mimeType: string;
    sizeBytes: number;
    target: string;
  },
  user: User
): Promise<FirebaseMediaAsset> {
  const mediaId = `drv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const assetPayload: FirebaseMediaAsset = {
    id: mediaId,
    name: clampString(params.name, BLUEPRINT_LIMITS.MAX_MEDIA_NAME_LENGTH) || mediaId,
    kind: params.kind,
    url: clampString(`/api/media/drive/${params.fileId}`, BLUEPRINT_LIMITS.MAX_URL_LENGTH),
    storagePath: clampString(
      `gdrive:${params.fileId}`,
      BLUEPRINT_LIMITS.MAX_STORAGE_PATH_LENGTH
    ),
    mimeType: clampString(
      params.mimeType || (params.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
      100
    ),
    sizeBytes: Math.min(BLUEPRINT_LIMITS.MAX_MEDIA_BYTES, Math.max(0, params.sizeBytes || 0)),
    target: clampString(params.target, 80) || 'general',
    ownerUid: user.uid,
  };

  try {
    await setDoc(doc(db, 'media_assets', mediaId), {
      ...assetPayload,
      createdAt: serverTimestamp(),
    });
    return assetPayload;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `media_assets/${mediaId}`);
  }
}

export async function recordExternalMediaAssetInFirestore(
  params: {
    name: string;
    kind: 'image' | 'video';
    url: string;
    target: string;
    mimeType?: string;
    sizeBytes?: number;
  },
  user: User
): Promise<FirebaseMediaAsset> {
  const mediaId = `url_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const assetPayload: FirebaseMediaAsset = {
    id: mediaId,
    name: clampString(params.name, BLUEPRINT_LIMITS.MAX_MEDIA_NAME_LENGTH) || mediaId,
    kind: params.kind,
    url: clampString(params.url, BLUEPRINT_LIMITS.MAX_URL_LENGTH),
    storagePath: `external/${mediaId}`,
    mimeType: clampString(
      params.mimeType || (params.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
      100
    ),
    sizeBytes: Math.max(0, params.sizeBytes ?? 0),
    target: clampString(params.target, 80) || 'general',
    ownerUid: user.uid,
  };

  try {
    await setDoc(doc(db, 'media_assets', mediaId), {
      ...assetPayload,
      createdAt: serverTimestamp(),
    });
    return assetPayload;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `media_assets/${mediaId}`);
  }
}

export async function deleteMediaAssetFromFirebase(
  asset: FirebaseMediaAsset,
  driveAccessToken?: string | null
): Promise<void> {
  if (asset.storagePath?.startsWith('gdrive:')) {
    const fileId = asset.storagePath.slice('gdrive:'.length);
    if (!driveAccessToken) {
      throw new Error('DRIVE_TOKEN_REQUIRED');
    }
    const { deleteFileFromGoogleDrive } = await import('./googleDriveMedia');
    await deleteFileFromGoogleDrive(fileId, driveAccessToken);
  }
  const path = `media_assets/${asset.id}`;
  try {
    await deleteDoc(doc(db, 'media_assets', asset.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// Analytics (/analytics_stats) & Subscribers (/subscribers) in Firestore
// ============================================================================

export type AnalyticsKind = 'page_view' | 'link_click' | 'social_click';

export interface FirestoreAnalyticsSummary {
  pageViews: number;
  linkClicks: Record<string, { clicks: number; lastClickedAt: string | null }>;
  socialClicks: Record<string, number>;
  hasAnyDocs: boolean;
}

function getFirestoreErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

async function incrementAnalyticsStatDoc(
  statId: string,
  kind: AnalyticsKind,
  targetId: string,
  lastClickedAt: string
): Promise<boolean> {
  const safeId = normalizeId(statId, 'stat');
  const safeTargetId = clampString(targetId, BLUEPRINT_LIMITS.MAX_ID_LENGTH);
  const safeLastClicked = clampString(lastClickedAt, 64);
  const docRef = doc(db, 'analytics_stats', safeId);

  try {
    await updateDoc(docRef, {
      count: increment(1),
      lastClickedAt: safeLastClicked,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (err) {
    const code = getFirestoreErrorCode(err);
    const msg = err instanceof Error ? err.message : String(err);
    if (
      code === 'not-found' ||
      msg.includes('No document to update') ||
      msg.includes('not-found')
    ) {
      try {
        await setDoc(docRef, {
          id: safeId,
          kind,
          targetId: safeTargetId,
          count: 1,
          lastClickedAt: safeLastClicked,
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

export async function trackPageViewInFirestore(): Promise<boolean> {
  return incrementAnalyticsStatDoc('page_views', 'page_view', '', '');
}

export async function trackLinkClickInFirestore(linkId: string): Promise<boolean> {
  const safeTarget = normalizeId(linkId, 'link');
  return incrementAnalyticsStatDoc(
    `link_${safeTarget}`.slice(0, BLUEPRINT_LIMITS.MAX_ID_LENGTH),
    'link_click',
    safeTarget,
    new Date().toISOString()
  );
}

export async function trackSocialClickInFirestore(socialId: string): Promise<boolean> {
  const safeTarget = normalizeId(socialId, 'soc');
  return incrementAnalyticsStatDoc(
    `social_${safeTarget}`.slice(0, BLUEPRINT_LIMITS.MAX_ID_LENGTH),
    'social_click',
    safeTarget,
    new Date().toISOString()
  );
}

async function computeSubscriberDocId(normalizedEmail: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(normalizedEmail);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
    return `sub_${hex}`;
  }
  // Fallback deterministic FNV-1a hex if Web Crypto is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < normalizedEmail.length; i++) {
    const ch = normalizedEmail.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x01000193) >>> 0;
  }
  return `sub_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export async function subscribeEmailInFirestore(
  rawEmail: string
): Promise<{ ok: boolean; alreadySubscribed?: boolean; unavailable?: boolean; error?: string }> {
  const normalized = rawEmail.trim().toLowerCase();
  if (
    !normalized ||
    normalized.length < 5 ||
    normalized.length > BLUEPRINT_LIMITS.MAX_EMAIL_LENGTH ||
    !BLUEPRINT_LIMITS.EMAIL_PATTERN.test(normalized)
  ) {
    return { ok: false, error: 'Alamat email tidak valid.' };
  }

  try {
    const subId = await computeSubscriberDocId(normalized);
    await setDoc(doc(db, 'subscribers', subId), {
      id: subId,
      email: normalized,
      createdAt: serverTimestamp(),
    });
    return { ok: true, alreadySubscribed: false };
  } catch (err) {
    const code = getFirestoreErrorCode(err);
    const msg = err instanceof Error ? err.message : String(err);
    // Because updates are denied on /subscribers, resubmitting an existing deterministic ID
    // returns permission-denied or already-exists without exposing PII reads.
    if (code === 'already-exists' || code === 'permission-denied') {
      return { ok: true, alreadySubscribed: true };
    }
    if (msg.includes('offline') || code === 'unavailable') {
      return { ok: false, unavailable: true };
    }
    return { ok: false, unavailable: true };
  }
}

export async function loadAnalyticsStatsFromFirestore(): Promise<FirestoreAnalyticsSummary> {
  const path = 'analytics_stats';
  try {
    const snap = await getDocs(query(collection(db, 'analytics_stats'), limit(200)));
    let pageViews = 0;
    const linkClicks: Record<string, { clicks: number; lastClickedAt: string | null }> = {};
    const socialClicks: Record<string, number> = {};

    for (const d of snap.docs) {
      const data = d.data() as {
        id?: string;
        kind?: AnalyticsKind;
        targetId?: string;
        count?: number;
        lastClickedAt?: string;
      };
      const count = typeof data.count === 'number' && data.count >= 0 ? Math.floor(data.count) : 0;
      if (data.kind === 'page_view' || d.id === 'page_views') {
        pageViews = count;
      } else if (data.kind === 'link_click' && data.targetId) {
        linkClicks[data.targetId] = {
          clicks: count,
          lastClickedAt: data.lastClickedAt ? data.lastClickedAt : null,
        };
      } else if (data.kind === 'social_click' && data.targetId) {
        socialClicks[data.targetId] = count;
      }
    }

    return { pageViews, linkClicks, socialClicks, hasAnyDocs: snap.size > 0 };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadSubscribersFromFirestore(): Promise<SubscriberItem[]> {
  const path = 'subscribers';
  try {
    const snap = await getDocs(query(collection(db, 'subscribers'), limit(500)));
    const items: SubscriberItem[] = snap.docs.map((d) => {
      const data = d.data() as {
        id?: string;
        email?: string;
        createdAt?: { toDate?: () => Date; seconds?: number } | string;
      };
      let createdAtIso = new Date(0).toISOString();
      if (typeof data.createdAt === 'string') {
        createdAtIso = data.createdAt;
      } else if (data.createdAt && typeof data.createdAt.toDate === 'function') {
        createdAtIso = data.createdAt.toDate().toISOString();
      } else if (data.createdAt && typeof data.createdAt.seconds === 'number') {
        createdAtIso = new Date(data.createdAt.seconds * 1000).toISOString();
      }
      return {
        id: data.id || d.id,
        email: data.email || '',
        createdAt: createdAtIso,
      };
    });
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function seedLegacyAnalyticsAndSubscribersToFirestore(legacy: {
  pageViews: number;
  links: HotelLinkItem[];
  socialLinks: SocialLogoItem[];
  subscribers: SubscriberItem[];
}): Promise<void> {
  const existing = await loadAnalyticsStatsFromFirestore();
  const tasks: Promise<unknown>[] = [];

  if (legacy.pageViews > existing.pageViews) {
    tasks.push(
      setDoc(doc(db, 'analytics_stats', 'page_views'), {
        id: 'page_views',
        kind: 'page_view',
        targetId: '',
        count: Math.floor(legacy.pageViews),
        lastClickedAt: '',
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const link of legacy.links) {
    const safeTarget = normalizeId(link.id, 'link');
    const current = existing.linkClicks[safeTarget]?.clicks ?? 0;
    if (link.clicks > current) {
      const statId = `link_${safeTarget}`.slice(0, BLUEPRINT_LIMITS.MAX_ID_LENGTH);
      tasks.push(
        setDoc(doc(db, 'analytics_stats', statId), {
          id: statId,
          kind: 'link_click',
          targetId: safeTarget,
          count: Math.floor(link.clicks),
          lastClickedAt: clampString(link.lastClickedAt || '', 64),
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  for (const item of legacy.socialLinks) {
    const safeTarget = normalizeId(item.id, 'soc');
    const current = existing.socialClicks[safeTarget] ?? 0;
    if (item.clicks > current) {
      const statId = `social_${safeTarget}`.slice(0, BLUEPRINT_LIMITS.MAX_ID_LENGTH);
      tasks.push(
        setDoc(doc(db, 'analytics_stats', statId), {
          id: statId,
          kind: 'social_click',
          targetId: safeTarget,
          count: Math.floor(item.clicks),
          lastClickedAt: '',
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  for (const sub of legacy.subscribers) {
    const normalized = (sub.email || '').trim().toLowerCase();
    if (BLUEPRINT_LIMITS.EMAIL_PATTERN.test(normalized)) {
      tasks.push(subscribeEmailInFirestore(normalized));
    }
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}

export async function resetAnalyticsInFirestore(): Promise<void> {
  const path = 'analytics_stats';
  try {
    const snap = await getDocs(query(collection(db, 'analytics_stats'), limit(200)));
    await Promise.all(
      snap.docs.map((d) =>
        updateDoc(d.ref, {
          count: 0,
          lastClickedAt: '',
          updatedAt: serverTimestamp(),
        })
      )
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
