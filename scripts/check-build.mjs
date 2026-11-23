import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
assert(html.includes("connect-src 'none'"));
assert(!html.includes('importmap'));
assert(!/(?:src|href)=["']https?:/i.test(html));
assert(!/<script(?![^>]*\bsrc=)[^>]*>\s*\S/i.test(html));
const assets = await readdir(new URL('../dist/assets/', import.meta.url));
const templates = await readdir(new URL('../dist/templates/', import.meta.url));
assert.deepEqual(templates, ['classmixer-roster.xlsx']);
const template = await readFile(new URL('../dist/templates/classmixer-roster.xlsx', import.meta.url));
assert(template[0] === 0x50 && template[1] === 0x4b, 'Missing Excel workbook template');
assert(assets.some(name => /^assignment\.worker-.*\.js$/.test(name)));
assert(!assets.some(name => name.endsWith('.map')));
for (const name of assets) {
  const content = await readFile(new URL('../dist/assets/' + name, import.meta.url), 'utf8');
  assert(!/AIza[\w-]{30,}/.test(content), 'Potential API key in production asset');
  assert(!/generativelanguage\.googleapis\.com|GoogleGenerativeAI|googletagmanager\.com/.test(content));
  assert(!content.includes('CLASSMIXER_TEST_SECRET_NEVER_EMBED'));
  if (name.endsWith('.css')) assert(!/url\(\s*['"]?https?:/i.test(content));
}
console.log('Production privacy checks passed: local assets, no AI SDK/endpoints/keys, restrictive CSP, no source maps.');
