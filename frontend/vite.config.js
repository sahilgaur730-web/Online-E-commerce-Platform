import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const backendTarget = (globalThis.process?.env?.VITE_BACKEND_TARGET || 'http://localhost:8080').trim();

const backendProxy = {
  '/api': {
    target: backendTarget,
    changeOrigin: true
  },
  '/uploads': {
    target: backendTarget,
    changeOrigin: true
  }
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  css: {
    postcss: {
      plugins: [],
    },
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor';
          }
          if (id.includes('node_modules/lucide-react/')) {
            return 'icons';
          }
        }
      }
    }
  },
  server: {
    port: 5173,
    proxy: backendProxy
  },
  preview: {
    port: 4173,
    proxy: backendProxy
  }
})
