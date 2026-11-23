import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const headers = new Map<string, string>(config.headers.flatMap((route: {headers: {key: string; value: string}[]}) =>
  route.headers.map(header => [header.key.toLowerCase(), header.value])));
describe('web deployment privacy', () => {
  it('deploys only the static build with no functions or API routing', () => {
    expect(config.framework).toBe('vite');
    expect(config.outputDirectory).toBe('dist');
    expect(config.functions).toBeUndefined();
    expect(config.rewrites).toBeUndefined();
  });
  it('blocks data connections, remote scripts, embedding and form submissions', () => {
    const csp = headers.get('content-security-policy')!;
    for (const directive of ["connect-src 'none'", "script-src 'self'", "form-action 'none'", "frame-ancestors 'none'"]) expect(csp).toContain(directive);
    expect(csp).not.toMatch(/https?:|unsafe-eval|script-src[^;]*unsafe-inline/);
    const metaCsp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1];
    expect(metaCsp).toBeTruthy();
    // HTML fallback and HTTP policy must agree; embedding protection is header-only.
    expect(csp.replace("; frame-ancestors 'none'", '')).toBe(metaCsp);
  });
  it('disables referrer transmission and caching and restricts device permissions', () => {
    expect(headers.get('referrer-policy')).toBe('no-referrer');
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=()');
  });
  it('excludes credentials, student files and local-only launchers from Vercel uploads', () => {
    const ignore = readFileSync(new URL('../.vercelignore', import.meta.url), 'utf8').split(/\r?\n/);
    for (const path of ['.env', '.env.*', '*.csv', '*.xlsx', 'server.mjs', 'start.cmd']) expect(ignore).toContain(path);
  });
});

