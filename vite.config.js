import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'KAIMYNAS.LT',
        short_name: 'Kaimynas',
        description: 'Tavo rajono kaimynų bendruomenė',
        theme_color: '#F97316',
        background_color: '#FFFFFF',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          {
            src: 'https://cdn-icons-png.flaticon.com/512/619/619153.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ]
      }
    })
  ]
});