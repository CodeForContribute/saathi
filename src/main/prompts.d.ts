// Vite inlines these at build time, so prompts work in dev, packaged, and when
// running out/main/index.js directly — no runtime path resolution.
declare module '*.md?raw' {
  const content: string;
  export default content;
}
