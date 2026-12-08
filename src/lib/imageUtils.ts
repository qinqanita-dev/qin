const RASTER_COMPRESSIBLE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
]);

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const MAX_BYTES_BEFORE_RESIZE = 2.5 * 1024 * 1024;
const MAX_DIMENSION = 1920;

function resolveMimeType(file: File): string {
  const rawMime = (file.type || '').toLowerCase();
  if (rawMime) return rawMime;
  const extMatch = file.name.toLowerCase().match(/\.(jpg|jpeg|png|webp)$/);
  return extMatch ? (EXT_TO_MIME[`.${extMatch[1]}`] ?? '') : '';
}

export async function optimizeImageForUpload(file: File): Promise<File> {
  const mime = resolveMimeType(file);
  if (file.size <= MAX_BYTES_BEFORE_RESIZE || !RASTER_COMPRESSIBLE_TYPES.has(mime)) {
    if (!file.type && mime) {
      return new File([file], file.name, {
        type: mime,
        lastModified: file.lastModified || Date.now(),
      });
    }
    return file;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image'));
      el.src = objectUrl;
    });

    const scale = Math.min(
      1,
      MAX_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1)
    );
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, width, height);

    const outMime = mime === 'image/png' ? 'image/png' : 'image/webp';
    const outExt = outMime === 'image/png' ? '.png' : '.webp';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), outMime, 0.88)
    );

    if (!blob || blob.size >= file.size) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${baseName}${outExt}`, {
      type: outMime,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
