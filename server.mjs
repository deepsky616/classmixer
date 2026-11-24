import { createServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), 'dist');
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'none'; worker-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'";
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
try { await readFile(resolve(root, 'index.html')); } catch {
  console.error('Build output is missing. Run npm run build first.');
  process.exit(1);
}
const server = createServer(async (request, response) => {
  response.setHeader('Content-Security-Policy', csp);
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405); response.end(); return; }
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    if (pathname.includes('\\') || pathname.includes('\0')) throw new Error();
    const candidate = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    const actual = await realpath(candidate);
    if (!actual.startsWith(root + sep) || !Object.hasOwn(types, extname(actual))) throw new Error();
    const body = await readFile(actual);
    response.setHeader('Content-Type', types[extname(actual)]);
    if (pathname === '/templates/반편성_양식.xlsx') {
      response.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent('반편성_양식.xlsx'));
    }
    response.writeHead(200);
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch { response.writeHead(404); response.end('Not found'); }
});
server.on('error', () => { console.error('Cannot start local server. Check whether port 4173 is already in use.'); process.exit(1); });
server.listen(4173, '127.0.0.1', () => console.log('ClassMixer: http://127.0.0.1:4173 (local computer only; Ctrl+C to stop)'));
export { server };
