import { build } from 'esbuild';
import { cp, mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(root, 'src');
const site = path.join(root, 'site');
const copyOnly = process.argv.includes('--copy-only');

const STATIC_FILES = [
  'index.html',
  'style.css',
  'manifest.json',
  'sw.js',
  'icons/favicon.svg'
];

if (!copyOnly) {
  await rm(site, { recursive: true, force: true });
}
await mkdir(path.join(site, 'icons'), { recursive: true });

if (!copyOnly) {
  await build({
    entryPoints: [path.join(src, 'app.js')],
    bundle: true,
    format: 'esm',
    minify: true,
    target: ['es2020'],
    outfile: path.join(site, 'app.js'),
    legalComments: 'none',
    logLevel: 'info'
  });
}

for (const file of STATIC_FILES) {
  await cp(path.join(src, file), path.join(site, file));
}

/* PNG 图标以 base64 存在仓库里（纯文本仓库），构建时还原；这样任何平台克隆后都能直接构建 */
const iconBlob = JSON.parse(await readFile(path.join(src, 'icons.base64.json'), 'utf8'));
for (const [name, data] of Object.entries(iconBlob)) {
  await writeFile(path.join(site, 'icons', name), Buffer.from(data, 'base64'));
}
await writeFile(path.join(site, '.nojekyll'), '');

/* 计算“实际网络传输大小”（gzip 后，含 HTML/CSS/JS/清单/Service Worker），写回界面标签 */
const shellFiles = ['index.html', 'style.css', 'app.js', 'manifest.json', 'sw.js'];
const rawParts = [];
for (const file of shellFiles) rawParts.push(await readFile(path.join(site, file)));
const rawTotal = rawParts.reduce((sum, part) => sum + part.length, 0);
let label = `${Math.ceil(gzipSync(Buffer.concat(rawParts), { level: 9 }).length / 1024)} KB`;

const appPath = path.join(site, 'app.js');
let appJs = await readFile(appPath, 'utf8');
if (appJs.includes('__SIZE__')) {
  appJs = appJs.replaceAll('__SIZE__', label);
  await writeFile(appPath, appJs);
  rawParts[2] = Buffer.from(appJs);
  const gz = gzipSync(Buffer.concat(rawParts), { level: 9 }).length;
  const br = brotliCompressSync(Buffer.concat(rawParts)).length;
  label = `${Math.ceil(gz / 1024)} KB`;
  console.log(`app shell: raw ${(rawTotal / 1024).toFixed(1)} KB · gzip ${(gz / 1024).toFixed(1)} KB · brotli ${(br / 1024).toFixed(1)} KB · label ≈ ${label}`);
} else {
  console.log('size placeholder not found in bundle (already built?); label unchanged');
}

for (const file of ['app.js', 'style.css', 'index.html', 'icons/icon-192.png', 'icons/icon-512.png']) {
  const info = await stat(path.join(site, file));
  console.log(`  ${file.padEnd(26)} ${(info.size / 1024).toFixed(1)} KB`);
}
