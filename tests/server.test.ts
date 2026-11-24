import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { once } from 'node:events';
import type { Server } from 'node:http';

let server: Server;
beforeAll(async () => {
  // Exercise the actual offline server against the built production output.
  ({ server } = await import('../server.mjs'));
  if (!server.listening) await once(server, 'listening');
});
afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); });

describe('offline static server', () => {
  it('serves the page with restrictive privacy headers', async () => {
    const response = await fetch('http://127.0.0.1:4173/');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-security-policy')).toContain("connect-src 'none'");
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const html = await response.text();
    expect(html).toContain('ClassMixer');
    expect(html).not.toMatch(/(?:src|href)=["']https?:/);
  });
  it('serves the worker and stylesheet as local files', async () => {
    const html = await (await fetch('http://127.0.0.1:4173/')).text();
    const scripts = [...html.matchAll(/(?:src|href)="(\/assets\/[^\"]+)"/g)].map(match => match[1]);
    expect(scripts.length).toBeGreaterThanOrEqual(2);
    for (const path of scripts) expect((await fetch('http://127.0.0.1:4173' + path)).status).toBe(200);
  });
  it('has no upload route and refuses access to files outside dist', async () => {
    expect((await fetch('http://127.0.0.1:4173/', { method: 'POST', body: 'synthetic-data' })).status).toBe(405);
    for (const path of ['/.env', '/package.json', '/%2e%2e%2fpackage.json', '/%5c..%5cpackage.json']) {
      expect((await fetch('http://127.0.0.1:4173' + path)).status).toBe(404);
    }
  });
  it('serves the Excel template as a workbook download', async () => {
    const response = await fetch('http://127.0.0.1:4173/templates/' + encodeURIComponent('반편성_양식.xlsx'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(response.headers.get('content-disposition')).toBe("attachment; filename*=UTF-8''" + encodeURIComponent('반편성_양식.xlsx'));
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(Array.from(bytes.slice(0, 2))).toEqual([0x50, 0x4b]);
  });
});
