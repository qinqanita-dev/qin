const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const HOTEL_DRIVE_FOLDER_NAME = 'Qin Hotel Media';

export type DriveUploadResult =
  | {
      ok: true;
      fileId: string;
      name: string;
      mimeType: string;
      sizeBytes: number;
      publicUrl: string;
      storagePath: string;
    }
  | {
      ok: false;
      authExpired: boolean;
      code: string;
      message: string;
    };

async function parseDriveErrorInfo(
  res: Response
): Promise<{ message: string; insufficientScope: boolean }> {
  let message = `Google Drive merespons status HTTP ${res.status}`;
  let reason = '';
  try {
    const json = (await res.json()) as {
      error?: {
        message?: string;
        status?: string;
        errors?: Array<{ reason?: string; message?: string }>;
        details?: Array<{ reason?: string }>;
      } | string;
    };
    if (typeof json.error === 'string') {
      message = json.error;
    } else if (json.error) {
      message = json.error.message || message;
      reason =
        json.error.errors?.[0]?.reason ||
        json.error.details?.[0]?.reason ||
        json.error.status ||
        '';
    }
  } catch {
    // Fallback to HTTP status
  }

  const lower = `${message} ${reason}`.toLowerCase();
  const insufficientScope =
    res.status === 401 ||
    (res.status === 403 &&
      (lower.includes('insufficient') ||
        lower.includes('scope') ||
        lower.includes('permission_denied')));

  return { message, insufficientScope };
}

async function throwDriveResponseError(res: Response): Promise<never> {
  if (res.status === 401) {
    throw new Error('DRIVE_UNAUTHORIZED');
  }
  const { message, insufficientScope } = await parseDriveErrorInfo(res);
  if (insufficientScope) {
    throw new Error('DRIVE_INSUFFICIENT_SCOPE');
  }
  throw new Error(message);
}

export async function ensureHotelDriveFolder(accessToken: string): Promise<string> {
  const query = encodeURIComponent(
    `name = '${HOTEL_DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await fetch(
    `${DRIVE_FILES_API}?q=${query}&fields=files(id,name)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!searchRes.ok) {
    await throwDriveResponseError(searchRes);
  }

  const searchJson = (await searchRes.json()) as {
    files?: Array<{ id?: string; name?: string }>;
  };
  const existingId = searchJson.files?.[0]?.id;
  if (existingId) {
    return existingId;
  }

  const createRes = await fetch(`${DRIVE_FILES_API}?fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: HOTEL_DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });

  if (!createRes.ok) {
    await throwDriveResponseError(createRes);
  }

  const created = (await createRes.json()) as { id?: string };
  if (!created.id) {
    throw new Error('Folder Google Drive tidak mengembalikan ID.');
  }
  return created.id;
}

async function ensurePublicReadPermission(
  fileId: string,
  accessToken: string
): Promise<void> {
  const permRes = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}/permissions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    }
  );
  if (!permRes.ok) {
    await throwDriveResponseError(permRes);
  }
}

export async function uploadFileToGoogleDrive(
  file: File,
  kind: 'image' | 'video',
  target: string,
  accessToken: string,
  onProgress?: (percent: number) => void
): Promise<DriveUploadResult> {
  try {
    const folderId = await ensureHotelDriveFolder(accessToken);
    const mimeType =
      file.type || (kind === 'video' ? 'video/mp4' : 'image/jpeg');
    const safeTarget = target.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 40) || 'media';
    const stamp = Date.now().toString(36);
    const baseName = (file.name || `hotel-${safeTarget}-${stamp}`).slice(0, 140);

    // Initiate resumable upload session so both photos and 80MB MP4/WebM videos upload with live progress
    const initRes = await fetch(
      `${DRIVE_UPLOAD_API}?uploadType=resumable&fields=id,name,mimeType,size`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': mimeType,
          'X-Upload-Content-Length': String(file.size),
        },
        body: JSON.stringify({
          name: baseName,
          parents: [folderId],
          description: `Qin Hotel Banjarbaru (${safeTarget})`,
        }),
      }
    );

    if (!initRes.ok) {
      await throwDriveResponseError(initRes);
    }

    const uploadUrl = initRes.headers.get('location');
    if (!uploadUrl) {
      return {
        ok: false,
        authExpired: false,
        code: 'drive/missing-session',
        message: 'Google Drive tidak memberikan URL sesi unggahan.',
      };
    }

    const uploadedMeta = await new Promise<{
      id: string;
      name?: string;
      mimeType?: string;
      size?: string;
    }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Content-Type', mimeType);

      xhr.upload.onprogress = (ev) => {
        if (onProgress && ev.lengthComputable && ev.total > 0) {
          onProgress(Math.min(98, Math.round((ev.loaded / ev.total) * 100)));
        }
      };

      xhr.onload = () => {
        if (xhr.status === 401) {
          reject(new Error('DRIVE_UNAUTHORIZED'));
          return;
        }
        if (
          xhr.status === 403 &&
          xhr.responseText.toLowerCase().includes('insufficient')
        ) {
          reject(new Error('DRIVE_INSUFFICIENT_SCOPE'));
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText) as {
              id?: string;
              name?: string;
              mimeType?: string;
              size?: string;
            };
            if (!parsed.id) {
              reject(new Error('ID file Google Drive tidak ditemukan.'));
              return;
            }
            resolve({
              id: parsed.id,
              name: parsed.name,
              mimeType: parsed.mimeType,
              size: parsed.size,
            });
          } catch {
            reject(new Error('Respons Google Drive tidak valid.'));
          }
        } else {
          reject(new Error(`Gagal mengunggah ke Google Drive (HTTP ${xhr.status}).`));
        }
      };

      xhr.onerror = () => {
        reject(new Error('Koneksi ke Google Drive terputus saat mengunggah.'));
      };

      xhr.send(file);
    });

    await ensurePublicReadPermission(uploadedMeta.id, accessToken);
    if (onProgress) onProgress(100);

    return {
      ok: true,
      fileId: uploadedMeta.id,
      name: uploadedMeta.name || baseName,
      mimeType: uploadedMeta.mimeType || mimeType,
      sizeBytes: Number(uploadedMeta.size) || file.size,
      publicUrl: `/api/media/drive/${uploadedMeta.id}`,
      storagePath: `gdrive:${uploadedMeta.id}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const insufficientScope = msg.includes('DRIVE_INSUFFICIENT_SCOPE');
    const authExpired = insufficientScope || msg.includes('DRIVE_UNAUTHORIZED');
    return {
      ok: false,
      authExpired,
      code: insufficientScope
        ? 'drive/insufficient-scope'
        : authExpired
          ? 'drive/unauthorized'
          : 'drive/upload-failed',
      message: insufficientScope
        ? 'Izin akses Google Drive belum dicentang saat login. Klik "Hubungkan Google Drive" di atas, lalu centang izin Google Drive sebelum melanjutkan.'
        : authExpired
          ? 'Sesi izin Google Drive berakhir. Klik "Hubungkan Google Drive" di atas untuk melanjutkan.'
          : msg,
    };
  }
}

export async function deleteFileFromGoogleDrive(
  fileId: string,
  accessToken: string
): Promise<void> {
  const res = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  // 404 means the file was already deleted manually in Google Drive; treat as cleaned up
  if (res.status === 404 || res.ok) {
    return;
  }
  await throwDriveResponseError(res);
}
