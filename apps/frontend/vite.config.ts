import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

const rootDir = path.resolve(import.meta.dirname, '../..')

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, '')
  return {
    envDir: rootDir,
    base: process.env.VITE_BASE_PATH || env.VITE_BASE_PATH || '/studio/',
    plugins: [react(), tailwindcss()],
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      css: false,
    },
    resolve: {
      alias: { '@': path.resolve(import.meta.dirname, './src') },
    },
    server: {
      host: '0.0.0.0',
      proxy: {
        '/api': process.env.VITE_PROXY_TARGET || env.VITE_PROXY_TARGET || 'http://localhost:3001',
        '/health': process.env.VITE_PROXY_TARGET || env.VITE_PROXY_TARGET || 'http://localhost:3001',
      },
    },
  }
})
