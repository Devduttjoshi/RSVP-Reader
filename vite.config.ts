import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      // Keeps public/release.json and dist/release.json synchronized with src/release.json on build.
      {
        name: 'sync-release-manifest',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const srcRelease = path.resolve(__dirname, 'src/release.json');
          const publicRelease = path.resolve(__dirname, 'public/release.json');
          const distRelease = path.resolve(__dirname, 'dist/release.json');
          if (!fs.existsSync(srcRelease)) return;
          const content = fs.readFileSync(srcRelease, 'utf8');
          if (fs.existsSync(path.dirname(publicRelease))) {
            fs.writeFileSync(publicRelease, content, 'utf8');
          }
          if (fs.existsSync(path.dirname(distRelease))) {
            fs.writeFileSync(distRelease, content, 'utf8');
          }
        },
      },
      // Ensures /release.json is never cached by the dev server so update checks see live changes.
      {
        name: 'release-manifest-no-store',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.url && req.url.split('?')[0] === '/release.json') {
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            }
            next();
          });
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
