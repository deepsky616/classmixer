import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const headers = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export default defineConfig(({ command }) => ({
  // Disable refresh injection in dev: the production CSP intentionally forbids inline scripts and sockets.
  plugins: command === 'build' ? [react()] : [],
  // No environment variables or API credentials are exposed to the browser.
  server: { host: '127.0.0.1', port: 3000, headers, hmr: false },
  preview: { host: '127.0.0.1', headers },
  build: { sourcemap: false },
  test: { include: ['tests/**/*.test.{ts,tsx}'] },
}));

