/** Stylesheets bundled as text, for shadow roots (`scripts/build.mjs`). */
declare module "*.css" {
  const text: string;
  export default text;
}
