import { useCallback, useEffect, useRef, useState } from 'react';
import { Info, Settings, Share, Volume2, VolumeX } from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AdminPasscodeModal } from './components/AdminPasscodeModal';
import { LinkButtonRow } from './components/LinkButtonRow';
import {
  HotelInfoModal,
  LinkDetailModal,
  ShareModal,
} from './components/PublicModals';
import { SocialLogoBar } from './components/SocialLogoBar';
import {
  loadPublicHubFromFirestore,
  trackLinkClickInFirestore,
  trackPageViewInFirestore,
  trackSocialClickInFirestore,
} from './lib/firebaseHub';
import type { HotelLinkItem, PublicHubData, SocialLogoItem } from './types';
import { getWhatsAppHref } from './utils/url';

const FALLBACK_BG_IMAGE = '/src/assets/images/hotel_aerial_bg_1795870209729.jpg';
const FALLBACK_AVATAR_IMAGE = '/src/assets/images/hotel_avatar_crest_1795870209625.jpg';

export default function App() {
  const [hubData, setHubData] = useState<PublicHubData | null>(null);
  const [loading, setLoading] = useState(true);
  const [avatarError, setAvatarError] = useState(false);
  const [brandLogoError, setBrandLogoError] = useState(false);
  const [bgImageError, setBgImageError] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  // Public modal states
  const [showHotelInfo, setShowHotelInfo] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [selectedLinkDetail, setSelectedLinkDetail] =
    useState<HotelLinkItem | null>(null);

  // Admin auth & modal state (token kept strictly in React memory)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [showPasscodeModal, setShowPasscodeModal] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);

  const viewTrackedRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const autoUnmutePendingRef = useRef(false);

  const loadPublicData = useCallback(async () => {
    try {
      const [firestoreResult, apiResult] = await Promise.allSettled([
        loadPublicHubFromFirestore(),
        fetch('/api/public', { cache: 'no-store' }).then(async (res) =>
          res.ok ? ((await res.json()) as PublicHubData) : null
        ),
      ]);

      const firestoreData =
        firestoreResult.status === 'fulfilled' ? firestoreResult.value : null;
      const apiData =
        apiResult.status === 'fulfilled' ? apiResult.value : null;
      const data = firestoreData ?? apiData;

      if (data) {
        setHubData(data);
        setAvatarError(false);
        setBrandLogoError(false);
        setBgImageError(false);
        setVideoError(false);
      }
    } catch {
      // Keep existing state on transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPublicData();
    if (!viewTrackedRef.current) {
      viewTrackedRef.current = true;
      let alreadyTrackedInSession = false;
      try {
        alreadyTrackedInSession = window.sessionStorage.getItem('qin_hotel_pv_v1') === '1';
      } catch {
        alreadyTrackedInSession = false;
      }
      if (!alreadyTrackedInSession) {
        try {
          window.sessionStorage.setItem('qin_hotel_pv_v1', '1');
        } catch {
          // Ignore storage quota / private browsing errors
        }
        void trackPageViewInFirestore()
          .then((ok) => {
            if (!ok) {
              return fetch('/api/analytics/view', {
                method: 'POST',
                keepalive: true,
              }).catch(() => {});
            }
            return undefined;
          })
          .catch(() => {
            void fetch('/api/analytics/view', {
              method: 'POST',
              keepalive: true,
            }).catch(() => {});
          });
      }
    }
  }, [loadPublicData]);

  const attemptPlayVideo = useCallback(async (preferMuted: boolean) => {
    const el = videoRef.current;
    if (!el) return;
    el.playsInline = true;
    el.volume = 1;
    el.muted = preferMuted;
    el.defaultMuted = preferMuted;
    try {
      await el.play();
      if (!preferMuted) {
        autoUnmutePendingRef.current = false;
      }
    } catch {
      if (!preferMuted) {
        // Browser blocked unmuted autoplay until user interacts; start muted and unmute on first tap
        autoUnmutePendingRef.current = true;
        el.muted = true;
        el.defaultMuted = true;
        setIsMuted(true);
        el.play().catch(() => {});
      }
    }
  }, []);

  useEffect(() => {
    if (hubData?.background.mode !== 'video' || !hubData.background.videoUrl) {
      return;
    }
    void attemptPlayVideo(isMuted);
  }, [hubData?.background.mode, hubData?.background.videoUrl, isMuted, attemptPlayVideo]);

  useEffect(() => {
    function handleFirstInteraction() {
      if (!autoUnmutePendingRef.current) return;
      const el = videoRef.current;
      if (!el) return;
      autoUnmutePendingRef.current = false;
      el.muted = false;
      el.defaultMuted = false;
      el.volume = 1;
      setIsMuted(false);
      el.play().catch(() => {});
    }

    window.addEventListener('pointerdown', handleFirstInteraction, { passive: true });
    window.addEventListener('keydown', handleFirstInteraction, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
    };
  }, []);

  function trackLinkClick(linkId: string) {
    void trackLinkClickInFirestore(linkId)
      .then((ok) => {
        if (!ok) {
          return fetch(`/api/links/${encodeURIComponent(linkId)}/click`, {
            method: 'POST',
            keepalive: true,
          }).catch(() => {});
        }
        return undefined;
      })
      .catch(() => {
        void fetch(`/api/links/${encodeURIComponent(linkId)}/click`, {
          method: 'POST',
          keepalive: true,
        }).catch(() => {});
      });
  }

  function handleOpenLink(link: HotelLinkItem) {
    trackLinkClick(link.id);
    if (link.subLinks && link.subLinks.length > 0) {
      setSelectedLinkDetail(link);
      return;
    }
    const safeUrl = getWhatsAppHref(link.url, {
      isWhatsApp: link.title.toLowerCase().includes('whatsapp'),
      fallbackPhone: hubData?.profile.hotelPhone,
    });
    if (safeUrl === '#' || safeUrl.startsWith('#')) {
      setSelectedLinkDetail(link);
      return;
    }
    if (safeUrl.startsWith('mailto:') || safeUrl.startsWith('tel:')) {
      window.location.href = safeUrl;
      return;
    }
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
  }

  function handleOpenSocialLogo(item: SocialLogoItem) {
    void trackSocialClickInFirestore(item.id)
      .then((ok) => {
        if (!ok) {
          return fetch(`/api/social/${encodeURIComponent(item.id)}/click`, {
            method: 'POST',
            keepalive: true,
          }).catch(() => {});
        }
        return undefined;
      })
      .catch(() => {
        void fetch(`/api/social/${encodeURIComponent(item.id)}/click`, {
          method: 'POST',
          keepalive: true,
        }).catch(() => {});
      });

    const safeUrl = getWhatsAppHref(item.url, {
      isWhatsApp:
        item.presetIcon === 'whatsapp' ||
        item.label.toLowerCase().includes('whatsapp'),
      fallbackPhone: hubData?.profile.hotelPhone,
    });
    if (safeUrl === '#' || safeUrl.startsWith('#')) return;
    if (safeUrl.startsWith('mailto:') || safeUrl.startsWith('tel:')) {
      window.location.href = safeUrl;
      return;
    }
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
  }

  function handleGearClick() {
    if (adminToken) {
      setShowAdminPanel(true);
    } else {
      setShowPasscodeModal(true);
    }
  }

  if (loading || !hubData) {
    return (
      <div className="min-h-screen w-full bg-[#0b1118] flex items-center justify-center text-white/70 text-sm">
        Memuat halaman hotel...
      </div>
    );
  }

  const { profile, background, sections, links, socialLinks = [] } = hubData;
  const fullBrandName = `${profile.brandPrimary} ${profile.brandSecondary}`.trim();

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden text-white">
      {/* Full-bleed Atmospheric Image or Video Background */}
      <div className="fixed inset-0 z-0 overflow-hidden bg-slate-950 pointer-events-none">
        {background.mode === 'video' && background.videoUrl && !videoError ? (
          <video
            ref={videoRef}
            key={background.videoUrl}
            src={background.videoUrl}
            poster={
              background.imageUrl && !bgImageError
                ? background.imageUrl
                : FALLBACK_BG_IMAGE
            }
            autoPlay
            loop
            muted={isMuted}
            playsInline
            preload="auto"
            onCanPlay={() => {
              const el = videoRef.current;
              if (el && el.paused) {
                void attemptPlayVideo(isMuted);
              }
            }}
            onError={() => setVideoError(true)}
            style={
              background.blurAmount > 0
                ? { filter: `blur(${background.blurAmount}px)` }
                : undefined
            }
            className="w-full h-full object-cover scale-105"
          />
        ) : (
          <img
            key={bgImageError ? FALLBACK_BG_IMAGE : background.imageUrl}
            src={
              background.imageUrl && !bgImageError
                ? background.imageUrl
                : FALLBACK_BG_IMAGE
            }
            alt={fullBrandName}
            referrerPolicy="no-referrer"
            onError={() => {
              if (!bgImageError) setBgImageError(true);
            }}
            style={
              background.blurAmount > 0
                ? { filter: `blur(${background.blurAmount}px)` }
                : undefined
            }
            className="w-full h-full object-cover scale-105"
          />
        )}

        {/* Measured Contrast Scrim */}
        <div
          className="absolute inset-0 transition-opacity duration-300"
          style={{
            backgroundColor: `rgba(8, 13, 20, ${background.overlayOpacity / 100})`,
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-black/50 pointer-events-none" />
      </div>

      {/* Top Action Bar */}
      <header className="relative z-10 w-full max-w-3xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 flex items-center justify-between">
        {/* Left: Hotel Info Emblem & Sound Toggle */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHotelInfo(true)}
            aria-label="Informasi Hotel"
            title="Informasi Hotel"
            className="w-11 h-11 rounded-full backdrop-blur-xl bg-white/18 hover:bg-white/28 border border-white/25 flex items-center justify-center text-white shadow-lg transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <Info className="w-5 h-5" aria-hidden="true" />
          </button>

          {background.mode === 'video' && background.videoUrl && !videoError && (
            <button
              type="button"
              onClick={() => {
                autoUnmutePendingRef.current = false;
                const nextMuted = !isMuted;
                setIsMuted(nextMuted);
                const el = videoRef.current;
                if (el) {
                  el.muted = nextMuted;
                  el.defaultMuted = nextMuted;
                  if (!nextMuted) {
                    el.volume = 1;
                    el.play().catch(() => {});
                  }
                }
              }}
              aria-label={isMuted ? 'Nyalakan Suara Video' : 'Bisukan Suara Video'}
              title={isMuted ? 'Nyalakan Suara Video' : 'Bisukan Suara Video'}
              className="w-11 h-11 rounded-full backdrop-blur-xl bg-white/18 hover:bg-white/28 border border-white/25 flex items-center justify-center text-white shadow-lg transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        {/* Right: Share and Admin Gear Button */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowShare(true)}
            aria-label="Bagikan halaman"
            title="Bagikan halaman"
            className="w-11 h-11 rounded-full backdrop-blur-xl bg-white/18 hover:bg-white/28 border border-white/25 flex items-center justify-center text-white shadow-lg transition-all shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <Share className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={handleGearClick}
            aria-label="Menu Admin"
            title="Menu Admin"
            className="w-11 h-11 rounded-full backdrop-blur-xl bg-white/18 hover:bg-white/30 border border-white/25 flex items-center justify-center text-white shadow-lg transition-all shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <Settings className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Centered Linktree Hub Column */}
      <main className="relative z-10 w-full max-w-[560px] mx-auto px-4 sm:px-6 pt-4 pb-16">
        {/* Profile Header */}
        <section className="flex flex-col items-center text-center">
          <div className="w-24 h-24 rounded-full overflow-hidden ring-2 ring-white/40 shadow-2xl bg-slate-800 flex items-center justify-center">
            {profile.avatarUrl && !avatarError ? (
              <img
                src={profile.avatarUrl}
                alt={fullBrandName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={FALLBACK_AVATAR_IMAGE}
                alt={fullBrandName}
                className="w-full h-full object-cover"
              />
            )}
          </div>

          {profile.headerMode === 'image' && profile.brandLogoUrl && !brandLogoError ? (
            <h1 className="mt-4 flex justify-center">
              <img
                src={profile.brandLogoUrl}
                alt={fullBrandName}
                referrerPolicy="no-referrer"
                onError={() => setBrandLogoError(true)}
                className="max-h-20 sm:max-h-24 w-auto max-w-[280px] sm:max-w-[340px] object-contain drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)]"
              />
            </h1>
          ) : (
            <h1 className="mt-4 text-4xl sm:text-[42px] leading-none tracking-[0.06em] text-white uppercase drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)]">
              <span className="font-semibold">{profile.brandPrimary}</span>
              {profile.brandSecondary && (
                <span className="font-light ml-1">{profile.brandSecondary}</span>
              )}
            </h1>
          )}

          {profile.subtitle && (
            <p className="mt-2 text-xs sm:text-[13px] tracking-[0.22em] text-white/95 uppercase font-medium drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)]">
              {profile.subtitle}
            </p>
          )}

          {profile.tagline && (
            <p className="mt-3 text-sm sm:text-[15px] text-white/95 font-medium max-w-md leading-relaxed drop-shadow-[0_1px_4px_rgba(0,0,0,0.5)]">
              {profile.tagline}
            </p>
          )}
        </section>

        {/* Social & Contact Logo Links (below hotel slogan, above link sections) */}
        <SocialLogoBar
          items={socialLinks}
          onItemClick={handleOpenSocialLogo}
        />

        {/* Link Sections (Uncategorized items appear first at the top) */}
        <div className="mt-6 space-y-7">
          {(() => {
            const orderedSections = [...sections].sort((a, b) => a.order - b.order);
            const orderedLinks = [...links].sort((a, b) => a.order - b.order);
            const sectionIdSet = new Set(orderedSections.map((s) => s.id));
            const uncategorizedLinks = orderedLinks.filter(
              (l) => !sectionIdSet.has(l.sectionId)
            );

            return (
              <>
                {uncategorizedLinks.length > 0 && (
                  <section className="space-y-3">
                    <div className="space-y-3">
                      {uncategorizedLinks.map((link) => (
                        <LinkButtonRow
                          key={link.id}
                          link={link}
                          onOpenLink={handleOpenLink}
                          onOpenOptions={(item) => setSelectedLinkDetail(item)}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {orderedSections.map((section) => {
                  const sectionLinks = orderedLinks.filter(
                    (l) => l.sectionId === section.id
                  );
                  if (sectionLinks.length === 0) return null;

                  return (
                    <section key={section.id} className="space-y-3">
                      {section.title.trim() && (
                        <h2 className="text-[15px] font-bold text-white text-center tracking-wide drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)]">
                          {section.title}
                        </h2>
                      )}
                      <div className="space-y-3">
                        {sectionLinks.map((link) => (
                          <LinkButtonRow
                            key={link.id}
                            link={link}
                            onOpenLink={handleOpenLink}
                            onOpenOptions={(item) => setSelectedLinkDetail(item)}
                          />
                        ))}
                      </div>
                    </section>
                  );
                })}
              </>
            );
          })()}
        </div>

        {/* Quiet Footer */}
        <footer className="mt-8 text-center text-xs text-white/65">
          <button
            type="button"
            onClick={() => setShowHotelInfo(true)}
            className="hover:text-white transition-colors cursor-pointer"
          >
            {profile.subtitle ? `${fullBrandName} · ${profile.subtitle}` : fullBrandName}
          </button>
        </footer>
      </main>

      {/* Public Modals */}
      {showHotelInfo && (
        <HotelInfoModal
          profile={profile}
          onClose={() => setShowHotelInfo(false)}
        />
      )}

      {showShare && (
        <ShareModal
          title={fullBrandName}
          onClose={() => setShowShare(false)}
        />
      )}

      {selectedLinkDetail && (
        <LinkDetailModal
          link={selectedLinkDetail}
          onClose={() => setSelectedLinkDetail(null)}
          onNavigateExternal={handleOpenLink}
        />
      )}

      {/* Admin Modals */}
      {showPasscodeModal && (
        <AdminPasscodeModal
          onClose={() => setShowPasscodeModal(false)}
          onAuthenticated={(token) => {
            setAdminToken(token);
            setShowPasscodeModal(false);
            setShowAdminPanel(true);
          }}
        />
      )}

      {showAdminPanel && adminToken && (
        <AdminPanel
          token={adminToken}
          onClose={() => setShowAdminPanel(false)}
          onLogout={() => {
            setAdminToken(null);
            setShowAdminPanel(false);
          }}
          onPublicDataUpdated={(updated) => {
            if (updated) {
              setHubData(updated);
              setAvatarError(false);
              setBrandLogoError(false);
              setBgImageError(false);
              setVideoError(false);
            } else {
              void loadPublicData();
            }
          }}
        />
      )}
    </div>
  );
}
