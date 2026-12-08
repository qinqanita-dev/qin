import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface HotelProfile {
  headerMode: 'text' | 'image';
  brandLogoUrl: string;
  brandPrimary: string;
  brandSecondary: string;
  subtitle: string;
  tagline: string;
  avatarUrl: string;
  hotelAddress: string;
  hotelPhone: string;
  hotelEmail: string;
}

export interface BackgroundSettings {
  mode: 'image' | 'video';
  imageUrl: string;
  videoUrl: string;
  blurAmount: number;
  overlayOpacity: number;
}

export interface LinkSection {
  id: string;
  title: string;
  order: number;
}

export interface LinkSubOption {
  id: string;
  title: string;
  url: string;
}

export interface HotelLinkItem {
  id: string;
  sectionId: string;
  title: string;
  url: string;
  thumbnailUrl: string;
  description: string;
  subLinks?: LinkSubOption[];
  active: boolean;
  clicks: number;
  lastClickedAt: string | null;
  order: number;
}

export type SocialPresetIcon =
  | 'whatsapp'
  | 'tiktok'
  | 'facebook'
  | 'instagram'
  | 'email'
  | 'website'
  | 'phone'
  | 'custom';

export interface SocialLogoItem {
  id: string;
  label: string;
  url: string;
  iconUrl: string;
  presetIcon: SocialPresetIcon;
  active: boolean;
  clicks: number;
  order: number;
}

export interface SubscriberItem {
  id: string;
  email: string;
  createdAt: string;
}

export interface StoreData {
  profile: HotelProfile;
  background: BackgroundSettings;
  sections: LinkSection[];
  links: HotelLinkItem[];
  socialLinks: SocialLogoItem[];
  pageViews: number;
  subscribers: SubscriberItem[];
  adminPasscodeHash: string;
  overriddenEnvDigest: string | null;
}

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const DRIVE_CACHE_DIR = path.resolve(DATA_DIR, 'drive-cache');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

export const SAVED_SNAPSHOT_DIR = path.resolve(process.cwd(), 'server', 'saved-uploads');
export const SAVED_DRIVE_CACHE_DIR = path.resolve(process.cwd(), 'server', 'saved-drive-cache');
const SAVED_DEFAULTS_PATH = path.resolve(process.cwd(), 'server', 'saved-defaults.json');

interface SavedDefaultsSnapshot {
  profile: HotelProfile;
  background: BackgroundSettings;
  sections: LinkSection[];
  links: HotelLinkItem[];
  socialLinks: SocialLogoItem[];
}

// Salted scrypt hash for initial passcode configured on setup
const INITIAL_PASSCODE_HASH =
  '10164760f27a879b96d45abddd888b34:47d9fbcb750c3052726bed311a7559599ac3130481352c019f8b36cc467576bbd7d3a9e1f16e28ed9ab128a3e387bddb12962937493bc31347cac0b56773d1bf';

function createDefaultStore(): StoreData {
  return {
    profile: {
      headerMode: 'image',
      brandLogoUrl: '/api/media/drive/157M6K2cqluRxewTiG3SrF3OX8XxHR7d5',
      brandPrimary: 'Qin Hotel',
      brandSecondary: 'Banjarbaru',
      subtitle: '',
      tagline: 'Affordable Comfort with Islamic Harmony',
      avatarUrl: '/api/media/drive/1IOX2g2iFmHi7Hk_v_HXlkXgEwA266yX1',
      hotelAddress: 'Jl. A. Yani KM 36,8 (Q Mall), Banjarbaru.',
      hotelPhone: '+628115736405',
      hotelEmail: 'info.banjarbaru@qinhotels.com',
    },
    background: {
      mode: 'video',
      imageUrl: '/uploads/media-img-03675de2-dd03-4ba5-a4a2-b98644d27fe4.webp',
      videoUrl: '/api/media/drive/1ziHTysdo9SEeepZItKAcw3mYztgc-A7Z',
      blurAmount: 6,
      overlayOpacity: 38,
    },
    sections: [
      { id: 'sec-about', title: 'About Us', order: 0 },
      { id: 'sec-promo', title: 'Hotel Promo', order: 1 },
      { id: 'sec-gallery', title: 'Galeri', order: 2 },
      { id: 'sec-contact', title: 'Keep in Touch', order: 3 },
    ],
    links: [
      {
        id: 'link-company-profile',
        sectionId: 'sec-about',
        title: 'Company Profile',
        url: 'https://qininfo.com/flipbook/hotel-profile-qin-hotel-syariah-banjarbaru/',
        thumbnailUrl: '',
        description: '',
        subLinks: [],
        active: true,
        clicks: 0,
        lastClickedAt: null,
        order: 0,
      },
      {
        id: 'link-wedding-package',
        sectionId: 'sec-promo',
        title: 'Wedding Package',
        url: '#wedding-package',
        thumbnailUrl: '',
        description: 'Pilih paket pernikahan yang sesuai dengan kebutuhan Anda:',
        subLinks: [
          {
            id: 'sub-wedding-all-in',
            title: 'Wedding Package "ALL IN"',
            url: 'https://qininfo.com/8845-2/',
          },
          {
            id: 'sub-wedding-standard',
            title: 'Wedding Package "Standard"',
            url: 'https://qininfo.com/wedding-package/',
          },
        ],
        active: true,
        clicks: 0,
        lastClickedAt: null,
        order: 0,
      },
      {
        id: 'link-room',
        sectionId: 'sec-gallery',
        title: 'Room',
        url: 'https://qininfo.com/qin-room-view/',
        thumbnailUrl: '',
        description: '',
        subLinks: [],
        active: true,
        clicks: 0,
        lastClickedAt: null,
        order: 0,
      },
      {
        id: 'link-contact-whatsapp',
        sectionId: 'sec-contact',
        title: 'Contact Us Via WhatsApp',
        url: 'https://bit.ly/ReservasiSosmedQinHotel',
        thumbnailUrl: '',
        description: '',
        subLinks: [],
        active: true,
        clicks: 0,
        lastClickedAt: null,
        order: 0,
      },
      {
        id: 'link-mx5srld1',
        sectionId: 'sec-uncategorized',
        title: 'Book Now!',
        url: 'https://grandqin.pesan.io/hotels/rooms/search-rooms?cityId=5cec5c5e078b9b001714edfa&checkin=2026-12-07&checkout=2026-12-08',
        thumbnailUrl: '',
        description: '',
        subLinks: [],
        active: true,
        clicks: 0,
        lastClickedAt: null,
        order: 0,
      },
      {
        id: 'link-birthday-package',
        sectionId: 'sec-promo',
        title: 'Birthday Package',
        url: 'https://qininfo.com/10093-2/',
        thumbnailUrl: '',
        description: '',
        subLinks: [],
        active: true,
        clicks: 0,
        lastClickedAt: null,
        order: 1,
      },
      {
        id: 'link-make-your-moment',
        sectionId: 'sec-promo',
        title: 'Make Your Moment',
        url: 'https://qininfo.com/make-your-moment/',
        thumbnailUrl: '',
        description: '',
        subLinks: [],
        active: true,
        clicks: 0,
        lastClickedAt: null,
        order: 2,
      },
    ],
    socialLinks: [
      {
        id: 'soc-whatsapp',
        label: 'WhatsApp',
        url: 'https://wa.me/628115736405?text=Assalamualaikum%20admin%2C%20saya%20dari%20sosmed%20Instagram%20%2F%20Tiktok%20Qin%20Hotel%20Banjarbaru%2C%20mau%20pesan%20kamar%2C%20apakah%20ada%20promo%3F',
        iconUrl: '',
        presetIcon: 'whatsapp',
        active: true,
        clicks: 0,
        order: 0,
      },
      {
        id: 'soc-website',
        label: 'Website Resmi',
        url: 'https://qinhotels.com',
        iconUrl: '',
        presetIcon: 'website',
        active: true,
        clicks: 0,
        order: 1,
      },
      {
        id: 'soc-tiktok',
        label: 'TikTok',
        url: 'https://www.tiktok.com/@qinhotelbanjarbaru',
        iconUrl: '',
        presetIcon: 'tiktok',
        active: true,
        clicks: 0,
        order: 2,
      },
      {
        id: 'soc-facebook',
        label: 'Facebook',
        url: 'https://www.facebook.com/profile.php?id=61576891210901',
        iconUrl: '',
        presetIcon: 'facebook',
        active: true,
        clicks: 0,
        order: 3,
      },
      {
        id: 'soc-instagram',
        label: 'Instagram',
        url: 'https://www.instagram.com/qinhotelbanjarbaru/',
        iconUrl: '',
        presetIcon: 'instagram',
        active: true,
        clicks: 0,
        order: 4,
      },
    ],
    pageViews: 0,
    subscribers: [],
    adminPasscodeHash: INITIAL_PASSCODE_HASH,
    overriddenEnvDigest: null,
  };
}

function extractUploadFilename(url: string): string | null {
  if (!url || !url.startsWith('/uploads/')) return null;
  const rawPart = url.slice('/uploads/'.length).split(/[?#]/)[0] || '';
  const base = path.basename(rawPart);
  if (!base || base !== rawPart || base === '.' || base === '..') {
    return null;
  }
  return base;
}

function extractDriveFileId(url: string): string | null {
  const prefix = '/api/media/drive/';
  if (!url || !url.startsWith(prefix)) return null;
  const rawId = url.slice(prefix.length).split(/[?#]/)[0] || '';
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(rawId)) {
    return null;
  }
  return rawId;
}

function collectReferencedMediaUrls(data: SavedDefaultsSnapshot): string[] {
  return [
    data.profile.avatarUrl,
    data.profile.brandLogoUrl,
    data.background.imageUrl,
    data.background.videoUrl,
    ...data.links.map((l) => l.thumbnailUrl),
    ...data.socialLinks.map((s) => s.iconUrl),
  ];
}

function collectReferencedUploadFilenames(data: SavedDefaultsSnapshot): Set<string> {
  const files = new Set<string>();
  for (const candidate of collectReferencedMediaUrls(data)) {
    const name = extractUploadFilename(candidate);
    if (name) {
      files.add(name);
    }
  }
  return files;
}

export function collectReferencedDriveIds(data: SavedDefaultsSnapshot): string[] {
  const ids = new Set<string>();
  for (const candidate of collectReferencedMediaUrls(data)) {
    const driveId = extractDriveFileId(candidate);
    if (driveId) {
      ids.add(driveId);
    }
  }
  return Array.from(ids);
}

function collectReferencedDriveFilenames(data: SavedDefaultsSnapshot): Set<string> {
  const files = new Set<string>();
  for (const driveId of collectReferencedDriveIds(data)) {
    files.add(driveId);
    files.add(`${driveId}.json`);
  }
  return files;
}

function restoreDirectorySnapshot(snapshotDir: string, targetDir: string): void {
  if (!fs.existsSync(snapshotDir)) return;
  try {
    const entries = fs.readdirSync(snapshotDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const safeName = path.basename(entry.name);
      if (!safeName || safeName !== entry.name) continue;
      const srcPath = path.resolve(snapshotDir, safeName);
      const destPath = path.resolve(targetDir, safeName);
      if (
        !srcPath.startsWith(snapshotDir + path.sep) ||
        !destPath.startsWith(targetDir + path.sep)
      ) {
        continue;
      }
      if (!fs.existsSync(destPath)) {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  } catch {
    // Non-fatal if snapshot directory cannot be read
  }
}

export function restoreSavedUploads(): void {
  ensureDataDirs();
  restoreDirectorySnapshot(SAVED_SNAPSHOT_DIR, UPLOADS_DIR);
  restoreDirectorySnapshot(SAVED_DRIVE_CACHE_DIR, DRIVE_CACHE_DIR);
}

function syncDirectorySnapshot(
  sourceDir: string,
  snapshotDir: string,
  referencedFilenames: Set<string>
): void {
  fs.mkdirSync(snapshotDir, { recursive: true });
  for (const filename of referencedFilenames) {
    const srcPath = path.resolve(sourceDir, filename);
    const destPath = path.resolve(snapshotDir, filename);
    if (
      !srcPath.startsWith(sourceDir + path.sep) ||
      !destPath.startsWith(snapshotDir + path.sep)
    ) {
      continue;
    }
    if (fs.existsSync(srcPath) && !fs.existsSync(destPath)) {
      const tmpFile = `${destPath}.tmp`;
      fs.copyFileSync(srcPath, tmpFile);
      fs.renameSync(tmpFile, destPath);
    } else if (!fs.existsSync(srcPath) && fs.existsSync(destPath)) {
      const tmpFile = `${srcPath}.tmp`;
      fs.copyFileSync(destPath, tmpFile);
      fs.renameSync(tmpFile, srcPath);
    }
  }

  const existingSnapshotFiles = fs.readdirSync(snapshotDir, {
    withFileTypes: true,
  });
  for (const entry of existingSnapshotFiles) {
    if (!entry.isFile()) continue;
    if (!referencedFilenames.has(entry.name)) {
      const stalePath = path.resolve(snapshotDir, entry.name);
      if (stalePath.startsWith(snapshotDir + path.sep)) {
        fs.unlink(stalePath, () => {});
      }
    }
  }
}

export function syncSavedSnapshot(data: StoreData): void {
  try {
    // Only persist public, non-sensitive display configuration (no hashes, emails, or counters)
    const snapshot: SavedDefaultsSnapshot = {
      profile: { ...data.profile },
      background: { ...data.background },
      sections: data.sections.map((s) => ({ ...s })),
      links: data.links.map((l) => ({
        ...l,
        clicks: 0,
        lastClickedAt: null,
      })),
      socialLinks: data.socialLinks.map((s) => ({
        ...s,
        clicks: 0,
      })),
    };

    const tmpDefaults = `${SAVED_DEFAULTS_PATH}.tmp`;
    fs.writeFileSync(tmpDefaults, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpDefaults, SAVED_DEFAULTS_PATH);

    syncDirectorySnapshot(
      UPLOADS_DIR,
      SAVED_SNAPSHOT_DIR,
      collectReferencedUploadFilenames(snapshot)
    );
    syncDirectorySnapshot(
      DRIVE_CACHE_DIR,
      SAVED_DRIVE_CACHE_DIR,
      collectReferencedDriveFilenames(snapshot)
    );
  } catch {
    // Avoid failing primary request if snapshot sync hits a transient FS error
  }
}

function createInitialStoreFromSavedDefaults(): StoreData {
  const base = createDefaultStore();
  restoreSavedUploads();
  if (!fs.existsSync(SAVED_DEFAULTS_PATH)) {
    return base;
  }
  try {
    const raw = fs.readFileSync(SAVED_DEFAULTS_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<SavedDefaultsSnapshot>;
    return {
      ...base,
      profile: { ...base.profile, ...(parsed.profile ?? {}) },
      background: { ...base.background, ...(parsed.background ?? {}) },
      sections: Array.isArray(parsed.sections) ? parsed.sections : base.sections,
      links: Array.isArray(parsed.links)
        ? parsed.links.map((l) => ({ ...l, clicks: 0, lastClickedAt: null }))
        : base.links,
      socialLinks: Array.isArray(parsed.socialLinks)
        ? parsed.socialLinks.map((s) => ({ ...s, clicks: 0 }))
        : base.socialLinks,
    };
  } catch {
    return base;
  }
}

export function ensureDataDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(DRIVE_CACHE_DIR, { recursive: true });
}

export function loadStore(): StoreData {
  ensureDataDirs();
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStoreFromSavedDefaults();
    saveStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const defaults = createDefaultStore();
    return {
      profile: { ...defaults.profile, ...(parsed.profile ?? {}) },
      background: { ...defaults.background, ...(parsed.background ?? {}) },
      sections: Array.isArray(parsed.sections) ? parsed.sections : defaults.sections,
      links: Array.isArray(parsed.links) ? parsed.links : defaults.links,
      socialLinks: Array.isArray(parsed.socialLinks)
        ? parsed.socialLinks
        : defaults.socialLinks,
      pageViews: typeof parsed.pageViews === 'number' ? parsed.pageViews : 0,
      subscribers: Array.isArray(parsed.subscribers) ? parsed.subscribers : [],
      adminPasscodeHash:
        typeof parsed.adminPasscodeHash === 'string' && parsed.adminPasscodeHash.includes(':')
          ? parsed.adminPasscodeHash
          : defaults.adminPasscodeHash,
      overriddenEnvDigest:
        typeof parsed.overriddenEnvDigest === 'string' && parsed.overriddenEnvDigest.length > 0
          ? parsed.overriddenEnvDigest
          : null,
    };
  } catch {
    const fallback = createInitialStoreFromSavedDefaults();
    saveStore(fallback);
    return fallback;
  }
}

export function saveStore(data: StoreData): void {
  ensureDataDirs();
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function hashEnvMarker(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function isUsingDefaultPasscodeHash(storedHash: string): boolean {
  return storedHash === INITIAL_PASSCODE_HASH;
}

export function verifyPasscode(
  candidate: string,
  storedHash: string,
  overriddenEnvDigest?: string | null
): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass && overriddenEnvDigest !== hashEnvMarker(envPass)) {
    const candidateBuf = Buffer.from(candidate, 'utf8');
    const envBuf = Buffer.from(envPass, 'utf8');
    if (candidateBuf.length !== envBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(candidateBuf, envBuf);
  }

  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const derived = crypto.scryptSync(candidate, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function sanitizeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '#';
  if (trimmed.startsWith('#')) return trimmed;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
      return trimmed;
    }
  } catch {
    // Allow bare domain strings by prepending https://
    if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(trimmed)) {
      return `https://${trimmed}`;
    }
  }
  return '#';
}
