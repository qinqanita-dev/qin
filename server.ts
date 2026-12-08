import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import {
  DRIVE_CACHE_DIR,
  SAVED_DRIVE_CACHE_DIR,
  SAVED_SNAPSHOT_DIR,
  UPLOADS_DIR,
  collectReferencedDriveIds,
  ensureDataDirs,
  hashEnvMarker,
  hashPasscode,
  isUsingDefaultPasscodeHash,
  loadStore,
  restoreSavedUploads,
  sanitizeUrl,
  saveStore,
  syncSavedSnapshot,
  verifyPasscode,
  type BackgroundSettings,
  type HotelLinkItem,
  type HotelProfile,
  type LinkSection,
  type SocialLogoItem,
  type SocialPresetIcon,
} from './server/store.ts';

dotenv.config();
ensureDataDirs();
restoreSavedUploads();
syncSavedSnapshot(loadStore());

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const CONFIGURED_SESSION_SECRET = process.env.SESSION_SECRET?.trim() || '';
const SESSION_SECRET =
  CONFIGURED_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

if (!CONFIGURED_SESSION_SECRET) {
  console.warn(
    '[security] SESSION_SECRET belum diatur di environment. Sesi admin akan menggunakan kunci acak sementara di memori dan berakhir saat server restart.'
  );
}
if (!process.env.ADMIN_PASSCODE?.trim()) {
  console.warn(
    IS_PRODUCTION
      ? '[security] ADMIN_PASSCODE wajib diatur di panel Secrets untuk login admin pada mode produksi.'
      : '[security] ADMIN_PASSCODE belum diatur di panel Secrets (masih menggunakan mode pratinjau lokal).'
  );
}

app.use(express.json({ limit: '2mb' }));

// Signed Bearer token helpers (HMAC-SHA256)
function createSessionToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'admin',
      exp: Date.now() + 1000 * 60 * 60 * 12, // 12 hours
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const decoded = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as { exp?: number; role?: string };
    return (
      decoded.role === 'admin' &&
      typeof decoded.exp === 'number' &&
      decoded.exp > Date.now()
    );
  } catch {
    return false;
  }
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const token = auth.slice('Bearer '.length).trim();
  if (!verifySessionToken(token)) {
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }
  next();
}

// Safe file serving for uploaded media with path confinement and 4MB video range streaming
const VIDEO_CONTENT_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

function pipeDiskFileStream(
  res: Response,
  resolved: string,
  options?: { start: number; end: number }
): void {
  const stream = options
    ? fs.createReadStream(resolved, options)
    : fs.createReadStream(resolved);

  const cleanup = () => {
    if (!stream.destroyed) {
      stream.destroy();
    }
  };

  res.on('close', cleanup);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Gagal membaca file media.' });
      return;
    }
    if (!res.writableEnded) {
      res.end();
    }
  });
  stream.pipe(res);
}

app.get('/uploads/:filename', (req, res) => {
  const filename = path.basename(req.params.filename || '');
  if (!filename || filename !== req.params.filename) {
    res.status(400).json({ error: 'Invalid filename' });
    return;
  }
  const primaryResolved = path.resolve(UPLOADS_DIR, filename);
  if (!primaryResolved.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  let resolved = primaryResolved;
  if (!fs.existsSync(resolved)) {
    const snapshotResolved = path.resolve(SAVED_SNAPSHOT_DIR, filename);
    if (
      snapshotResolved.startsWith(SAVED_SNAPSHOT_DIR + path.sep) &&
      fs.existsSync(snapshotResolved)
    ) {
      resolved = snapshotResolved;
    } else {
      res.status(404).json({ error: 'File not found' });
      return;
    }
  }

  const ext = path.extname(filename).toLowerCase();
  const videoContentType = VIDEO_CONTENT_TYPES[ext];

  if (videoContentType) {
    const stat = fs.statSync(resolved);
    const fileSize = stat.size;
    const range = req.headers.range;
    const maxChunk = 4 * 1024 * 1024; // 4 MB per 206 response

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', videoContentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');

    if (range && range.startsWith('bytes=')) {
      const parts = range.replace('bytes=', '').split('-');
      const start = Math.max(0, Number.parseInt(parts[0] || '0', 10) || 0);
      const requestedEnd = parts[1] ? Number.parseInt(parts[1], 10) : start + maxChunk - 1;
      const end = Math.min(
        Number.isNaN(requestedEnd) ? start + maxChunk - 1 : requestedEnd,
        start + maxChunk - 1,
        fileSize - 1
      );

      if (start >= fileSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }

      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(end - start + 1));
      res.status(206);
      pipeDiskFileStream(res, resolved, { start, end });
      return;
    }

    if (fileSize > maxChunk) {
      const end = maxChunk - 1;
      res.setHeader('Content-Range', `bytes 0-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(end + 1));
      res.status(206);
      pipeDiskFileStream(res, resolved, { start: 0, end });
      return;
    }
  }

  res.sendFile(resolved, (err) => {
    if (err && !res.headersSent) {
      res.status(404).json({ error: 'File not found' });
    }
  });
});

// Range-capable Google Drive public media streaming & disk cache (/api/media/drive/:fileId)
const DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{10,120}$/;
const MAX_DRIVE_CACHE_BYTES = 100 * 1024 * 1024;
const driveDownloadInFlight = new Map<
  string,
  Promise<{ cachePath: string; contentType: string }>
>();

function streamDiskMediaWithRange(
  req: Request,
  res: Response,
  resolved: string,
  contentType: string
): void {
  if (res.headersSent) return;

  const isVideo = contentType.startsWith('video/');
  const stat = fs.statSync(resolved);
  const fileSize = stat.size;
  const range = req.headers.range;
  const maxChunk = 4 * 1024 * 1024;

  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'public, max-age=86400');

  if (isVideo || (range && range.startsWith('bytes='))) {
    res.setHeader('Accept-Ranges', 'bytes');

    if (range && range.startsWith('bytes=')) {
      const parts = range.replace('bytes=', '').split('-');
      const start = Math.max(0, Number.parseInt(parts[0] || '0', 10) || 0);
      const requestedEnd = parts[1]
        ? Number.parseInt(parts[1], 10)
        : start + maxChunk - 1;
      const end = Math.min(
        Number.isNaN(requestedEnd) ? start + maxChunk - 1 : requestedEnd,
        start + maxChunk - 1,
        fileSize - 1
      );

      if (start >= fileSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }

      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(end - start + 1));
      res.status(206);
      pipeDiskFileStream(res, resolved, { start, end });
      return;
    }

    if (isVideo && fileSize > maxChunk) {
      const end = maxChunk - 1;
      res.setHeader('Content-Range', `bytes 0-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(end + 1));
      res.status(206);
      pipeDiskFileStream(res, resolved, { start: 0, end });
      return;
    }
  }

  res.setHeader('Content-Length', String(fileSize));
  pipeDiskFileStream(res, resolved);
}

async function fetchDriveUpstream(
  fileId: string,
  rangeHeader?: string
): Promise<globalThis.Response> {
  const candidates = [
    `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
    `https://drive.google.com/uc?export=download&confirm=t&id=${encodeURIComponent(fileId)}`,
  ];

  const headers: Record<string, string> = {
    'User-Agent': 'QinHotelMediaProxy/1.0',
  };
  if (rangeHeader) {
    headers.Range = rangeHeader;
  }

  let lastStatus = 502;
  for (const url of candidates) {
    const upstream = await fetch(url, {
      method: 'GET',
      headers,
      redirect: 'follow',
    });
    lastStatus = upstream.status;
    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    if ((upstream.ok || upstream.status === 206) && !contentType.includes('text/html')) {
      return upstream;
    }
    try {
      await upstream.body?.cancel();
    } catch {
      // ignore body cancel error
    }
  }
  throw new Error(`Media Google Drive tidak tersedia (HTTP ${lastStatus}).`);
}

function getCachedDriveMedia(
  fileId: string
): { cachePath: string; contentType: string } | null {
  for (const baseDir of [DRIVE_CACHE_DIR, SAVED_DRIVE_CACHE_DIR]) {
    const cachePath = path.resolve(baseDir, fileId);
    const metaPath = path.resolve(baseDir, `${fileId}.json`);
    if (
      !cachePath.startsWith(baseDir + path.sep) ||
      !metaPath.startsWith(baseDir + path.sep)
    ) {
      continue;
    }
    if (!fs.existsSync(cachePath) || !fs.existsSync(metaPath)) {
      continue;
    }
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as {
        contentType?: string;
      };
      return {
        cachePath,
        contentType: meta.contentType || 'application/octet-stream',
      };
    } catch {
      continue;
    }
  }
  return null;
}

async function ensureDriveFileCached(
  fileId: string
): Promise<{ cachePath: string; contentType: string }> {
  const existing = getCachedDriveMedia(fileId);
  if (existing) return existing;

  const active = driveDownloadInFlight.get(fileId);
  if (active) return active;

  const task = (async () => {
    ensureDataDirs();
    const cachePath = path.resolve(DRIVE_CACHE_DIR, fileId);
    const metaPath = path.resolve(DRIVE_CACHE_DIR, `${fileId}.json`);
    const tmpPath = `${cachePath}.${crypto.randomUUID()}.tmp`;
    if (
      !cachePath.startsWith(DRIVE_CACHE_DIR + path.sep) ||
      !metaPath.startsWith(DRIVE_CACHE_DIR + path.sep)
    ) {
      throw new Error('Invalid Drive cache path.');
    }

    const upstream = await fetchDriveUpstream(fileId);
    if (!upstream.body) {
      throw new Error('Empty body from Google Drive.');
    }

    const rawType = upstream.headers.get('content-type') || 'application/octet-stream';
    const contentType = rawType.split(';')[0]?.trim() || 'application/octet-stream';
    const lenHeader = Number(upstream.headers.get('content-length') || '0');
    if (lenHeader > MAX_DRIVE_CACHE_BYTES) {
      await upstream.body.cancel();
      throw new Error('Ukuran media melebihi batas 100 MB.');
    }

    try {
      const nodeReadable = Readable.fromWeb(
        upstream.body as unknown as import('node:stream/web').ReadableStream
      );
      await pipeline(nodeReadable, fs.createWriteStream(tmpPath));
      fs.writeFileSync(metaPath, JSON.stringify({ contentType }), 'utf8');
      fs.renameSync(tmpPath, cachePath);
      syncSavedSnapshot(loadStore());
      return { cachePath, contentType };
    } catch (err) {
      fs.unlink(tmpPath, () => {});
      throw err;
    }
  })().finally(() => {
    driveDownloadInFlight.delete(fileId);
  });

  driveDownloadInFlight.set(fileId, task);
  return task;
}

app.get('/api/media/drive/:fileId', async (req, res) => {
  const fileId = String(req.params.fileId || '');
  if (!DRIVE_ID_REGEX.test(fileId)) {
    res.status(400).json({ error: 'ID file Google Drive tidak valid.' });
    return;
  }

  const cached = getCachedDriveMedia(fileId);
  if (cached) {
    streamDiskMediaWithRange(req, res, cached.cachePath, cached.contentType);
    return;
  }

  const rangeHeader =
    typeof req.headers.range === 'string' && req.headers.range.startsWith('bytes=')
      ? req.headers.range
      : undefined;

  if (rangeHeader) {
    try {
      const upstream = await fetchDriveUpstream(fileId, rangeHeader);
      if (res.headersSent || res.writableEnded) {
        await upstream.body?.cancel().catch(() => {});
        return;
      }
      const rawType = upstream.headers.get('content-type') || 'video/mp4';
      const contentType = rawType.split(';')[0]?.trim() || 'video/mp4';

      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=86400');

      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      res.status(upstream.status === 206 ? 206 : 200);

      // Warm local disk cache in the background for fast looping & subsequent seeks
      void ensureDriveFileCached(fileId).catch(() => {});

      if (upstream.body) {
        const nodeReadable = Readable.fromWeb(
          upstream.body as unknown as import('node:stream/web').ReadableStream
        );
        await pipeline(nodeReadable, res);
      } else {
        res.end();
      }
      return;
    } catch {
      if (res.headersSent || res.writableEnded) {
        if (!res.writableEnded) {
          res.end();
        }
        return;
      }
      // Fall through to full cache download attempt only if headers were not sent yet
    }
  }

  try {
    const file = await ensureDriveFileCached(fileId);
    if (res.headersSent || res.writableEnded) return;
    streamDiskMediaWithRange(req, res, file.cachePath, file.contentType);
  } catch (err) {
    if (res.headersSent) {
      if (!res.writableEnded) {
        res.end();
      }
      return;
    }
    const msg = err instanceof Error ? err.message : 'Gagal memuat media dari Google Drive.';
    res.status(404).json({ error: msg });
  }
});

app.delete('/api/admin/drive-cache/:fileId', requireAdmin, (req, res) => {
  const fileId = String(req.params.fileId || '');
  if (!DRIVE_ID_REGEX.test(fileId)) {
    res.status(400).json({ error: 'ID file Google Drive tidak valid.' });
    return;
  }
  const cachePath = path.resolve(DRIVE_CACHE_DIR, fileId);
  const metaPath = path.resolve(DRIVE_CACHE_DIR, `${fileId}.json`);
  if (cachePath.startsWith(DRIVE_CACHE_DIR + path.sep) && fs.existsSync(cachePath)) {
    fs.unlink(cachePath, () => {});
  }
  if (metaPath.startsWith(DRIVE_CACHE_DIR + path.sep) && fs.existsSync(metaPath)) {
    fs.unlink(metaPath, () => {});
  }
  res.json({ ok: true });
});

// Multer setup for Video uploads (MP4, WebM, MOV, M4V)
const VIDEO_MIME_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/x-m4v': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

const ALLOWED_VIDEO_EXT: Record<string, string> = {
  '.mp4': '.mp4',
  '.m4v': '.mp4',
  '.webm': '.webm',
  '.mov': '.mov',
};

function resolveVideoExt(mimetype: string, originalName: string): string | null {
  if (VIDEO_MIME_EXT[mimetype]) return VIDEO_MIME_EXT[mimetype];
  const ext = path.extname(originalName || '').toLowerCase();
  return ALLOWED_VIDEO_EXT[ext] ?? null;
}

const IMAGE_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/pjpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

const ALLOWED_IMAGE_EXT: Record<string, string> = {
  '.jpg': '.jpg',
  '.jpeg': '.jpg',
  '.png': '.png',
  '.webp': '.webp',
  '.gif': '.gif',
  '.avif': '.avif',
};

function resolveImageExt(mimetype: string, originalName: string): string | null {
  const normalizedMime = (mimetype || '').toLowerCase();
  if (IMAGE_MIME_EXT[normalizedMime]) return IMAGE_MIME_EXT[normalizedMime];
  const ext = path.extname(originalName || '').toLowerCase();
  return ALLOWED_IMAGE_EXT[ext] ?? null;
}

const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDataDirs();
      cb(null, UPLOADS_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = resolveVideoExt(file.mimetype, file.originalname) || '.mp4';
      cb(null, `bg-video-${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 80 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (resolveVideoExt(file.mimetype, file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('Format video harus MP4, WebM, atau MOV.'));
    }
  },
});

const imageUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDataDirs();
      cb(null, UPLOADS_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = resolveImageExt(file.mimetype, file.originalname) || '.jpg';
      cb(null, `media-img-${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (resolveImageExt(file.mimetype, file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('Format gambar harus JPG, PNG, WebP, GIF, atau AVIF.'));
    }
  },
});

// Public API Routes
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/public', (_req, res) => {
  const store = loadStore();
  const sections = [...store.sections].sort((a, b) => a.order - b.order);
  const links = [...store.links]
    .filter((l) => l.active)
    .sort((a, b) => a.order - b.order);
  const socialLinks = [...store.socialLinks]
    .filter((s) => s.active)
    .sort((a, b) => a.order - b.order);
  res.json({
    profile: store.profile,
    background: store.background,
    sections,
    links,
    socialLinks,
  });
});

app.post('/api/analytics/view', (_req, res) => {
  const store = loadStore();
  store.pageViews += 1;
  saveStore(store);
  res.json({ pageViews: store.pageViews });
});

app.post('/api/links/:id/click', (req, res) => {
  const linkId = String(req.params.id || '');
  const store = loadStore();
  const target = store.links.find((l) => l.id === linkId);
  if (!target) {
    res.status(404).json({ error: 'Link not found' });
    return;
  }
  target.clicks += 1;
  target.lastClickedAt = new Date().toISOString();
  saveStore(store);
  res.json({ id: target.id, clicks: target.clicks });
});

app.post('/api/social/:id/click', (req, res) => {
  const socialId = String(req.params.id || '');
  const store = loadStore();
  const target = store.socialLinks.find((s) => s.id === socialId);
  if (!target) {
    res.status(404).json({ error: 'Social logo not found' });
    return;
  }
  target.clicks += 1;
  saveStore(store);
  res.json({ id: target.id, clicks: target.clicks });
});

app.post('/api/subscribe', (req, res) => {
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 160) {
    res.status(400).json({ error: 'Alamat email tidak valid.' });
    return;
  }
  const store = loadStore();
  const exists = store.subscribers.some((s) => s.email === rawEmail);
  if (!exists) {
    store.subscribers.unshift({
      id: crypto.randomUUID(),
      email: rawEmail,
      createdAt: new Date().toISOString(),
    });
    saveStore(store);
  }
  res.json({ ok: true, alreadySubscribed: exists });
});

// Admin Authentication & Protected Routes
app.post('/api/admin/login', (req, res) => {
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (!passcode) {
    res.status(400).json({ error: 'Masukkan passcode admin.' });
    return;
  }
  const store = loadStore();
  const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
  if (IS_PRODUCTION && !hasEnvPasscode && isUsingDefaultPasscodeHash(store.adminPasscodeHash)) {
    res.status(503).json({
      error:
        'Sandi admin produksi belum diatur. Tambahkan ADMIN_PASSCODE pada panel Secrets terlebih dahulu.',
    });
    return;
  }
  if (!verifyPasscode(passcode, store.adminPasscodeHash, store.overriddenEnvDigest)) {
    res.status(401).json({ error: 'Passcode salah.' });
    return;
  }
  const token = createSessionToken();
  res.json({ token });
});

app.get('/api/admin/state', requireAdmin, (_req, res) => {
  const store = loadStore();
  res.json({
    profile: store.profile,
    background: store.background,
    sections: [...store.sections].sort((a, b) => a.order - b.order),
    links: [...store.links].sort((a, b) => a.order - b.order),
    socialLinks: [...store.socialLinks].sort((a, b) => a.order - b.order),
    pageViews: store.pageViews,
    subscribers: store.subscribers,
  });
});

app.put('/api/admin/config', requireAdmin, (req, res) => {
  const store = loadStore();
  const body = req.body as {
    profile?: Partial<HotelProfile>;
    background?: Partial<BackgroundSettings>;
    sections?: LinkSection[];
    links?: HotelLinkItem[];
    socialLinks?: SocialLogoItem[];
  };

  if (body.profile) {
    const rawLogoUrl =
      typeof body.profile.brandLogoUrl === 'string'
        ? sanitizeUrl(body.profile.brandLogoUrl)
        : store.profile.brandLogoUrl;
    const cleanLogoUrl = rawLogoUrl === '#' ? '' : rawLogoUrl;
    const nextHeaderMode =
      body.profile.headerMode === 'image' && cleanLogoUrl
        ? 'image'
        : 'text';

    store.profile = {
      headerMode: nextHeaderMode,
      brandLogoUrl: cleanLogoUrl,
      brandPrimary: String(body.profile.brandPrimary ?? store.profile.brandPrimary).slice(0, 60),
      brandSecondary: String(body.profile.brandSecondary ?? store.profile.brandSecondary).slice(0, 60),
      subtitle: String(body.profile.subtitle ?? store.profile.subtitle).slice(0, 120),
      tagline: String(body.profile.tagline ?? store.profile.tagline).slice(0, 280),
      avatarUrl: sanitizeUrl(String(body.profile.avatarUrl ?? store.profile.avatarUrl)),
      hotelAddress: String(body.profile.hotelAddress ?? store.profile.hotelAddress).slice(0, 240),
      hotelPhone: String(body.profile.hotelPhone ?? store.profile.hotelPhone).slice(0, 60),
      hotelEmail: String(body.profile.hotelEmail ?? store.profile.hotelEmail).slice(0, 120),
    };
  }

  if (body.background) {
    const prevVideoUrl = store.background.videoUrl;
    const nextVideoUrl =
      typeof body.background.videoUrl === 'string'
        ? sanitizeUrl(body.background.videoUrl)
        : store.background.videoUrl;
    const nextMode =
      body.background.mode === 'video' && nextVideoUrl && nextVideoUrl !== '#'
        ? 'video'
        : 'image';

    // Remove superseded local video file if cleared or replaced
    if (
      prevVideoUrl &&
      prevVideoUrl.startsWith('/uploads/') &&
      prevVideoUrl !== nextVideoUrl
    ) {
      const oldName = path.basename(prevVideoUrl);
      const oldPath = path.resolve(UPLOADS_DIR, oldName);
      if (oldPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(oldPath)) {
        fs.unlink(oldPath, () => {});
      }
    }

    store.background = {
      mode: nextMode,
      imageUrl: sanitizeUrl(String(body.background.imageUrl ?? store.background.imageUrl)),
      videoUrl: nextVideoUrl === '#' ? '' : nextVideoUrl,
      blurAmount: Math.min(24, Math.max(0, Number(body.background.blurAmount ?? store.background.blurAmount) || 0)),
      overlayOpacity: Math.min(85, Math.max(10, Number(body.background.overlayOpacity ?? store.background.overlayOpacity) || 38)),
    };
  }

  if (Array.isArray(body.sections)) {
    const sortedSections = [...body.sections]
      .map((sec, idx) => ({ sec, origIdx: idx }))
      .sort((a, b) => {
        const orderA = typeof a.sec.order === 'number' ? a.sec.order : a.origIdx;
        const orderB = typeof b.sec.order === 'number' ? b.sec.order : b.origIdx;
        return orderA - orderB;
      });
    store.sections = sortedSections.map(({ sec }, idx) => ({
      id: String(sec.id || `sec-${crypto.randomUUID().slice(0, 8)}`),
      title: String(sec.title ?? '').trim().slice(0, 80),
      order: idx,
    }));
  }

  if (Array.isArray(body.links)) {
    const existingById = new Map(store.links.map((l) => [l.id, l]));
    store.links = body.links.map((link, idx) => {
      const existing = existingById.get(link.id);
      const rawThumb = typeof link.thumbnailUrl === 'string' ? sanitizeUrl(link.thumbnailUrl) : '';
      const cleanThumb = rawThumb === '#' ? '' : rawThumb;
      const subLinks = Array.isArray(link.subLinks)
        ? link.subLinks
            .filter((sub) => sub && typeof sub.title === 'string' && sub.title.trim())
            .map((sub) => ({
              id: String(sub.id || `sub-${crypto.randomUUID().slice(0, 8)}`),
              title: String(sub.title).trim().slice(0, 120),
              url: sanitizeUrl(String(sub.url || '#')),
            }))
        : [];
      return {
        id: String(link.id || `link-${crypto.randomUUID().slice(0, 8)}`),
        sectionId: String(link.sectionId || store.sections[0]?.id || 'sec-uncategorized'),
        title: String(link.title || 'Untitled Link').slice(0, 120),
        url: sanitizeUrl(String(link.url || '#')),
        thumbnailUrl: cleanThumb,
        description: String(link.description || '').slice(0, 400),
        subLinks,
        active: Boolean(link.active),
        // Preserve server-authoritative click analytics
        clicks: existing ? existing.clicks : 0,
        lastClickedAt: existing ? existing.lastClickedAt : null,
        order: typeof link.order === 'number' ? link.order : idx,
      };
    });
  }

  if (Array.isArray(body.socialLinks)) {
    const allowedPresets = new Set<SocialPresetIcon>([
      'whatsapp',
      'tiktok',
      'facebook',
      'instagram',
      'email',
      'website',
      'phone',
      'custom',
    ]);
    const existingSocialById = new Map(store.socialLinks.map((s) => [s.id, s]));
    store.socialLinks = body.socialLinks.map((item, idx) => {
      const existing = existingSocialById.get(item.id);
      const rawIconUrl =
        typeof item.iconUrl === 'string' ? sanitizeUrl(item.iconUrl) : '';
      const cleanIconUrl = rawIconUrl === '#' ? '' : rawIconUrl;
      const preset = allowedPresets.has(item.presetIcon)
        ? item.presetIcon
        : 'custom';
      return {
        id: String(item.id || `soc-${crypto.randomUUID().slice(0, 8)}`),
        label: String(item.label || 'Logo').slice(0, 60),
        url: sanitizeUrl(String(item.url || '#')),
        iconUrl: cleanIconUrl,
        presetIcon: cleanIconUrl ? 'custom' : preset,
        active: Boolean(item.active),
        clicks: existing ? existing.clicks : 0,
        order: typeof item.order === 'number' ? item.order : idx,
      };
    });
  }

  saveStore(store);
  syncSavedSnapshot(store);
  for (const fileId of collectReferencedDriveIds(store)) {
    if (!getCachedDriveMedia(fileId)) {
      void ensureDriveFileCached(fileId).catch(() => {});
    }
  }
  res.json({
    profile: store.profile,
    background: store.background,
    sections: [...store.sections].sort((a, b) => a.order - b.order),
    links: [...store.links].sort((a, b) => a.order - b.order),
    socialLinks: [...store.socialLinks].sort((a, b) => a.order - b.order),
    pageViews: store.pageViews,
    subscribers: store.subscribers,
  });
});

app.put('/api/admin/passcode', requireAdmin, (req, res) => {
  const currentPasscode =
    typeof req.body?.currentPasscode === 'string'
      ? req.body.currentPasscode.trim()
      : '';
  const newPasscode =
    typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';

  if (!currentPasscode) {
    res.status(400).json({ error: 'Masukkan sandi admin saat ini.' });
    return;
  }

  const store = loadStore();
  if (!verifyPasscode(currentPasscode, store.adminPasscodeHash, store.overriddenEnvDigest)) {
    res.status(403).json({ error: 'Sandi admin saat ini salah.' });
    return;
  }

  if (newPasscode.length < 3 || newPasscode.length > 64) {
    res.status(400).json({ error: 'Sandi baru minimal 3 dan maksimal 64 karakter.' });
    return;
  }

  if (newPasscode === currentPasscode) {
    res.status(400).json({ error: 'Sandi baru harus berbeda dari sandi saat ini.' });
    return;
  }

  const envPass = process.env.ADMIN_PASSCODE?.trim();
  store.adminPasscodeHash = hashPasscode(newPasscode);
  store.overriddenEnvDigest = envPass ? hashEnvMarker(envPass) : null;
  saveStore(store);
  res.json({ ok: true });
});

app.post('/api/admin/analytics/reset', requireAdmin, (_req, res) => {
  const store = loadStore();
  store.pageViews = 0;
  store.links = store.links.map((l) => ({
    ...l,
    clicks: 0,
    lastClickedAt: null,
  }));
  store.socialLinks = store.socialLinks.map((s) => ({
    ...s,
    clicks: 0,
  }));
  saveStore(store);
  res.json({ ok: true });
});

app.post(
  '/api/admin/upload/video',
  requireAdmin,
  (req, res) => {
    videoUpload.single('video')(req, res, (err) => {
      if (res.headersSent) return;
      if (err) {
        res.status(400).json({ error: err.message || 'Gagal mengunggah video.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Tidak ada file video yang dipilih.' });
        return;
      }
      const url = `/uploads/${req.file.filename}`;
      const store = loadStore();
      const prevVideo = store.background.videoUrl;
      if (prevVideo && prevVideo.startsWith('/uploads/') && prevVideo !== url) {
        const oldPath = path.resolve(UPLOADS_DIR, path.basename(prevVideo));
        if (oldPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(oldPath)) {
          fs.unlink(oldPath, () => {});
        }
      }
      store.background.videoUrl = url;
      store.background.mode = 'video';
      saveStore(store);
      syncSavedSnapshot(store);
      res.json({ url, background: store.background });
    });
  }
);

app.post(
  '/api/admin/upload/video-chunk',
  requireAdmin,
  express.raw({ type: 'application/octet-stream', limit: '4mb' }),
  (req, res) => {
    try {
      ensureDataDirs();
      const uploadId = String(req.headers['x-upload-id'] || '');
      const chunkIndex = Number(req.headers['x-chunk-index']);
      const totalChunks = Number(req.headers['x-total-chunks']);
      const rawExt = String(req.headers['x-file-ext'] || '.mp4').toLowerCase();
      const safeExt = ALLOWED_VIDEO_EXT[rawExt];

      if (!/^[a-zA-Z0-9-]{8,64}$/.test(uploadId)) {
        res.status(400).json({ error: 'ID unggahan tidak valid.' });
        return;
      }
      if (!safeExt) {
        res.status(400).json({ error: 'Format video harus MP4, WebM, atau MOV.' });
        return;
      }
      if (
        !Number.isInteger(totalChunks) ||
        totalChunks < 1 ||
        totalChunks > 50 ||
        !Number.isInteger(chunkIndex) ||
        chunkIndex < 0 ||
        chunkIndex >= totalChunks
      ) {
        res.status(400).json({ error: 'Indeks potongan video tidak valid.' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Data video kosong.' });
        return;
      }

      const tmpName = `chunk-${uploadId}${safeExt}`;
      const tmpPath = path.resolve(UPLOADS_DIR, tmpName);
      if (!tmpPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(403).json({ error: 'Akses ditolak.' });
        return;
      }

      if (chunkIndex === 0) {
        fs.writeFileSync(tmpPath, req.body);
      } else {
        if (!fs.existsSync(tmpPath)) {
          res.status(400).json({ error: 'Sesi unggahan terputus, silakan ulangi.' });
          return;
        }
        fs.appendFileSync(tmpPath, req.body);
      }

      if (chunkIndex < totalChunks - 1) {
        res.json({ ok: true, completed: false, chunkIndex });
        return;
      }

      const finalName = `bg-video-${crypto.randomUUID()}${safeExt}`;
      const finalPath = path.resolve(UPLOADS_DIR, finalName);
      if (!finalPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(403).json({ error: 'Akses ditolak.' });
        return;
      }
      fs.renameSync(tmpPath, finalPath);

      const url = `/uploads/${finalName}`;
      const store = loadStore();
      const prevVideo = store.background.videoUrl;
      if (prevVideo && prevVideo.startsWith('/uploads/') && prevVideo !== url) {
        const oldPath = path.resolve(UPLOADS_DIR, path.basename(prevVideo));
        if (oldPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(oldPath)) {
          fs.unlink(oldPath, () => {});
        }
      }
      store.background.videoUrl = url;
      store.background.mode = 'video';
      saveStore(store);
      syncSavedSnapshot(store);

      res.json({ ok: true, completed: true, url, background: store.background });
    } catch (err) {
      if (res.headersSent) return;
      const msg = err instanceof Error ? err.message : 'Gagal memproses video.';
      res.status(500).json({ error: msg });
    }
  }
);

app.post(
  '/api/admin/upload/image',
  requireAdmin,
  (req, res) => {
    imageUpload.single('image')(req, res, (err) => {
      if (res.headersSent) return;
      if (err) {
        res.status(400).json({ error: err.message || 'Gagal mengunggah gambar.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Tidak ada file gambar yang dipilih.' });
        return;
      }
      const url = `/uploads/${req.file.filename}`;
      res.json({ url });
    });
  }
);

// Always return JSON for /api errors
app.use('/api', (err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const message = err instanceof Error ? err.message : 'Terjadi kesalahan pada server.';
  res.status(500).json({ error: message });
});

// Mount Vite dev middleware in development or serve dist/ in production
async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
    const currentStore = loadStore();
    for (const fileId of collectReferencedDriveIds(currentStore)) {
      if (!getCachedDriveMedia(fileId)) {
        void ensureDriveFileCached(fileId).catch(() => {});
      }
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
