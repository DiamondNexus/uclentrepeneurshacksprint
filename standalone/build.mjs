// Builds standalone/wayfinder-demo.html: the Lovable UI + the backend's demo pipeline in ONE file.
//   node standalone/build.mjs   (or: npm run build:standalone)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const lf = path.join(repo, 'lovable-frontend');
const lfImport = (id) => import(pathToFileURL(path.join(lf, 'node_modules', id)).href);

// Use the Lovable project's own toolchain so the UI builds exactly as it does there.
const { build } = await lfImport('vite/dist/node/index.js');
const react = (await lfImport('@vitejs/plugin-react/dist/index.js')).default;
const tailwind = (await lfImport('@tailwindcss/vite/dist/index.mjs')).default;

const serverSrc = path.join(repo, 'server', 'src');
const lfAnchor = path.join(lf, 'src', 'main.tsx'); // resolve bare imports as if from the Lovable app

const wiring = {
  name: 'wayfinder-standalone-wiring',
  enforce: 'pre',
  async resolveId(id, importer) {
    if (!importer) return null;
    // Backend: swap in the demo config and an inert Anthropic SDK.
    if (importer.startsWith(serverSrc) && /(^|\/)config\.js$/.test(id)) return path.join(here, 'shims', 'config.js');
    if (id === '@anthropic-ai/sdk') return path.join(here, 'shims', 'anthropic-sdk.js');
    // One copy of React & co.: resolve bare imports from standalone/ via the Lovable app.
    if (importer.startsWith(here) && !id.startsWith('.') && !id.startsWith('/') && !id.startsWith('@/') && !id.startsWith('\0')) {
      return this.resolve(id, lfAnchor, { skipSelf: true });
    }
    return null;
  },
};

const outDir = path.join(here, 'dist');
await build({
  configFile: false,
  root: here,
  base: './',
  logLevel: 'warn',
  plugins: [wiring, react(), tailwind()],
  resolve: { alias: { '@': path.join(lf, 'src') }, dedupe: ['react', 'react-dom'] },
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  build: {
    outDir,
    emptyOutDir: true,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER, // Leaflet images etc. become data: URIs
    cssCodeSplit: false,
    modulePreload: false,
    chunkSizeWarningLimit: 5000,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});

// Inline the emitted JS and CSS into the HTML.
let html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
const read = (rel) => fs.readFileSync(path.join(outDir, rel.replace(/^\.\//, '')), 'utf8');
html = html.replace(/<link rel="stylesheet"[^>]*href="(\.\/assets\/[^"]+\.css)"[^>]*>/g, (_, href) => `<style>\n${read(href)}\n</style>`);
html = html.replace(/<script type="module"[^>]*src="(\.\/assets\/[^"]+\.js)"[^>]*><\/script>/g, (_, src) =>
  `<script type="module">\n${read(src).replace(/<\/script/gi, '<\\/script')}\n</script>`);
if (/\.\/assets\//.test(html)) throw new Error('Some assets were not inlined');
const out = path.join(here, 'wayfinder-demo.html');
fs.writeFileSync(out, html);
fs.rmSync(outDir, { recursive: true, force: true });
console.log(`Wrote ${path.relative(repo, out)} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
