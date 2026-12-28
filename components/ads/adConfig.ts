/**
 * Adsterra unit registry — display-only banners + native unit across every page.
 * Tools stay free and unobstructed (never gate UI).
 */
export const ADS_ENABLED = true;

/** Kept for callers that check review mode. */
export const ADSENSE_REVIEW_MODE = false;

/** Monetag zones kept disabled */
export const MONETAG_PUSH_ZONE = '';
export const MONETAG_VIGNETTE_ZONE = '';
export const MONETAG_JOB_VIGNETTE_ENABLED = false;
export const MONETAG_BANNER_ZONE = '';

/** Native banner */
export const ADSTERRA_NATIVE = {
  scriptSrc: 'https://bauval.org/21/6be7d1c14bcef8d4c03340fddce77229',
  containerId: 'container-6be7d1c14bcef8d4c03340fddce77229',
} as const;

export type BannerSize =
  | '468x60'
  | '160x300'
  | '320x50'
  | '728x90'
  | '160x600'
  | '300x250';

export interface BannerUnit {
  label: string;
  key: string;
  width: number;
  height: number;
  invokeSrc: string;
}

function banner(label: string, key: string, width: number, height: number): BannerUnit {
  return {
    label,
    key,
    width,
    height,
    invokeSrc: `https://www.highperformanceformat.com/${key}/invoke.js`,
  };
}

export const ADSTERRA_BANNERS: Record<BannerSize, BannerUnit> = {
  '468x60': banner('Banner 468x60', '2db4d3571c1acfe734e32c93812badd8', 468, 60),
  '160x300': banner('Banner 160x300', '4d94a3faa8574eca56593d84b413342e', 160, 300),
  '320x50': banner('Banner 320x50', '3790727e50dd38c6b9b6c18c9aa7ba5f', 320, 50),
  '728x90': banner('Banner 728x90', '58b421f12fd34338fc030df8a87fc620', 728, 90),
  '160x600': banner('Banner 160x600', 'a1e5416d8b97a0f092d1487a1b3cb184', 160, 600),
  '300x250': banner('Banner 300x250', 'a3cfffec40c430dc3afe55490e310592', 300, 250),
};

/** Named slots used by AdSlot */
export type AdSlotName =
  | 'sidebar-skyscraper'
  | 'sidebar-half'
  | 'leaderboard'
  | 'mobile-banner'
  | 'mobile-sticky'
  | 'under-title'
  | 'in-content'
  | 'native'
  | 'footer'
  | 'footer-mobile';

export const SLOT_TO_BANNER: Partial<Record<AdSlotName, BannerSize>> = {
  'sidebar-skyscraper': '160x600',
  'sidebar-half': '160x300',
  leaderboard: '728x90',
  'mobile-banner': '320x50',
  'mobile-sticky': '320x50',
  'under-title': '468x60',
  'in-content': '300x250',
  footer: '728x90',
  'footer-mobile': '320x50',
};

/** Show Adsterra display ads across every page of the site. */
export function shouldSkipAds(_pathname: string): boolean {
  return false;
}
