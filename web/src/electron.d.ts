// Мост из preload.js десктоп-приложения (Electron).
export {};

declare global {
  interface Window {
    twynell?: {
      isDesktop?: boolean;
      platform?: string;
      setDrm?: (on: boolean) => Promise<void>;
      getDrm?: () => Promise<boolean>;
      linkPreview?: (url: string) => Promise<{ url: string; title?: string | null; image?: string | null; price?: string | null; error?: string }>;
    };
  }
}
