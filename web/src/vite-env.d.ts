/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_PUBLIC_WEB_URL?: string;
  readonly VITE_STUN_URL?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
