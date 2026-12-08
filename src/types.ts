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

export interface PublicHubData {
  profile: HotelProfile;
  background: BackgroundSettings;
  sections: LinkSection[];
  links: HotelLinkItem[];
  socialLinks: SocialLogoItem[];
}

export interface AdminHubState extends PublicHubData {
  pageViews: number;
  subscribers: SubscriberItem[];
}

export interface FirebaseMediaAsset {
  id: string;
  name: string;
  kind: 'image' | 'video';
  url: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  target: string;
  ownerUid: string;
  createdAt?: unknown;
}

