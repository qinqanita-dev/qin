import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Building2,
  Check,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Layers,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL, useFirebase } from '../lib/firebase';
import {
  deleteMediaAssetFromFirebase,
  listMediaAssetsFromFirestore,
  loadAnalyticsStatsFromFirestore,
  loadPublicHubFromFirestore,
  loadSubscribersFromFirestore,
  recordDriveMediaAssetInFirestore,
  recordExternalMediaAssetInFirestore,
  resetAnalyticsInFirestore,
  saveHubConfigToFirestore,
  seedLegacyAnalyticsAndSubscribersToFirestore,
} from '../lib/firebaseHub';
import { uploadFileToGoogleDrive } from '../lib/googleDriveMedia';
import { optimizeImageForUpload } from '../lib/imageUtils';
import { SocialPresetSvg } from './SocialLogoBar';
import type {
  AdminHubState,
  BackgroundSettings,
  FirebaseMediaAsset,
  HotelLinkItem,
  HotelProfile,
  LinkSection,
  PublicHubData,
  SocialLogoItem,
  SocialPresetIcon,
} from '../types';

interface AdminPanelProps {
  token: string;
  onClose: () => void;
  onLogout: () => void;
  onPublicDataUpdated: (updated?: PublicHubData) => void;
}

type AdminTab = 'home' | 'links' | 'social' | 'media' | 'analytics' | 'passcode';

const PRESET_IMAGES = [
  {
    label: 'Hotel Aerial',
    url: '/src/assets/images/hotel_aerial_bg_1795870209729.jpg',
  },
  {
    label: 'Hotel Entrance',
    url: '/src/assets/images/hotel_avatar_crest_1795870209625.jpg',
  },
  {
    label: 'Pool Promo',
    url: '/src/assets/images/hotel_promo_pool_1795870209754.jpg',
  },
  {
    label: 'Deluxe Room',
    url: '/src/assets/images/hotel_deluxe_room_1795870209321.jpg',
  },
  {
    label: 'Japanese Dining',
    url: '/src/assets/images/hotel_dining_tokyo_1795870210198.jpg',
  },
  {
    label: 'Cake Shop',
    url: '/src/assets/images/hotel_bakery_cake_1795870210532.jpg',
  },
];

function GoogleSignInButton({
  label,
  busy,
  onClick,
}: {
  label: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className="h-9 px-3.5 rounded-lg bg-white hover:bg-slate-100 text-[#1f1f1f] border border-slate-300/80 shadow-sm font-medium text-xs inline-flex items-center gap-2.5 disabled:opacity-60 shrink-0 transition-colors cursor-pointer"
    >
      <svg
        version="1.1"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 48 48"
        className="w-4 h-4 shrink-0"
        aria-hidden="true"
      >
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
        <path fill="none" d="M0 0h48v48H0z" />
      </svg>
      <span>{busy ? 'Menghubungkan...' : label}</span>
    </button>
  );
}

export function AdminPanel({
  token,
  onClose,
  onLogout,
  onPublicDataUpdated,
}: AdminPanelProps) {
  const {
    user,
    authReady,
    isAdminVerified,
    driveAccessToken,
    hasDriveAccess,
    authBusy,
    authError,
    signInWithGoogle,
    signOutFirebase,
    clearDriveAccessToken,
  } = useFirebase();

  const [activeTab, setActiveTab] = useState<AdminTab>('home');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [driveNotice, setDriveNotice] = useState('');
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());
  const legacyAnalyticsMigratedRef = useRef(false);

  const [profile, setProfile] = useState<HotelProfile | null>(null);
  const [background, setBackground] = useState<BackgroundSettings | null>(null);
  const [sections, setSections] = useState<LinkSection[]>([]);
  const [links, setLinks] = useState<HotelLinkItem[]>([]);
  const [socialLinks, setSocialLinks] = useState<SocialLogoItem[]>([]);
  const [pageViews, setPageViews] = useState(0);
  const [subscribers, setSubscribers] = useState<AdminHubState['subscribers']>([]);

  // Media Gallery state (Google Drive + Firestore catalog)
  const [firebaseAssets, setFirebaseAssets] = useState<FirebaseMediaAsset[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [externalMediaName, setExternalMediaName] = useState('');
  const [externalMediaUrl, setExternalMediaUrl] = useState('');
  const [externalMediaKind, setExternalMediaKind] = useState<'image' | 'video'>('image');
  const [copiedAssetId, setCopiedAssetId] = useState<string | null>(null);
  const [pendingDeleteAsset, setPendingDeleteAsset] = useState<FirebaseMediaAsset | null>(null);
  const [deletingAsset, setDeletingAsset] = useState(false);

  // Video & image upload progress state
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [imageUploading, setImageUploading] = useState(false);

  // Add section / link states
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newLinkSectionId, setNewLinkSectionId] = useState('');
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkDesc, setNewLinkDesc] = useState('');
  const [newLinkThumb, setNewLinkThumb] = useState('');

  // Add bottom social/custom logo states
  const [newSocialLabel, setNewSocialLabel] = useState('');
  const [newSocialUrl, setNewSocialUrl] = useState('');
  const [newSocialIconUrl, setNewSocialIconUrl] = useState('');
  const [newSocialPreset, setNewSocialPreset] = useState<SocialPresetIcon>('whatsapp');

  // Admin passcode update state
  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showCurrentPasscode, setShowCurrentPasscode] = useState(false);
  const [showNewPasscode, setShowNewPasscode] = useState(false);
  const [showConfirmPasscode, setShowConfirmPasscode] = useState(false);
  const [passcodeSaving, setPasscodeSaving] = useState(false);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }

  async function refreshFirebaseMediaAssets() {
    if (!user || !isAdminVerified) return;
    setMediaLoading(true);
    try {
      const items = await listMediaAssetsFromFirestore(user);
      setFirebaseAssets(items);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat daftar media dari Firebase.'
      );
    } finally {
      setMediaLoading(false);
    }
  }

  async function fetchAdminState() {
    setLoading(true);
    setErrorMsg('');
    try {
      const [apiRes, firestoreData] = await Promise.all([
        fetch('/api/admin/state', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        loadPublicHubFromFirestore().catch(() => null),
      ]);
      if (apiRes.status === 401) {
        onLogout();
        return;
      }
      const data = (await apiRes.json()) as AdminHubState;
      const mergedProfile = firestoreData?.profile ?? data.profile;
      const mergedBackground = firestoreData?.background ?? data.background;
      const mergedSections = Array.isArray(firestoreData?.sections)
        ? firestoreData.sections
        : data.sections;

      const clickByLinkId = new Map(data.links.map((l) => [l.id, l]));
      const mergedLinks =
        firestoreData?.links && firestoreData.links.length > 0
          ? firestoreData.links.map((l) => {
              const localStats = clickByLinkId.get(l.id);
              return localStats
                ? {
                    ...l,
                    clicks: localStats.clicks,
                    lastClickedAt: localStats.lastClickedAt,
                  }
                : l;
            })
          : data.links;

      const clickBySocialId = new Map(
        (data.socialLinks || []).map((s) => [s.id, s])
      );
      const mergedSocial =
        firestoreData?.socialLinks && firestoreData.socialLinks.length > 0
          ? firestoreData.socialLinks.map((s) => {
              const localStats = clickBySocialId.get(s.id);
              return localStats ? { ...s, clicks: localStats.clicks } : s;
            })
          : Array.isArray(data.socialLinks)
            ? data.socialLinks
            : [];

      setProfile(mergedProfile);
      setBackground(mergedBackground);
      setSections(mergedSections);
      setLinks(mergedLinks);
      setSocialLinks(mergedSocial);
      setPageViews(data.pageViews);
      setSubscribers(data.subscribers);
      if (!newLinkSectionId) {
        setNewLinkSectionId(
          mergedSections.length > 0 ? mergedSections[0].id : 'sec-uncategorized'
        );
      } else if (
        newLinkSectionId !== 'sec-uncategorized' &&
        !mergedSections.some((s) => s.id === newLinkSectionId)
      ) {
        setNewLinkSectionId(
          mergedSections.length > 0 ? mergedSections[0].id : 'sec-uncategorized'
        );
      }
    } catch {
      setErrorMsg('Gagal memuat data admin.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchAdminState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function syncFirestoreAnalyticsAndSubscribers(skipSeed = false) {
    if (!user || !isAdminVerified) return;
    try {
      const hasLegacyData =
        pageViews > 0 ||
        links.some((l) => l.clicks > 0) ||
        socialLinks.some((s) => s.clicks > 0) ||
        subscribers.length > 0;

      if (!skipSeed && !legacyAnalyticsMigratedRef.current && hasLegacyData) {
        legacyAnalyticsMigratedRef.current = true;
        await seedLegacyAnalyticsAndSubscribersToFirestore({
          pageViews,
          links,
          socialLinks,
          subscribers,
        }).catch(() => {
          legacyAnalyticsMigratedRef.current = false;
        });
      }

      const [fsStats, fsSubscribers] = await Promise.all([
        loadAnalyticsStatsFromFirestore().catch(() => null),
        loadSubscribersFromFirestore().catch(() => null),
      ]);

      if (fsStats) {
        setPageViews((prev) => (skipSeed ? fsStats.pageViews : Math.max(prev, fsStats.pageViews)));
        setLinks((prev) =>
          prev.map((link) => {
            const remote = fsStats.linkClicks[link.id];
            if (!remote) return skipSeed ? { ...link, clicks: 0, lastClickedAt: null } : link;
            return {
              ...link,
              clicks: skipSeed ? remote.clicks : Math.max(link.clicks, remote.clicks),
              lastClickedAt: remote.lastClickedAt || link.lastClickedAt,
            };
          })
        );
        setSocialLinks((prev) =>
          prev.map((item) => {
            const remoteClicks = fsStats.socialClicks[item.id];
            if (typeof remoteClicks !== 'number') {
              return skipSeed ? { ...item, clicks: 0 } : item;
            }
            return {
              ...item,
              clicks: skipSeed ? remoteClicks : Math.max(item.clicks, remoteClicks),
            };
          })
        );
      }

      if (fsSubscribers) {
        setSubscribers((prev) => {
          const byEmail = new Map<string, AdminHubState['subscribers'][number]>();
          for (const sub of prev) {
            const key = sub.email.trim().toLowerCase();
            if (key) byEmail.set(key, sub);
          }
          for (const sub of fsSubscribers) {
            const key = sub.email.trim().toLowerCase();
            if (key) byEmail.set(key, sub);
          }
          return Array.from(byEmail.values()).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt)
          );
        });
      }
    } catch {
      // Keep local fallback stats if Firestore is unreachable
    }
  }

  useEffect(() => {
    if (!authReady || !user || !isAdminVerified) return;
    void refreshFirebaseMediaAssets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid, isAdminVerified]);

  useEffect(() => {
    if (loading || !authReady || !user || !isAdminVerified) return;
    void syncFirestoreAnalyticsAndSubscribers(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, authReady, user?.uid, isAdminVerified]);

  async function persistConfig(
    nextProfile: HotelProfile,
    nextBg: BackgroundSettings,
    nextSections: LinkSection[],
    nextLinks: HotelLinkItem[],
    successText = 'Perubahan berhasil disimpan.',
    nextSocialLinks: SocialLogoItem[] = socialLinks
  ) {
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          profile: nextProfile,
          background: nextBg,
          sections: nextSections,
          links: nextLinks,
          socialLinks: nextSocialLinks,
        }),
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        setErrorMsg(err.error || 'Gagal menyimpan perubahan.');
        return;
      }
      const updated = (await res.json()) as AdminHubState;
      const orderedSections = [...updated.sections].sort((a, b) => a.order - b.order);
      const orderedLinks = [...updated.links].sort((a, b) => a.order - b.order);
      const orderedSocial = [...(updated.socialLinks || [])].sort(
        (a, b) => a.order - b.order
      );

      let syncedFirebase = false;
      let firestoreSyncError = '';
      if (user && isAdminVerified) {
        try {
          await saveHubConfigToFirestore(
            {
              profile: updated.profile,
              background: updated.background,
              sections: orderedSections,
              links: orderedLinks,
              socialLinks: orderedSocial,
            },
            user
          );
          syncedFirebase = true;
        } catch (fbErr) {
          firestoreSyncError =
            fbErr instanceof Error ? fbErr.message : 'Gagal sinkron ke Firestore.';
        }
      }

      setProfile(updated.profile);
      setBackground(updated.background);
      setSections(orderedSections);
      setLinks(orderedLinks);
      setSocialLinks(orderedSocial);
      onPublicDataUpdated({
        profile: updated.profile,
        background: updated.background,
        sections: orderedSections,
        links: orderedLinks.filter((l) => l.active),
        socialLinks: orderedSocial.filter((s) => s.active),
      });
      if (firestoreSyncError) {
        setErrorMsg(`Tersimpan di server lokal, tetapi gagal sinkron ke Firebase: ${firestoreSyncError}`);
      } else {
        showToast(
          syncedFirebase
            ? `${successText} (Tersimpan di Firebase)`
            : `${successText} (Hubungkan akun Google Admin agar tersimpan di Firebase)`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Kesalahan koneksi saat menyimpan.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function applyUploadedImageUrl(
    uploadedUrl: string,
    target: 'avatar' | 'bgImage' | 'newLinkThumb' | string
  ) {
    if (target === 'avatar' && profile && background) {
      const nextProfile = { ...profile, avatarUrl: uploadedUrl };
      setProfile(nextProfile);
      await persistConfig(
        nextProfile,
        background,
        sections,
        links,
        'Foto profil hotel berhasil diperbarui!'
      );
    } else if (target === 'brandLogo' && profile && background) {
      const nextProfile: HotelProfile = {
        ...profile,
        brandLogoUrl: uploadedUrl,
        headerMode: 'image',
      };
      setProfile(nextProfile);
      await persistConfig(
        nextProfile,
        background,
        sections,
        links,
        'Gambar logo judul berhasil diperbarui!'
      );
    } else if (target === 'bgImage' && profile && background) {
      const nextBg: BackgroundSettings = {
        ...background,
        imageUrl: uploadedUrl,
        mode: 'image',
      };
      setBackground(nextBg);
      await persistConfig(
        profile,
        nextBg,
        sections,
        links,
        'Foto background berhasil diganti dan diterapkan!'
      );
    } else if (target === 'newLinkThumb') {
      setNewLinkThumb(uploadedUrl);
      showToast('Ikon berhasil diunggah.');
    } else if (target === 'newSocialIcon') {
      setNewSocialIconUrl(uploadedUrl);
      setNewSocialPreset('custom');
      showToast('Logo baru siap ditambahkan.');
    } else if (target.startsWith('social:') && profile && background) {
      const socialId = target.slice('social:'.length);
      const nextSocial = socialLinks.map((item) =>
        item.id === socialId
          ? { ...item, iconUrl: uploadedUrl, presetIcon: 'custom' as const }
          : item
      );
      setSocialLinks(nextSocial);
      await persistConfig(
        profile,
        background,
        sections,
        links,
        'Logo bawah berhasil diunggah dan diterapkan!',
        nextSocial
      );
    } else if (profile && background) {
      const nextLinks = links.map((l) =>
        l.id === target ? { ...l, thumbnailUrl: uploadedUrl } : l
      );
      setLinks(nextLinks);
      await persistConfig(
        profile,
        background,
        sections,
        nextLinks,
        'Ikon menu berhasil diperbarui!'
      );
    }
  }

  async function handleVideoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !background || !profile) return;

    const extMatch = file.name.toLowerCase().match(/\.(mp4|webm|mov|m4v)$/);
    const mimeMap: Record<string, string> = {
      'video/mp4': '.mp4',
      'video/x-m4v': '.mp4',
      'video/webm': '.webm',
      'video/quicktime': '.mov',
    };
    const fileExt = mimeMap[file.type] || (extMatch ? `.${extMatch[1]}` : '');

    if (!fileExt) {
      setErrorMsg('Format video harus MP4, WebM, atau MOV.');
      return;
    }

    const maxBytes = 80 * 1024 * 1024;
    if (file.size > maxBytes) {
      setErrorMsg('Ukuran video maksimal 80 MB.');
      return;
    }

    setVideoUploading(true);
    setVideoProgress(0);
    setErrorMsg('');

    try {
      // Primary path: upload directly to user's free 15 GB Google Drive ("Qin Hotel Media" folder)
      if (user && isAdminVerified && driveAccessToken) {
        const driveRes = await uploadFileToGoogleDrive(
          file,
          'video',
          'bgVideo',
          driveAccessToken,
          (pct) => setVideoProgress(pct)
        );
        if (driveRes.ok) {
          const savedAsset = await recordDriveMediaAssetInFirestore(
            {
              fileId: driveRes.fileId,
              name: driveRes.name,
              kind: 'video',
              mimeType: driveRes.mimeType,
              sizeBytes: driveRes.sizeBytes,
              target: 'bgVideo',
            },
            user
          );
          setDriveNotice('');
          setFirebaseAssets((prev) => [savedAsset, ...prev]);
          const nextBg: BackgroundSettings = {
            ...background,
            videoUrl: savedAsset.url,
            mode: 'video',
          };
          setBackground(nextBg);
          await persistConfig(
            profile,
            nextBg,
            sections,
            links,
            'Video background berhasil disimpan permanen di Google Drive!'
          );
          return;
        }
        if (driveRes.authExpired) {
          clearDriveAccessToken();
          setErrorMsg(driveRes.message);
          return;
        }
        setErrorMsg(`Gagal mengunggah video ke Google Drive: ${driveRes.message}`);
        return;
      }

      setDriveNotice(
        'Izin Google Drive belum terhubung pada sesi ini, sehingga video disimpan sementara di server lokal. Klik "Hubungkan Google Drive" di atas agar video tersimpan permanen di kuota 15 GB Google Drive Anda.'
      );

      // Fallback local chunked upload (when Google Drive access token is not connected yet)
      const chunkSize = 2 * 1024 * 1024;
      const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
      const uploadId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

      let finalBackground: BackgroundSettings | null = null;

      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
        const start = chunkIndex * chunkSize;
        const end = Math.min(file.size, start + chunkSize);
        const chunkBlob = file.slice(start, end);

        const res = await fetch('/api/admin/upload/video-chunk', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/octet-stream',
            'x-upload-id': uploadId,
            'x-chunk-index': String(chunkIndex),
            'x-total-chunks': String(totalChunks),
            'x-file-ext': fileExt,
          },
          body: chunkBlob,
        });

        if (res.status === 401) {
          onLogout();
          return;
        }

        const contentType = res.headers.get('content-type') || '';
        const resp = contentType.includes('application/json')
          ? ((await res.json()) as {
              ok?: boolean;
              completed?: boolean;
              background?: BackgroundSettings;
              error?: string;
            })
          : null;

        if (!res.ok) {
          setErrorMsg(
            resp?.error || `Gagal mengunggah video (Status HTTP ${res.status}).`
          );
          return;
        }

        setVideoProgress(Math.round(((chunkIndex + 1) / totalChunks) * 100));
        if (resp?.completed && resp.background) {
          finalBackground = resp.background;
        }
      }

      if (finalBackground) {
        setBackground(finalBackground);
        await persistConfig(
          profile,
          finalBackground,
          sections,
          links,
          'Video background berhasil diterapkan!'
        );
      } else {
        setErrorMsg('Video selesai diunggah tetapi gagal diterapkan.');
      }
    } catch {
      setErrorMsg('Koneksi terputus saat mengunggah video. Silakan coba lagi.');
    } finally {
      setVideoUploading(false);
    }
  }

  async function handleImageUpload(
    e: ChangeEvent<HTMLInputElement>,
    target: 'avatar' | 'bgImage' | 'newLinkThumb' | string
  ) {
    const inputEl = e.currentTarget;
    const rawFile = inputEl.files?.[0];
    inputEl.value = '';
    if (!rawFile) return;

    const maxBytes = 20 * 1024 * 1024;
    if (rawFile.size > maxBytes) {
      setErrorMsg('Ukuran gambar terlalu besar (maksimal 20 MB).');
      return;
    }

    setImageUploading(true);
    setErrorMsg('');

    try {
      const file = await optimizeImageForUpload(rawFile);

      // Primary path: upload directly to user's free 15 GB Google Drive ("Qin Hotel Media" folder)
      if (user && isAdminVerified && driveAccessToken) {
        const driveRes = await uploadFileToGoogleDrive(
          file,
          'image',
          target,
          driveAccessToken
        );
        if (driveRes.ok) {
          const savedAsset = await recordDriveMediaAssetInFirestore(
            {
              fileId: driveRes.fileId,
              name: driveRes.name,
              kind: 'image',
              mimeType: driveRes.mimeType,
              sizeBytes: driveRes.sizeBytes,
              target,
            },
            user
          );
          setDriveNotice('');
          setFirebaseAssets((prev) => [savedAsset, ...prev]);
          await applyUploadedImageUrl(savedAsset.url, target);
          return;
        }
        if (driveRes.authExpired) {
          clearDriveAccessToken();
          setErrorMsg(driveRes.message);
          return;
        }
        setErrorMsg(`Gagal mengunggah gambar ke Google Drive: ${driveRes.message}`);
        return;
      }

      setDriveNotice(
        'Izin Google Drive belum terhubung pada sesi ini, sehingga foto disimpan sementara di server lokal. Klik "Hubungkan Google Drive" di atas agar foto tersimpan permanen di kuota 15 GB Google Drive Anda.'
      );

      const formData = new FormData();
      formData.append('image', file);
      const res = await fetch('/api/admin/upload/image', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (res.status === 401) {
        onLogout();
        return;
      }

      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? ((await res.json()) as { url?: string; error?: string })
        : null;

      if (!res.ok || !data?.url) {
        setErrorMsg(
          data?.error ||
            `Gagal mengunggah gambar (Status HTTP ${res.status}). Pastikan format JPG/PNG/WebP.`
        );
        return;
      }

      await applyUploadedImageUrl(data.url, target);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? `Gagal mengunggah gambar: ${err.message}` : 'Gagal mengunggah gambar.'
      );
    } finally {
      setImageUploading(false);
    }
  }

  function handleAddSection(e: FormEvent) {
    e.preventDefault();
    if (!profile || !background) return;
    const title = newSectionTitle.trim();
    const newSec: LinkSection = {
      id: `sec-${Date.now().toString(36)}`,
      title,
      order: sections.length,
    };
    const nextSections = [...sections, newSec];
    setSections(nextSections);
    setNewSectionTitle('');
    setNewLinkSectionId(newSec.id);
    void persistConfig(
      profile,
      background,
      nextSections,
      links,
      title ? 'Kategori baru ditambahkan.' : 'Grup menu tanpa judul ditambahkan.'
    );
  }

  function handleDeleteSection(sectionId: string) {
    if (!profile || !background) return;
    const nextSections = sections.filter((s) => s.id !== sectionId);
    const nextLinks = links.filter((l) => l.sectionId !== sectionId);
    setSections(nextSections);
    setLinks(nextLinks);
    if (newLinkSectionId === sectionId) {
      setNewLinkSectionId(nextSections[0]?.id || 'sec-uncategorized');
    }
    void persistConfig(profile, background, nextSections, nextLinks, 'Kategori dihapus.');
  }

  function queueReorderPersist(
    nextProfile: HotelProfile,
    nextBg: BackgroundSettings,
    nextSections: LinkSection[],
    nextLinks: HotelLinkItem[],
    successText: string
  ) {
    const orderedSections = [...nextSections].sort((a, b) => a.order - b.order);
    const orderedLinks = [...nextLinks].sort((a, b) => a.order - b.order);
    const orderedSocial = [...socialLinks].sort((a, b) => a.order - b.order);

    onPublicDataUpdated({
      profile: nextProfile,
      background: nextBg,
      sections: orderedSections,
      links: orderedLinks.filter((l) => l.active),
      socialLinks: orderedSocial.filter((s) => s.active),
    });

    persistQueueRef.current = persistQueueRef.current
      .then(async () => {
        const res = await fetch('/api/admin/config', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            profile: nextProfile,
            background: nextBg,
            sections: orderedSections,
            links: orderedLinks,
            socialLinks: orderedSocial,
          }),
        });
        if (res.status === 401) {
          onLogout();
          return;
        }
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          setErrorMsg(err.error || 'Gagal menyimpan urutan menu.');
          return;
        }
        if (user && isAdminVerified) {
          await saveHubConfigToFirestore(
            {
              profile: nextProfile,
              background: nextBg,
              sections: orderedSections,
              links: orderedLinks,
              socialLinks: orderedSocial,
            },
            user
          );
        }
        showToast(successText);
      })
      .catch((err) => {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal menyimpan perubahan urutan.'
        );
      });
  }

  function handleAddLink(e: FormEvent) {
    e.preventDefault();
    const title = newLinkTitle.trim();
    if (!title || !profile || !background) return;
    const targetSec = newLinkSectionId || sections[0]?.id || 'sec-uncategorized';
    const sectionIdSet = new Set(sections.map((s) => s.id));
    const sameGroupLinks = links.filter((l) =>
      targetSec === 'sec-uncategorized' || !sectionIdSet.has(targetSec)
        ? !sectionIdSet.has(l.sectionId)
        : l.sectionId === targetSec
    );
    const maxOrder = sameGroupLinks.reduce((m, l) => Math.max(m, l.order), -1);
    const newItem: HotelLinkItem = {
      id: `link-${Date.now().toString(36)}`,
      sectionId: targetSec,
      title,
      url: newLinkUrl.trim() || '#',
      thumbnailUrl: newLinkThumb,
      description: newLinkDesc.trim(),
      active: true,
      clicks: 0,
      lastClickedAt: null,
      order: maxOrder + 1,
    };
    const nextLinks = [...links, newItem];
    setLinks(nextLinks);
    setNewLinkTitle('');
    setNewLinkUrl('');
    setNewLinkDesc('');
    void persistConfig(profile, background, sections, nextLinks, 'Tombol menu ditambahkan.');
  }

  function moveLink(linkId: string, direction: -1 | 1) {
    if (!profile || !background) return;
    const target = links.find((l) => l.id === linkId);
    if (!target) return;
    const sectionIdSet = new Set(sections.map((s) => s.id));
    const isTargetUncategorized = !sectionIdSet.has(target.sectionId);
    const sameSection = links
      .filter((l) =>
        isTargetUncategorized
          ? !sectionIdSet.has(l.sectionId)
          : l.sectionId === target.sectionId
      )
      .sort((a, b) => a.order - b.order);
    const idx = sameSection.findIndex((l) => l.id === linkId);
    const swapIdx = idx + direction;
    if (swapIdx < 0 || swapIdx >= sameSection.length) return;

    const reordered = [...sameSection];
    const [removed] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, removed);

    const updatedOrderMap = new Map(reordered.map((item, i) => [item.id, i]));
    const nextLinks = links.map((l) =>
      updatedOrderMap.has(l.id) ? { ...l, order: updatedOrderMap.get(l.id)! } : l
    );
    setLinks(nextLinks);
    queueReorderPersist(
      profile,
      background,
      sections,
      nextLinks,
      'Posisi menu diperbarui.'
    );
  }

  function handleChangeLinkSection(linkId: string, nextSectionId: string) {
    if (!profile || !background) return;
    const sectionIdSet = new Set(sections.map((s) => s.id));
    const normalizedTarget = sectionIdSet.has(nextSectionId)
      ? nextSectionId
      : 'sec-uncategorized';
    const targetGroup = links.filter((l) =>
      l.id !== linkId &&
      (normalizedTarget === 'sec-uncategorized'
        ? !sectionIdSet.has(l.sectionId)
        : l.sectionId === normalizedTarget)
    );
    const maxOrder = targetGroup.reduce((m, l) => Math.max(m, l.order), -1);
    const nextLinks = links.map((l) =>
      l.id === linkId
        ? { ...l, sectionId: normalizedTarget, order: maxOrder + 1 }
        : l
    );
    setLinks(nextLinks);
    queueReorderPersist(
      profile,
      background,
      sections,
      nextLinks,
      normalizedTarget === 'sec-uncategorized'
        ? 'Menu dipindahkan ke Tanpa Kategori (paling atas).'
        : 'Kategori menu diperbarui.'
    );
  }

  function moveSection(sectionId: string, direction: -1 | 1) {
    if (!profile || !background) return;
    const ordered = [...sections].sort((a, b) => a.order - b.order);
    const idx = ordered.findIndex((s) => s.id === sectionId);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= ordered.length) return;
    const [removed] = ordered.splice(idx, 1);
    ordered.splice(swapIdx, 0, removed);
    const nextSections = ordered.map((s, i) => ({ ...s, order: i }));
    setSections(nextSections);
    queueReorderPersist(
      profile,
      background,
      nextSections,
      links,
      'Posisi kategori diperbarui.'
    );
  }

  function handleAddSocialLogo(e: FormEvent) {
    e.preventDefault();
    if (!profile || !background) return;
    const label = newSocialLabel.trim() || 'Tautan';
    const nextItem: SocialLogoItem = {
      id: `soc-${Date.now().toString(36)}`,
      label,
      url: newSocialUrl.trim() || '#',
      iconUrl: newSocialIconUrl,
      presetIcon: newSocialIconUrl ? 'custom' : newSocialPreset,
      active: true,
      clicks: 0,
      order: socialLinks.length,
    };
    const nextSocial = [...socialLinks, nextItem];
    setSocialLinks(nextSocial);
    setNewSocialLabel('');
    setNewSocialUrl('');
    setNewSocialIconUrl('');
    void persistConfig(
      profile,
      background,
      sections,
      links,
      'Logo bawah baru berhasil ditambahkan.',
      nextSocial
    );
  }

  function moveSocialLogo(socialId: string, direction: -1 | 1) {
    const ordered = [...socialLinks].sort((a, b) => a.order - b.order);
    const idx = ordered.findIndex((s) => s.id === socialId);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= ordered.length) return;
    const [removed] = ordered.splice(idx, 1);
    ordered.splice(swapIdx, 0, removed);
    setSocialLinks(ordered.map((s, i) => ({ ...s, order: i })));
  }

  async function handleResetAnalytics() {
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/analytics/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setErrorMsg('Gagal mereset analitik.');
        return;
      }
      if (user && isAdminVerified) {
        await resetAnalyticsInFirestore().catch(() => {});
      }
      legacyAnalyticsMigratedRef.current = true;
      await fetchAdminState();
      if (user && isAdminVerified) {
        await syncFirestoreAnalyticsAndSubscribers(true);
      }
      showToast('Data analitik klik berhasil direset.');
    } catch {
      setErrorMsg('Kesalahan jaringan.');
    }
  }

  async function handleChangePasscode(e: FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    const currentVal = currentPasscode.trim();
    const nextVal = newPasscode.trim();
    const confirmVal = confirmPasscode.trim();

    if (!currentVal) {
      setErrorMsg('Masukkan sandi admin saat ini.');
      return;
    }
    if (nextVal.length < 3 || nextVal.length > 64) {
      setErrorMsg('Sandi admin baru minimal 3 dan maksimal 64 karakter.');
      return;
    }
    if (nextVal !== confirmVal) {
      setErrorMsg('Konfirmasi sandi baru tidak cocok.');
      return;
    }
    if (nextVal === currentVal) {
      setErrorMsg('Sandi baru harus berbeda dari sandi saat ini.');
      return;
    }

    setPasscodeSaving(true);
    try {
      const res = await fetch('/api/admin/passcode', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          currentPasscode: currentVal,
          newPasscode: nextVal,
        }),
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setErrorMsg(data.error || 'Gagal memperbarui sandi admin.');
        return;
      }
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      setShowCurrentPasscode(false);
      setShowNewPasscode(false);
      setShowConfirmPasscode(false);
      showToast('Sandi admin berhasil diperbarui.');
    } catch {
      setErrorMsg('Gagal memperbarui sandi admin.');
    } finally {
      setPasscodeSaving(false);
    }
  }

  const totalClicks = links.reduce((sum, l) => sum + l.clicks, 0);
  const ctrPercent =
    pageViews > 0 ? Math.round((totalClicks / pageViews) * 1000) / 10 : 0;
  const sortedLinksByClicks = [...links].sort((a, b) => b.clicks - a.clicks);
  const maxClicks = Math.max(1, ...links.map((l) => l.clicks));

  function renderLinkItemCard(
    link: HotelLinkItem,
    idx: number,
    groupLength: number
  ) {
    return (
      <div
        key={link.id}
        className="p-3 rounded-xl bg-slate-900/80 border border-white/10 space-y-2.5"
      >
        <div className="flex items-center gap-2.5">
          <label
            title="Klik untuk upload atau ganti foto menu"
            className="relative cursor-pointer shrink-0 group"
          >
            {link.thumbnailUrl ? (
              <img
                key={link.thumbnailUrl}
                src={link.thumbnailUrl}
                alt={link.title}
                className="w-10 h-10 rounded-full object-cover border border-white/20"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
                <Building2 className="w-4 h-4 text-white/80" />
              </div>
            )}
            <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-slate-900 border border-white/30 flex items-center justify-center group-hover:bg-sky-500 transition-colors">
              <Upload className="w-2.5 h-2.5 text-white" />
            </span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => void handleImageUpload(e, link.id)}
              disabled={imageUploading}
              className="hidden"
            />
          </label>

          <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={link.title}
              onChange={(e) =>
                setLinks((prev) =>
                  prev.map((l) =>
                    l.id === link.id ? { ...l, title: e.target.value } : l
                  )
                )
              }
              className="h-9 rounded-lg bg-white/8 border border-white/10 px-2.5 text-xs font-semibold text-white"
            />
            <input
              type="text"
              value={link.url}
              onChange={(e) =>
                setLinks((prev) =>
                  prev.map((l) =>
                    l.id === link.id ? { ...l, url: e.target.value } : l
                  )
                )
              }
              className="h-9 rounded-lg bg-white/8 border border-white/10 px-2.5 text-xs text-slate-200"
            />
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => moveLink(link.id, -1)}
              aria-label="Geser ke atas"
              className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-30 flex items-center justify-center cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={idx === groupLength - 1}
              onClick={() => moveLink(link.id, 1)}
              aria-label="Geser ke bawah"
              className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-30 flex items-center justify-center cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                setLinks((prev) =>
                  prev.map((l) =>
                    l.id === link.id ? { ...l, active: !l.active } : l
                  )
                )
              }
              title={link.active ? 'Tampil' : 'Disembunyikan'}
              className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                link.active
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-white/8 text-slate-400'
              }`}
            >
              {link.active ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                setLinks((prev) => prev.filter((l) => l.id !== link.id))
              }
              aria-label="Hapus tombol"
              className="w-8 h-8 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[1fr_195px] gap-2">
          <input
            type="text"
            value={link.description}
            onChange={(e) =>
              setLinks((prev) =>
                prev.map((l) =>
                  l.id === link.id ? { ...l, description: e.target.value } : l
                )
              )
            }
            placeholder="Deskripsi detail (ditampilkan saat pop-up / titik tiga diklik)"
            className="w-full h-8 rounded-lg bg-white/5 border border-white/10 px-2.5 text-xs text-slate-300"
          />
          <select
            aria-label={`Pindahkan kategori untuk ${link.title}`}
            value={
              sections.some((s) => s.id === link.sectionId)
                ? link.sectionId
                : 'sec-uncategorized'
            }
            onChange={(e) => handleChangeLinkSection(link.id, e.target.value)}
            className="h-8 rounded-lg bg-slate-950/90 border border-white/10 px-2 text-xs text-slate-200 cursor-pointer"
          >
            <option value="sec-uncategorized">Tanpa Kategori (Paling Atas)</option>
            {[...sections]
              .sort((a, b) => a.order - b.order)
              .map((s, sIdx) => (
                <option key={s.id} value={s.id}>
                  {s.title.trim()
                    ? s.title
                    : `(Tanpa Judul Kategori #${sIdx + 1})`}
                </option>
              ))}
          </select>
        </div>

        {/* Optional Pop-up Sub-Menu Options */}
        <div className="pt-1.5 border-t border-white/10 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-400">
              Pilihan Pop-up ({link.subLinks?.length ?? 0})
            </span>
            <button
              type="button"
              onClick={() =>
                setLinks((prev) =>
                  prev.map((l) =>
                    l.id === link.id
                      ? {
                          ...l,
                          subLinks: [
                            ...(l.subLinks ?? []),
                            {
                              id: `sub-${Date.now().toString(36)}`,
                              title: '',
                              url: 'https://',
                            },
                          ],
                        }
                      : l
                  )
                )
              }
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Tambah Pilihan Pop-up
            </button>
          </div>

          {link.subLinks && link.subLinks.length > 0 && (
            <div className="space-y-1.5 pl-2 border-l-2 border-sky-400/40">
              {link.subLinks.map((sub) => (
                <div
                  key={sub.id}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={sub.title}
                    onChange={(e) =>
                      setLinks((prev) =>
                        prev.map((l) =>
                          l.id === link.id
                            ? {
                                ...l,
                                subLinks: (l.subLinks ?? []).map((s) =>
                                  s.id === sub.id
                                    ? { ...s, title: e.target.value }
                                    : s
                                ),
                              }
                            : l
                        )
                      )
                    }
                    placeholder="Nama pilihan..."
                    className="flex-1 h-8 rounded-lg bg-white/8 border border-white/10 px-2.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={sub.url}
                    onChange={(e) =>
                      setLinks((prev) =>
                        prev.map((l) =>
                          l.id === link.id
                            ? {
                                ...l,
                                subLinks: (l.subLinks ?? []).map((s) =>
                                  s.id === sub.id
                                    ? { ...s, url: e.target.value }
                                    : s
                                ),
                              }
                            : l
                        )
                      )
                    }
                    placeholder="https://..."
                    className="flex-1 h-8 rounded-lg bg-white/8 border border-white/10 px-2.5 text-xs text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setLinks((prev) =>
                        prev.map((l) =>
                          l.id === link.id
                            ? {
                                ...l,
                                subLinks: (l.subLinks ?? []).filter(
                                  (s) => s.id !== sub.id
                                ),
                              }
                            : l
                        )
                      )
                    }
                    aria-label="Hapus pilihan pop-up"
                    className="w-8 h-8 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] flex flex-col bg-slate-950/95 text-slate-100 border border-white/15 rounded-3xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Admin Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-white/10 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white">
              Admin Halaman Hotel
            </h2>
            <p className="text-xs text-slate-400">
              Atur tampilan awal, background video, menu link, dan pantau jumlah klik
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onLogout}
              title="Keluar Sesi Admin"
              className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Admin Panel"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-white/10 flex items-center gap-2 overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'home'
                ? 'bg-white text-slate-950'
                : 'bg-white/8 text-slate-300 hover:bg-white/15'
            }`}
          >
            <Film className="w-4 h-4" />
            Halaman Awal & Video
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('links')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'links'
                ? 'bg-white text-slate-950'
                : 'bg-white/8 text-slate-300 hover:bg-white/15'
            }`}
          >
            <Layers className="w-4 h-4" />
            Menu & Link ({links.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('social')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'social'
                ? 'bg-white text-slate-950'
                : 'bg-white/8 text-slate-300 hover:bg-white/15'
            }`}
          >
            <Globe className="w-4 h-4" />
            Logo Bawah ({socialLinks.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('media')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'media'
                ? 'bg-white text-slate-950'
                : 'bg-white/8 text-slate-300 hover:bg-white/15'
            }`}
          >
            <FolderOpen className="w-4 h-4" />
            Media Drive ({firebaseAssets.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('analytics');
              void fetchAdminState();
            }}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'analytics'
                ? 'bg-white text-slate-950'
                : 'bg-white/8 text-slate-300 hover:bg-white/15'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            Analitik Klik
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('passcode');
              setErrorMsg('');
            }}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'passcode'
                ? 'bg-white text-slate-950'
                : 'bg-white/8 text-slate-300 hover:bg-white/15'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            Rubah Sandi Admin
          </button>
        </div>

        {/* Google Drive (15 GB Free) & Firestore Connection Banners */}
        <div className="px-5 pt-3 space-y-2 shrink-0">
          {!user ? (
            <div className="px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-100 text-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Cloud className="w-4 h-4 text-amber-300 shrink-0" />
                <span>
                  Masuk dengan akun Google Admin (<strong>{BOOTSTRAPPED_ADMIN_EMAIL}</strong>) untuk menyimpan foto & video permanen di <strong>Google Drive (15 GB gratis)</strong> serta konfigurasi di Firestore.
                </span>
              </div>
              <GoogleSignInButton
                label="Sign in with Google"
                busy={authBusy}
                onClick={() => void signInWithGoogle()}
              />
            </div>
          ) : !isAdminVerified ? (
            <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-100 text-xs flex flex-wrap items-center justify-between gap-3">
              <span>
                Akun <strong>{user.email}</strong> tidak memiliki izin admin. Gunakan <strong>{BOOTSTRAPPED_ADMIN_EMAIL}</strong>.
              </span>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void signOutFirebase()}
                className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold text-xs shrink-0 cursor-pointer"
              >
                Ganti Akun Google
              </button>
            </div>
          ) : !hasDriveAccess ? (
            <div className="px-4 py-2.5 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-100 text-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Cloud className="w-4 h-4 text-sky-300 shrink-0" />
                <span>
                  Firestore terhubung (<strong>{user.email}</strong>). Hubungkan izin <strong>Google Drive</strong> pada sesi ini agar foto & video tersimpan permanen di kuota 15 GB gratis.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <GoogleSignInButton
                  label="Hubungkan Google Drive"
                  busy={authBusy}
                  onClick={() => void signInWithGoogle()}
                />
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void signOutFirebase()}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 font-medium cursor-pointer"
                >
                  Keluar
                </button>
              </div>
            </div>
          ) : (
            <div className="px-4 py-2 rounded-xl bg-emerald-500/12 border border-emerald-400/25 text-emerald-100 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Cloud className="w-4 h-4 text-emerald-300 shrink-0" />
                <span className="truncate">
                  Google Drive (15 GB Gratis) & Firestore Terhubung: <strong>{user.email}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {profile && background && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void persistConfig(
                        profile,
                        background,
                        sections,
                        links,
                        'Semua konfigurasi disinkronkan ke Firestore!'
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-emerald-400/20 hover:bg-emerald-400/30 text-emerald-100 font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Sinkronkan
                  </button>
                )}
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void signOutFirebase()}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 font-medium cursor-pointer"
                >
                  Putus Google
                </button>
              </div>
            </div>
          )}

          {authError && (
            <div className="px-4 py-2.5 rounded-xl bg-rose-500/20 border border-rose-400/30 text-rose-200 text-xs font-medium">
              {authError}
            </div>
          )}

          {driveNotice && (
            <div className="px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-100 text-xs flex items-start justify-between gap-3">
              <p>{driveNotice}</p>
              <button
                type="button"
                onClick={() => setDriveNotice('')}
                aria-label="Tutup pemberitahuan Google Drive"
                className="text-amber-200 hover:text-white shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {toast && (
            <div className="px-4 py-2.5 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-xs font-medium flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{toast}</span>
            </div>
          )}
          {errorMsg && (
            <div className="px-4 py-2.5 rounded-xl bg-rose-500/20 border border-rose-400/30 text-rose-200 text-xs font-medium">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {loading || !profile || !background ? (
            <div className="py-16 text-center text-sm text-slate-400">
              Memuat konfigurasi hotel...
            </div>
          ) : (
            <>
              {/* TAB 1: HOME PROFILE & VIDEO BACKGROUND */}
              {activeTab === 'home' && (
                <div className="space-y-6">
                  {/* Video & Image Background Card */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-white">
                          Background Halaman Awal
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Gunakan foto atau unggah video MP4/WebM sebagai latar belakang bergerak.
                        </p>
                      </div>
                      <div className="flex items-center p-1 rounded-xl bg-slate-900 border border-white/10">
                        <button
                          type="button"
                          onClick={() =>
                            setBackground({ ...background, mode: 'image' })
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                            background.mode === 'image'
                              ? 'bg-white text-slate-950'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          Gambar
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setBackground({ ...background, mode: 'video' })
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                            background.mode === 'video'
                              ? 'bg-white text-slate-950'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          <Film className="w-3.5 h-3.5" />
                          Video
                        </button>
                      </div>
                    </div>

                    {/* Video Upload Box */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2.5">
                        <label className="block text-xs font-semibold text-slate-300">
                          Upload Video Background (MP4 / WebM / MOV, max 80MB)
                        </label>
                        <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border border-dashed border-white/25 bg-white/[0.03] hover:bg-white/[0.07] transition-colors cursor-pointer text-center">
                          <Upload className="w-5 h-5 text-sky-300" />
                          <span className="text-xs font-medium text-white">
                            {videoUploading
                              ? `Mengunggah Video... ${videoProgress}%`
                              : 'Pilih File Video dari Perangkat'}
                          </span>
                          <input
                            type="file"
                            accept="video/mp4,video/webm,video/quicktime,video/x-m4v,.mp4,.webm,.mov,.m4v"
                            onChange={(e) => void handleVideoUpload(e)}
                            disabled={videoUploading}
                            className="hidden"
                          />
                        </label>

                        {videoUploading && (
                          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full bg-sky-400 transition-all duration-150"
                              style={{ width: `${videoProgress}%` }}
                            />
                          </div>
                        )}

                        {background.videoUrl && (
                          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/8 text-xs">
                            <span className="truncate text-emerald-300">
                              Video aktif: {background.videoUrl.split('/').pop()}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setBackground({
                                  ...background,
                                  videoUrl: '',
                                  mode: 'image',
                                })
                              }
                              className="text-rose-300 hover:text-rose-200 font-medium shrink-0 cursor-pointer"
                            >
                              Hapus
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Preview & Image Upload */}
                      <div className="space-y-2.5">
                        <label className="block text-xs font-semibold text-slate-300">
                          Pratinjau Background Saat Ini
                        </label>
                        <div className="relative h-32 rounded-xl overflow-hidden border border-white/15 bg-slate-900">
                          {background.mode === 'video' && background.videoUrl ? (
                            <video
                              src={background.videoUrl}
                              autoPlay
                              loop
                              muted
                              playsInline
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <img
                              key={background.imageUrl}
                              src={background.imageUrl}
                              alt="Preview background"
                              onError={(ev) => {
                                ev.currentTarget.src =
                                  '/src/assets/images/hotel_aerial_bg_1795870209729.jpg';
                              }}
                              className="w-full h-full object-cover"
                            />
                          )}
                          <div
                            className="absolute inset-0 bg-slate-950"
                            style={{ opacity: background.overlayOpacity / 100 }}
                          />
                          <div className="absolute bottom-2 left-2.5 text-[11px] font-medium text-white/90">
                            Mode: {background.mode === 'video' ? 'Video Looping' : 'Foto Latar'}
                          </div>
                        </div>

                        <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white cursor-pointer transition-colors">
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>
                            {imageUploading ? 'Mengunggah...' : 'Ganti Foto Latar'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => void handleImageUpload(e, 'bgImage')}
                            disabled={imageUploading}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>

                    {/* Blur & Overlay Sliders */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/10">
                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-slate-300">Tingkat Blur Background</span>
                          <span className="font-mono-tabular text-white">
                            {background.blurAmount}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={20}
                          value={background.blurAmount}
                          onChange={(e) =>
                            setBackground({
                              ...background,
                              blurAmount: Number(e.target.value),
                            })
                          }
                          className="w-full accent-sky-400"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-slate-300">Gelap Overlay (Kontras Teks)</span>
                          <span className="font-mono-tabular text-white">
                            {background.overlayOpacity}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={15}
                          max={80}
                          value={background.overlayOpacity}
                          onChange={(e) =>
                            setBackground({
                              ...background,
                              overlayOpacity: Number(e.target.value),
                            })
                          }
                          className="w-full accent-sky-400"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Hotel Identity Fields */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-4">
                    <h3 className="text-sm font-bold text-white">
                      Identitas & Teks Halaman Awal
                    </h3>

                    <div className="flex items-center gap-4">
                      <img
                        key={profile.avatarUrl}
                        src={profile.avatarUrl}
                        alt="Avatar Hotel"
                        onError={(ev) => {
                          ev.currentTarget.src =
                            '/src/assets/images/hotel_avatar_crest_1795870209625.jpg';
                        }}
                        className="w-16 h-16 rounded-full object-cover border border-white/25 shrink-0"
                      />
                      <label className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer transition-colors">
                        {imageUploading
                          ? 'Mengunggah...'
                          : 'Ganti Logo / Foto Profil Hotel'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleImageUpload(e, 'avatar')}
                          disabled={imageUploading}
                          className="hidden"
                        />
                      </label>
                    </div>

                    {/* Title Display Mode: Text vs Image Logo */}
                    <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-white">
                            Tampilan Judul / Nama Hotel
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Pilih teks biasa atau unggah gambar logo tulisan (PNG transparan disarankan).
                          </p>
                        </div>
                        <div className="flex items-center p-1 rounded-xl bg-slate-900 border border-white/10">
                          <button
                            type="button"
                            onClick={() =>
                              setProfile({ ...profile, headerMode: 'text' })
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                              profile.headerMode !== 'image'
                                ? 'bg-white text-slate-950'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            Teks
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setProfile({ ...profile, headerMode: 'image' })
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                              profile.headerMode === 'image'
                                ? 'bg-white text-slate-950'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            Gambar Logo
                          </button>
                        </div>
                      </div>

                      {profile.headerMode === 'image' ? (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                              <Upload className="w-3.5 h-3.5" />
                              <span>
                                {imageUploading
                                  ? 'Mengunggah...'
                                  : 'Upload Gambar Judul / Wordmark'}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => void handleImageUpload(e, 'brandLogo')}
                                disabled={imageUploading}
                                className="hidden"
                              />
                            </label>
                            {profile.brandLogoUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setProfile({
                                    ...profile,
                                    brandLogoUrl: '',
                                    headerMode: 'text',
                                  })
                                }
                                className="text-xs text-rose-300 hover:text-rose-200 font-medium cursor-pointer"
                              >
                                Hapus Gambar Logo
                              </button>
                            )}
                          </div>

                          {profile.brandLogoUrl ? (
                            <div className="p-4 rounded-xl bg-slate-900/90 border border-white/10 flex items-center justify-center">
                              <img
                                key={profile.brandLogoUrl}
                                src={profile.brandLogoUrl}
                                alt={`${profile.brandPrimary} ${profile.brandSecondary}`}
                                className="max-h-16 w-auto object-contain"
                              />
                            </div>
                          ) : (
                            <p className="text-xs text-amber-300/90">
                              Unggah gambar logo tulisan terlebih dahulu sebelum menyimpan mode Gambar Logo.
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs text-slate-300 mb-1">
                              Nama Utama (Tebal)
                            </label>
                            <input
                              type="text"
                              value={profile.brandPrimary}
                              onChange={(e) =>
                                setProfile({ ...profile, brandPrimary: e.target.value })
                              }
                              className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-slate-300 mb-1">
                              Nama Lanjutan (Tipis)
                            </label>
                            <input
                              type="text"
                              value={profile.brandSecondary}
                              onChange={(e) =>
                                setProfile({ ...profile, brandSecondary: e.target.value })
                              }
                              className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs text-slate-300 mb-1">
                        Lokasi / Subjudul
                      </label>
                      <input
                        type="text"
                        value={profile.subtitle}
                        onChange={(e) =>
                          setProfile({ ...profile, subtitle: e.target.value })
                        }
                        className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-slate-300 mb-1">
                        Tagline / Deskripsi Singkat
                      </label>
                      <textarea
                        rows={2}
                        value={profile.tagline}
                        onChange={(e) =>
                          setProfile({ ...profile, tagline: e.target.value })
                        }
                        className="w-full rounded-xl bg-white/10 border border-white/15 p-3 text-sm text-white resize-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">
                          Alamat Hotel
                        </label>
                        <input
                          type="text"
                          value={profile.hotelAddress}
                          onChange={(e) =>
                            setProfile({ ...profile, hotelAddress: e.target.value })
                          }
                          className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">
                          Telepon / WhatsApp
                        </label>
                        <input
                          type="text"
                          value={profile.hotelPhone}
                          onChange={(e) =>
                            setProfile({ ...profile, hotelPhone: e.target.value })
                          }
                          className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">
                          Email Resmi
                        </label>
                        <input
                          type="email"
                          value={profile.hotelEmail}
                          onChange={(e) =>
                            setProfile({ ...profile, hotelEmail: e.target.value })
                          }
                          className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-xs text-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void persistConfig(profile, background, sections, links)
                      }
                      className="h-11 px-6 rounded-xl bg-white text-slate-950 font-semibold text-sm hover:bg-slate-100 disabled:opacity-60 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      {saving ? 'Menyimpan...' : 'Simpan Halaman Awal'}
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: MENU & LINKS */}
              {activeTab === 'links' && (
                <div className="space-y-6">
                  {/* Add Section */}
                  <form
                    onSubmit={handleAddSection}
                    className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
                  >
                    <div className="flex-1">
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Tambah Kategori Menu Baru (Opsional, boleh dikosongkan)
                      </label>
                      <input
                        type="text"
                        value={newSectionTitle}
                        onChange={(e) => setNewSectionTitle(e.target.value)}
                        placeholder="Contoh: Meeting & Wedding (kosongkan jika tanpa judul)"
                        className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      className="h-10 px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Tambah Kategori
                    </button>
                  </form>

                  {/* Add Link Form */}
                  <form
                    onSubmit={handleAddLink}
                    className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3"
                  >
                    <h3 className="text-sm font-bold text-white">
                      Tambah Tombol Menu Baru
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">
                          Kategori (Opsional)
                        </label>
                        <select
                          value={newLinkSectionId}
                          onChange={(e) => setNewLinkSectionId(e.target.value)}
                          className="w-full h-10 rounded-xl bg-slate-900 border border-white/15 px-3 text-sm text-white"
                        >
                          <option value="sec-uncategorized">
                            Tanpa Kategori (Paling Atas)
                          </option>
                          {[...sections]
                            .sort((a, b) => a.order - b.order)
                            .map((s, sIdx) => (
                              <option key={s.id} value={s.id}>
                                {s.title.trim()
                                  ? s.title
                                  : `(Tanpa Judul Kategori #${sIdx + 1})`}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">
                          Judul Tombol
                        </label>
                        <input
                          type="text"
                          required
                          value={newLinkTitle}
                          onChange={(e) => setNewLinkTitle(e.target.value)}
                          placeholder="Contoh: Promo Akhir Pekan 30%"
                          className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">
                          URL Tujuan (https://..., mailto:..., tel:..., atau #info)
                        </label>
                        <input
                          type="text"
                          value={newLinkUrl}
                          onChange={(e) => setNewLinkUrl(e.target.value)}
                          placeholder="https://booking.hotel.com"
                          className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">
                          Deskripsi Singkat (Opsional)
                        </label>
                        <input
                          type="text"
                          value={newLinkDesc}
                          onChange={(e) => setNewLinkDesc(e.target.value)}
                          placeholder="Keterangan singkat saat detail dibuka"
                          className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {newLinkThumb ? (
                        <img
                          src={newLinkThumb}
                          alt="Thumbnail terpilih"
                          className="w-10 h-10 rounded-full object-cover border border-white/25"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
                          <Building2 className="w-4 h-4 text-white/80" />
                        </div>
                      )}
                      <select
                        value={newLinkThumb}
                        onChange={(e) => setNewLinkThumb(e.target.value)}
                        className="h-9 rounded-xl bg-slate-900 border border-white/15 px-3 text-xs text-white"
                      >
                        <option value="">Tanpa Foto (Ikon Default)</option>
                        {PRESET_IMAGES.map((p) => (
                          <option key={p.url} value={p.url}>
                            Preset: {p.label}
                          </option>
                        ))}
                      </select>
                      <label className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{imageUploading ? 'Mengunggah...' : 'Upload Ikon'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleImageUpload(e, 'newLinkThumb')}
                          disabled={imageUploading}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="submit"
                        className="ml-auto h-10 px-5 rounded-xl bg-white text-slate-950 font-semibold text-xs hover:bg-slate-100 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        Tambah Menu
                      </button>
                    </div>
                  </form>

                  {/* Sections & Links List (Uncategorized always at top) */}
                  <div className="space-y-4">
                    {(() => {
                      const orderedSections = [...sections].sort(
                        (a, b) => a.order - b.order
                      );
                      const sectionIdSet = new Set(orderedSections.map((s) => s.id));
                      const uncategorizedLinks = links
                        .filter((l) => !sectionIdSet.has(l.sectionId))
                        .sort((a, b) => a.order - b.order);

                      return (
                        <>
                          {uncategorizedLinks.length > 0 && (
                            <div className="p-4 rounded-2xl bg-white/[0.04] border border-sky-400/25 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <h4 className="text-sm font-bold text-white">
                                      Menu Tanpa Kategori
                                    </h4>
                                    <span className="px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/30 text-[10px] font-semibold text-sky-200">
                                      Paling Atas
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-400 mt-0.5">
                                    Selalu tampil paling atas di halaman utama tanpa judul kategori.
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() =>
                                    void persistConfig(
                                      profile,
                                      background,
                                      orderedSections,
                                      links,
                                      'Menu tanpa kategori disimpan.'
                                    )
                                  }
                                  className="h-9 px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Save className="w-3.5 h-3.5" />
                                  Simpan
                                </button>
                              </div>

                              <div className="space-y-2.5">
                                {uncategorizedLinks.map((link, idx) =>
                                  renderLinkItemCard(
                                    link,
                                    idx,
                                    uncategorizedLinks.length
                                  )
                                )}
                              </div>
                            </div>
                          )}

                          {orderedSections.map((section, secIdx) => {
                            const sectionLinks = links
                              .filter((l) => l.sectionId === section.id)
                              .sort((a, b) => a.order - b.order);

                            return (
                              <div
                                key={section.id}
                                className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="relative flex-1 min-w-[200px]">
                                    <Pencil
                                      className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                                      aria-hidden="true"
                                    />
                                    <input
                                      type="text"
                                      aria-label={`Edit nama kategori ${section.title || '(Tanpa Judul)'}`}
                                      value={section.title}
                                      onChange={(e) =>
                                        setSections((prev) =>
                                          prev.map((s) =>
                                            s.id === section.id
                                              ? { ...s, title: e.target.value }
                                              : s
                                          )
                                        )
                                      }
                                      placeholder="Kosongkan jika tidak ingin menampilkan judul kategori..."
                                      className="w-full h-10 rounded-xl bg-white/8 border border-white/15 focus:border-sky-400 pl-9 pr-3 text-sm font-bold text-white placeholder:font-normal placeholder:text-slate-400 focus:outline-none transition-colors"
                                    />
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      disabled={secIdx === 0}
                                      onClick={() => moveSection(section.id, -1)}
                                      aria-label="Geser kategori ke atas"
                                      title="Geser kategori ke atas"
                                      className="w-9 h-9 rounded-xl bg-white/8 hover:bg-white/15 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={secIdx === orderedSections.length - 1}
                                      onClick={() => moveSection(section.id, 1)}
                                      aria-label="Geser kategori ke bawah"
                                      title="Geser kategori ke bawah"
                                      className="w-9 h-9 rounded-xl bg-white/8 hover:bg-white/15 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={saving}
                                      onClick={() =>
                                        void persistConfig(
                                          profile,
                                          background,
                                          orderedSections,
                                          links,
                                          section.title.trim()
                                            ? `Kategori "${section.title}" disimpan.`
                                            : 'Kategori tanpa judul disimpan.'
                                        )
                                      }
                                      className="h-9 px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <Save className="w-3.5 h-3.5" />
                                      Simpan
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteSection(section.id)}
                                      className="h-9 px-2.5 rounded-xl text-xs text-rose-300 hover:text-rose-200 bg-rose-500/10 hover:bg-rose-500/20 cursor-pointer"
                                    >
                                      Hapus
                                    </button>
                                  </div>
                                </div>

                                {sectionLinks.length === 0 ? (
                                  <p className="text-xs text-slate-400 py-2">
                                    Belum ada tombol di kategori ini.
                                  </p>
                                ) : (
                                  <div className="space-y-2.5">
                                    {sectionLinks.map((link, idx) =>
                                      renderLinkItemCard(
                                        link,
                                        idx,
                                        sectionLinks.length
                                      )
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </>
                      );
                    })()}
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void persistConfig(profile, background, sections, links)
                      }
                      className="h-11 px-6 rounded-xl bg-white text-slate-950 font-semibold text-sm hover:bg-slate-100 disabled:opacity-60 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      {saving ? 'Menyimpan...' : 'Simpan Susunan Menu'}
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 3: BOTTOM SOCIAL / CUSTOM LOGOS */}
              {activeTab === 'social' && (
                <div className="space-y-6">
                  <form
                    onSubmit={handleAddSocialLogo}
                    className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-4"
                  >
                    <div>
                      <h3 className="text-sm font-bold text-white">
                        Tambah Logo Bawah Baru
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Unggah gambar logo Anda sendiri (PNG transparan disarankan) atau pilih ikon bawaan, lalu atur link tujuannya.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">
                          Nama / Label Logo
                        </label>
                        <input
                          type="text"
                          required
                          value={newSocialLabel}
                          onChange={(e) => setNewSocialLabel(e.target.value)}
                          placeholder="Contoh: WhatsApp / Instagram"
                          className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">
                          Link Tujuan (https://..., mailto:..., tel:...)
                        </label>
                        <input
                          type="text"
                          required
                          value={newSocialUrl}
                          onChange={(e) => setNewSocialUrl(e.target.value)}
                          placeholder="https://wa.me/628123456789"
                          className="w-full h-10 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-slate-900 border border-white/15 flex items-center justify-center shrink-0">
                        {newSocialIconUrl ? (
                          <img
                            src={newSocialIconUrl}
                            alt="Preview logo"
                            className="w-7 h-7 object-contain"
                          />
                        ) : (
                          <SocialPresetSvg
                            preset={newSocialPreset}
                            className="w-6 h-6 text-white"
                          />
                        )}
                      </div>

                      <select
                        value={newSocialIconUrl ? 'custom' : newSocialPreset}
                        onChange={(e) => {
                          const val = e.target.value as SocialPresetIcon;
                          setNewSocialPreset(val);
                          if (val !== 'custom') setNewSocialIconUrl('');
                        }}
                        className="h-9 rounded-xl bg-slate-900 border border-white/15 px-3 text-xs text-white"
                      >
                        <option value="whatsapp">Ikon: WhatsApp</option>
                        <option value="tiktok">Ikon: TikTok</option>
                        <option value="facebook">Ikon: Facebook</option>
                        <option value="instagram">Ikon: Instagram</option>
                        <option value="email">Ikon: Email</option>
                        <option value="website">Ikon: Website</option>
                        <option value="phone">Ikon: Telepon</option>
                        {newSocialIconUrl && (
                          <option value="custom">Logo Upload Sendiri</option>
                        )}
                      </select>

                      <label className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {imageUploading ? 'Mengunggah...' : 'Upload Logo Sendiri'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleImageUpload(e, 'newSocialIcon')}
                          disabled={imageUploading}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="submit"
                        className="ml-auto h-10 px-5 rounded-xl bg-white text-slate-950 font-semibold text-xs hover:bg-slate-100 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        Tambah Logo
                      </button>
                    </div>
                  </form>

                  {/* List of Bottom Logos */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
                    <h3 className="text-sm font-bold text-white">
                      Daftar Logo di Bagian Bawah
                    </h3>

                    {socialLinks.length === 0 ? (
                      <p className="text-xs text-slate-400 py-3">
                        Belum ada logo di bagian bawah.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {socialLinks.map((item, idx) => (
                          <div
                            key={item.id}
                            className="p-3 rounded-xl bg-slate-900/80 border border-white/10 flex flex-col sm:flex-row sm:items-center gap-3"
                          >
                            <div className="flex items-center gap-2.5 shrink-0">
                              <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center">
                                {item.iconUrl ? (
                                  <img
                                    src={item.iconUrl}
                                    alt={item.label}
                                    className="w-7 h-7 object-contain"
                                  />
                                ) : (
                                  <SocialPresetSvg
                                    preset={item.presetIcon}
                                    className="w-6 h-6 text-white"
                                  />
                                )}
                              </div>

                              <label className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer">
                                <Upload className="w-3.5 h-3.5" />
                                <span>Upload Logo</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={(e) =>
                                    void handleImageUpload(e, `social:${item.id}`)
                                  }
                                  disabled={imageUploading}
                                  className="hidden"
                                />
                              </label>
                            </div>

                            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={item.label}
                                onChange={(e) =>
                                  setSocialLinks((prev) =>
                                    prev.map((s) =>
                                      s.id === item.id
                                        ? { ...s, label: e.target.value }
                                        : s
                                    )
                                  )
                                }
                                placeholder="Label"
                                className="h-9 rounded-lg bg-white/8 border border-white/10 px-2.5 text-xs font-semibold text-white"
                              />
                              <input
                                type="text"
                                value={item.url}
                                onChange={(e) =>
                                  setSocialLinks((prev) =>
                                    prev.map((s) =>
                                      s.id === item.id
                                        ? { ...s, url: e.target.value }
                                        : s
                                    )
                                  )
                                }
                                placeholder="https://..."
                                className="h-9 rounded-lg bg-white/8 border border-white/10 px-2.5 text-xs text-slate-200"
                              />
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveSocialLogo(item.id, -1)}
                                aria-label="Geser ke kiri"
                                className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === socialLinks.length - 1}
                                onClick={() => moveSocialLogo(item.id, 1)}
                                aria-label="Geser ke kanan"
                                className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setSocialLinks((prev) =>
                                    prev.map((s) =>
                                      s.id === item.id
                                        ? { ...s, active: !s.active }
                                        : s
                                    )
                                  )
                                }
                                title={item.active ? 'Tampil' : 'Disembunyikan'}
                                className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                                  item.active
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-white/8 text-slate-400'
                                }`}
                              >
                                {item.active ? (
                                  <Eye className="w-3.5 h-3.5" />
                                ) : (
                                  <EyeOff className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setSocialLinks((prev) =>
                                    prev.filter((s) => s.id !== item.id)
                                  )
                                }
                                aria-label="Hapus logo"
                                className="w-8 h-8 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void persistConfig(
                          profile,
                          background,
                          sections,
                          links,
                          'Logo bawah berhasil disimpan.',
                          socialLinks
                        )
                      }
                      className="h-11 px-6 rounded-xl bg-white text-slate-950 font-semibold text-sm hover:bg-slate-100 disabled:opacity-60 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      {saving ? 'Menyimpan...' : 'Simpan Logo Bawah'}
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 4: GOOGLE DRIVE & FIRESTORE MEDIA GALLERY */}
              {activeTab === 'media' && (
                <div className="space-y-6">
                  <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-white">
                          Penyimpanan Media Google Drive (15 GB Gratis)
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Seluruh foto dan video latar MP4/WebM yang diunggah disimpan permanen di folder <strong>Qin Hotel Media</strong> pada Google Drive Anda dan dicatat di Firestore agar tidak hilang.
                        </p>
                      </div>
                      {user && isAdminVerified && (
                        <button
                          type="button"
                          onClick={() => void refreshFirebaseMediaAssets()}
                          disabled={mediaLoading}
                          className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Muat Ulang
                        </button>
                      )}
                    </div>

                    {!user || !isAdminVerified ? (
                      <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/25 text-xs text-amber-100 space-y-2">
                        <p>
                          Masuk dengan akun Google Admin (<strong>{BOOTSTRAPPED_ADMIN_EMAIL}</strong>) pada banner di atas untuk melihat dan mengelola galeri media Google Drive.
                        </p>
                      </div>
                    ) : (
                      <>
                        {/* Register External Permanent Media URL into Firestore */}
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const cleanUrl = externalMediaUrl.trim();
                            if (!cleanUrl || !cleanUrl.startsWith('https://')) {
                              setErrorMsg('Masukkan URL media HTTPS yang valid (https://...).');
                              return;
                            }
                            setErrorMsg('');
                            try {
                              const saved = await recordExternalMediaAssetInFirestore(
                                {
                                  name:
                                    externalMediaName.trim() ||
                                    cleanUrl.split('/').pop() ||
                                    'Media Eksternal',
                                  kind: externalMediaKind,
                                  url: cleanUrl,
                                  target: 'manual',
                                },
                                user
                              );
                              setFirebaseAssets((prev) => [saved, ...prev]);
                              setExternalMediaName('');
                              setExternalMediaUrl('');
                              showToast('URL media permanen berhasil disimpan ke katalog!');
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : 'Gagal menyimpan URL media.'
                              );
                            }
                          }}
                          className="p-3.5 rounded-xl bg-slate-900/70 border border-white/10 space-y-3"
                        >
                          <p className="text-xs font-semibold text-white">
                            Simpan URL Media Eksternal (Opsional)
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <input
                              type="text"
                              value={externalMediaName}
                              onChange={(e) => setExternalMediaName(e.target.value)}
                              placeholder="Nama media (mis. Logo Qin)"
                              className="h-9 rounded-lg bg-white/8 border border-white/10 px-3 text-xs text-white"
                            />
                            <input
                              type="url"
                              required
                              value={externalMediaUrl}
                              onChange={(e) => setExternalMediaUrl(e.target.value)}
                              placeholder="https://..."
                              className="h-9 rounded-lg bg-white/8 border border-white/10 px-3 text-xs text-white"
                            />
                            <div className="flex items-center gap-2">
                              <select
                                value={externalMediaKind}
                                onChange={(e) =>
                                  setExternalMediaKind(
                                    e.target.value === 'video' ? 'video' : 'image'
                                  )
                                }
                                className="h-9 rounded-lg bg-slate-950 border border-white/15 px-2.5 text-xs text-white"
                              >
                                <option value="image">Gambar</option>
                                <option value="video">Video</option>
                              </select>
                              <button
                                type="submit"
                                className="flex-1 h-9 px-3 rounded-lg bg-white text-slate-950 font-semibold text-xs hover:bg-slate-100 cursor-pointer"
                              >
                                Simpan URL
                              </button>
                            </div>
                          </div>
                        </form>

                        {mediaLoading ? (
                          <div className="py-8 text-center text-xs text-slate-400">
                            Memuat daftar media tersimpan...
                          </div>
                        ) : firebaseAssets.length === 0 ? (
                          <div className="py-8 text-center text-xs text-slate-400">
                            Belum ada media yang tercatat. Hubungkan Google Drive di banner atas lalu unggah foto atau video di tab Halaman Awal, Menu, atau Logo Bawah.
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {firebaseAssets.map((asset) => {
                              const isDriveAsset = asset.storagePath?.startsWith('gdrive:');
                              return (
                                <div
                                  key={asset.id}
                                  className="p-3 rounded-xl bg-slate-900/80 border border-white/10 space-y-2.5"
                                >
                                  <div className="flex items-center gap-3">
                                    <div className="w-14 h-14 rounded-lg overflow-hidden bg-slate-950 border border-white/15 shrink-0 flex items-center justify-center">
                                      {asset.kind === 'video' ? (
                                        <video
                                          src={asset.url}
                                          muted
                                          playsInline
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <img
                                          src={asset.url}
                                          alt={asset.name}
                                          className="w-full h-full object-cover"
                                        />
                                      )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-semibold text-white truncate">
                                        {asset.name}
                                      </p>
                                      <p className="text-[11px] text-slate-400">
                                        {asset.kind === 'video' ? 'Video' : 'Gambar'}
                                        {asset.sizeBytes > 0
                                          ? ` · ${(asset.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
                                          : ''}
                                        {isDriveAsset ? ' · Google Drive' : ''}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {asset.kind === 'image' ? (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void applyUploadedImageUrl(asset.url, 'avatar')
                                          }
                                          className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-white cursor-pointer"
                                        >
                                          Jadi Profil
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void applyUploadedImageUrl(asset.url, 'brandLogo')
                                          }
                                          className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-white cursor-pointer"
                                        >
                                          Jadi Logo Judul
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void applyUploadedImageUrl(asset.url, 'bgImage')
                                          }
                                          className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-white cursor-pointer"
                                        >
                                          Jadi Background
                                        </button>
                                      </>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextBg: BackgroundSettings = {
                                            ...background,
                                            videoUrl: asset.url,
                                            mode: 'video',
                                          };
                                          setBackground(nextBg);
                                          void persistConfig(
                                            profile,
                                            nextBg,
                                            sections,
                                            links,
                                            'Video background diterapkan!'
                                          );
                                        }}
                                        className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-white cursor-pointer"
                                      >
                                        Pakai Video Background
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await navigator.clipboard.writeText(asset.url);
                                          setCopiedAssetId(asset.id);
                                          setTimeout(() => setCopiedAssetId(null), 2000);
                                        } catch {
                                          // ignore
                                        }
                                      }}
                                      className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      {copiedAssetId === asset.id ? (
                                        <Check className="w-3 h-3 text-emerald-300" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                      {copiedAssetId === asset.id ? 'Tersalin' : 'Salin URL'}
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setPendingDeleteAsset(asset)}
                                      aria-label={`Hapus media ${asset.name}`}
                                      className="ml-auto w-7 h-7 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 5: CLICK ANALYTICS */}
              {activeTab === 'analytics' && (
                <div className="space-y-6">
                  {/* Top KPI Summary */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                      <p className="text-xs text-slate-400">Total Kunjungan Halaman</p>
                      <p className="text-2xl font-bold font-mono-tabular text-white mt-1">
                        {pageViews.toLocaleString('id-ID')}
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                      <p className="text-xs text-slate-400">Total Klik Semua Tombol</p>
                      <p className="text-2xl font-bold font-mono-tabular text-sky-300 mt-1">
                        {totalClicks.toLocaleString('id-ID')}
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                      <p className="text-xs text-slate-400">Rasio Klik (CTR)</p>
                      <p className="text-2xl font-bold font-mono-tabular text-emerald-300 mt-1">
                        {ctrPercent}%
                      </p>
                    </div>
                  </div>

                  {/* Per-Button Click Breakdown */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-white">
                          Jumlah Klik Setiap Tombol Menu
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Diurutkan dari tombol yang paling banyak diklik pengunjung
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleResetAnalytics()}
                        className="h-9 px-3 rounded-xl bg-white/10 hover:bg-rose-500/20 hover:text-rose-200 text-xs font-medium text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset Angka
                      </button>
                    </div>

                    <div className="space-y-3">
                      {sortedLinksByClicks.map((item) => {
                        const secTitle =
                          sections.find((s) => s.id === item.sectionId)?.title?.trim() ||
                          'Tanpa Kategori';
                        const share =
                          totalClicks > 0
                            ? Math.round((item.clicks / totalClicks) * 100)
                            : 0;
                        const barWidth = Math.round((item.clicks / maxClicks) * 100);

                        return (
                          <div key={item.id} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-3 text-xs">
                              <div className="flex items-center gap-2.5 min-w-0">
                                {item.thumbnailUrl ? (
                                  <img
                                    src={item.thumbnailUrl}
                                    alt={item.title}
                                    className="w-7 h-7 rounded-full object-cover border border-white/15 shrink-0"
                                  />
                                ) : (
                                  <div className="w-7 h-7 rounded-full bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                                    <Building2 className="w-3.5 h-3.5 text-white/80" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="font-semibold text-white truncate">
                                    {item.title}
                                  </p>
                                  <p className="text-[11px] text-slate-400">
                                    {secTitle}
                                    {item.lastClickedAt &&
                                      ` · Terakhir diklik ${new Date(
                                        item.lastClickedAt
                                      ).toLocaleString('id-ID', {
                                        dateStyle: 'short',
                                        timeStyle: 'short',
                                      })}`}
                                  </p>
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="font-mono-tabular font-bold text-sm text-white">
                                  {item.clicks}
                                </span>
                                <span className="text-[11px] text-slate-400 ml-1.5 font-mono-tabular">
                                  ({share}%)
                                </span>
                              </div>
                            </div>
                            <div className="w-full h-2 rounded-full bg-white/8 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-sky-400/90 transition-all duration-300"
                                style={{ width: `${item.clicks > 0 ? Math.max(4, barWidth) : 0}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Bottom Social Logos Click Summary */}
                  {socialLinks.length > 0 && (
                    <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                      <h3 className="text-sm font-bold text-white">
                        Klik Logo Bagian Bawah
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {socialLinks.map((item) => (
                          <div
                            key={item.id}
                            className="p-3 rounded-xl bg-slate-900/70 border border-white/10 flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {item.iconUrl ? (
                                <img
                                  src={item.iconUrl}
                                  alt={item.label}
                                  className="w-5 h-5 object-contain shrink-0"
                                />
                              ) : (
                                <SocialPresetSvg
                                  preset={item.presetIcon}
                                  className="w-4 h-4 text-slate-200 shrink-0"
                                />
                              )}
                              <span className="text-xs font-medium text-slate-200 truncate">
                                {item.label}
                              </span>
                            </div>
                            <span className="font-mono-tabular text-sm font-bold text-white shrink-0">
                              {item.clicks}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Subscribers List */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-white">
                        Daftar Email Subscribe ({subscribers.length})
                      </h3>
                    </div>
                    {subscribers.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Belum ada pengunjung yang berlangganan via tombol Subscribe.
                      </p>
                    ) : (
                      <div className="divide-y divide-white/10 max-h-40 overflow-y-auto">
                        {subscribers.map((sub) => (
                          <div
                            key={sub.id}
                            className="py-2 flex items-center justify-between text-xs"
                          >
                            <span className="text-slate-200">{sub.email}</span>
                            <span className="text-slate-400 font-mono-tabular">
                              {new Date(sub.createdAt).toLocaleDateString('id-ID')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                </div>
              )}

              {/* TAB 5: CHANGE ADMIN PASSCODE */}
              {activeTab === 'passcode' && (
                <div className="space-y-5">
                  <div className="p-4 sm:p-6 rounded-2xl bg-white/[0.04] border border-white/10 space-y-5">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/25 flex items-center justify-center shrink-0">
                        <ShieldCheck className="w-5 h-5 text-sky-300" />
                      </div>
                      <div>
                        <h3 className="text-sm sm:text-base font-bold text-white">
                          Rubah Sandi Admin
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                          Perbarui sandi (passcode) admin kapan saja. Sandi baru langsung aktif menggantikan sandi sebelumnya untuk login berikutnya.
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handleChangePasscode} className="space-y-4">
                      <div>
                        <label
                          htmlFor="current-admin-passcode"
                          className="block text-xs font-semibold text-slate-300 mb-1.5"
                        >
                          Sandi Admin Saat Ini
                        </label>
                        <div className="relative">
                          <input
                            id="current-admin-passcode"
                            type={showCurrentPasscode ? 'text' : 'password'}
                            required
                            disabled={passcodeSaving}
                            value={currentPasscode}
                            onChange={(e) => setCurrentPasscode(e.target.value)}
                            placeholder="Masukkan sandi saat ini..."
                            className="w-full h-11 rounded-xl bg-white/10 border border-white/15 pl-3.5 pr-11 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400 disabled:opacity-50"
                          />
                          <button
                            type="button"
                            onClick={() => setShowCurrentPasscode((v) => !v)}
                            aria-label={
                              showCurrentPasscode ? 'Sembunyikan sandi' : 'Tampilkan sandi'
                            }
                            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                          >
                            {showCurrentPasscode ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor="new-admin-passcode"
                            className="block text-xs font-semibold text-slate-300 mb-1.5"
                          >
                            Sandi Admin Baru
                          </label>
                          <div className="relative">
                            <input
                              id="new-admin-passcode"
                              type={showNewPasscode ? 'text' : 'password'}
                              required
                              minLength={3}
                              maxLength={64}
                              disabled={passcodeSaving}
                              value={newPasscode}
                              onChange={(e) => setNewPasscode(e.target.value)}
                              placeholder="Minimal 3 karakter..."
                              className="w-full h-11 rounded-xl bg-white/10 border border-white/15 pl-3.5 pr-11 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400 disabled:opacity-50"
                            />
                            <button
                              type="button"
                              onClick={() => setShowNewPasscode((v) => !v)}
                              aria-label={
                                showNewPasscode ? 'Sembunyikan sandi' : 'Tampilkan sandi'
                              }
                              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                            >
                              {showNewPasscode ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="confirm-admin-passcode"
                            className="block text-xs font-semibold text-slate-300 mb-1.5"
                          >
                            Konfirmasi Sandi Baru
                          </label>
                          <div className="relative">
                            <input
                              id="confirm-admin-passcode"
                              type={showConfirmPasscode ? 'text' : 'password'}
                              required
                              minLength={3}
                              maxLength={64}
                              disabled={passcodeSaving}
                              value={confirmPasscode}
                              onChange={(e) => setConfirmPasscode(e.target.value)}
                              placeholder="Ulangi sandi baru..."
                              className="w-full h-11 rounded-xl bg-white/10 border border-white/15 pl-3.5 pr-11 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400 disabled:opacity-50"
                            />
                            <button
                              type="button"
                              onClick={() => setShowConfirmPasscode((v) => !v)}
                              aria-label={
                                showConfirmPasscode ? 'Sembunyikan sandi' : 'Tampilkan sandi'
                              }
                              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                            >
                              {showConfirmPasscode ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                          {confirmPasscode && newPasscode !== confirmPasscode && (
                            <p className="text-[11px] text-rose-300 mt-1">
                              Konfirmasi sandi belum sama.
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="pt-2 flex items-center justify-between gap-3">
                        <p className="text-[11px] text-slate-400">
                          Gunakan kombinasi angka atau huruf agar lebih aman.
                        </p>
                        <button
                          type="submit"
                          disabled={passcodeSaving}
                          className="h-11 px-6 rounded-xl bg-white text-slate-950 font-semibold text-sm hover:bg-slate-100 disabled:opacity-50 flex items-center gap-2 shrink-0 transition-colors cursor-pointer"
                        >
                          <Save className="w-4 h-4" />
                          {passcodeSaving ? 'Menyimpan...' : 'Simpan Sandi Baru'}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Explicit Confirmation Dialog Before Deleting Media from Google Drive / Catalog */}
      {pendingDeleteAsset && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-media-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => {
            if (!deletingAsset) setPendingDeleteAsset(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-slate-900 border border-white/15 p-5 space-y-4 shadow-2xl text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-rose-300" />
              </div>
              <div className="min-w-0">
                <h3
                  id="confirm-delete-media-title"
                  className="text-sm font-bold text-white"
                >
                  {pendingDeleteAsset.storagePath?.startsWith('gdrive:')
                    ? 'Hapus Media dari Google Drive?'
                    : 'Hapus Media dari Katalog?'}
                </h3>
                <p className="text-xs text-slate-300 mt-1 break-words">
                  File: <strong>{pendingDeleteAsset.name}</strong>
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              {pendingDeleteAsset.storagePath?.startsWith('gdrive:')
                ? 'File ini akan dihapus secara permanen dari folder "Qin Hotel Media" di Google Drive Anda dan dari katalog media aplikasi. Tindakan ini tidak dapat dibatalkan.'
                : 'Entri media ini akan dihapus dari katalog media aplikasi. Tindakan ini tidak dapat dibatalkan.'}
            </p>

            {pendingDeleteAsset.storagePath?.startsWith('gdrive:') &&
              !driveAccessToken && (
                <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/30 text-xs text-amber-100 space-y-2">
                  <p>
                    Hubungkan izin Google Drive terlebih dahulu untuk menghapus file ini dari Google Drive Anda.
                  </p>
                  <GoogleSignInButton
                    label="Hubungkan Google Drive"
                    busy={authBusy}
                    onClick={() => void signInWithGoogle()}
                  />
                </div>
              )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingAsset}
                onClick={() => setPendingDeleteAsset(null)}
                className="h-9 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  deletingAsset ||
                  (Boolean(pendingDeleteAsset.storagePath?.startsWith('gdrive:')) &&
                    !driveAccessToken)
                }
                onClick={async () => {
                  const targetAsset = pendingDeleteAsset;
                  setDeletingAsset(true);
                  setErrorMsg('');
                  try {
                    await deleteMediaAssetFromFirebase(
                      targetAsset,
                      driveAccessToken
                    );
                    if (targetAsset.storagePath?.startsWith('gdrive:')) {
                      const fileId = targetAsset.storagePath.slice('gdrive:'.length);
                      void fetch(
                        `/api/admin/drive-cache/${encodeURIComponent(fileId)}`,
                        {
                          method: 'DELETE',
                          headers: { Authorization: `Bearer ${token}` },
                        }
                      ).catch(() => {});
                    }
                    setFirebaseAssets((prev) =>
                      prev.filter((a) => a.id !== targetAsset.id)
                    );
                    setPendingDeleteAsset(null);
                    showToast(
                      targetAsset.storagePath?.startsWith('gdrive:')
                        ? 'Media berhasil dihapus dari Google Drive & katalog.'
                        : 'Media dihapus dari katalog.'
                    );
                  } catch (err) {
                    const msg =
                      err instanceof Error ? err.message : 'Gagal menghapus media.';
                    if (
                      msg.includes('DRIVE_UNAUTHORIZED') ||
                      msg.includes('DRIVE_INSUFFICIENT_SCOPE')
                    ) {
                      clearDriveAccessToken();
                      setErrorMsg(
                        'Izin Google Drive belum lengkap atau berakhir. Klik Hubungkan Google Drive dan pastikan izin Google Drive dicentang.'
                      );
                    } else if (msg.includes('DRIVE_TOKEN_REQUIRED')) {
                      setErrorMsg(
                        'Hubungkan izin Google Drive terlebih dahulu untuk menghapus file dari Drive.'
                      );
                    } else {
                      setErrorMsg(msg);
                    }
                  } finally {
                    setDeletingAsset(false);
                  }
                }}
                className="h-9 px-4 rounded-xl bg-rose-500 hover:bg-rose-600 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                {deletingAsset ? 'Menghapus...' : 'Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
