import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  const isAdminBuild = process.env.VITE_ADMIN_APP === 'true';

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Strips heavy hero preload from standalone Admin APK builds & sets appropriate title
      {
        name: 'barbershopstyle-admin-html-transform',
        transformIndexHtml(html) {
          if (!isAdminBuild) return html;
          return html
            .replace(
              /<title>[^<]*<\/title>/,
              '<title>Barbershopstyle Admin — Consola Master</title>',
            )
            .replace(/<link[^>]*barbershop_hero_studio[^>]*\/>/s, '');
        },
      },
      // Copies src/assets into dist/ only for Client/Operator builds (preserving legacy Firestore avatar URLs)
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error || isAdminBuild) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 980,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('firebase')) return 'vendor-firebase';
            if (id.includes('@capacitor')) return 'vendor-capacitor';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('react-dom') || id.includes('/react/')) return 'vendor-react';
            // Leave exceljs & jspdf untouched so they remain strictly dynamic-imported chunks
            return undefined;
          },
        },
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
