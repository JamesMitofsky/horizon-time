/** esbuild inlines images as data URLs (`scripts/render.ts`). */
declare module "*.webp" {
  const url: string;
  export default url;
}
