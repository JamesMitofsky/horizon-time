interface ImportMetaEnv {
  /** Dev-only stand-ins for Vercel's IP-geolocation headers; see
      `.env.example` and `pages/api/approximate-location.ts`. */
  readonly DEV_IP_LATITUDE?: string;
  readonly DEV_IP_LONGITUDE?: string;
  /** Percent-encoded, as Vercel sends it: `Saint-%C3%89tienne`. */
  readonly DEV_IP_CITY?: string;
}
