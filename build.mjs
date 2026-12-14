/*
 * 可选：把可直接运行的 src/ 复制成一份 site/，方便打包或托到任何静态服务器。
 * 应用本身不需要打包：src/index.html 通过 import map 从 jsDelivr 加载两个带版本号的库。
 */
import { cp, rm, writeFile, readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(root, 'src');
const site = path.join(root, 'site');

await rm(site, { recursive: true, force: true });
await cp(src, site, { recursive: true, filter: (source) => !source.endsWith('.png') });
await writeFile(path.join(site, '.nojekyll'), '');

const shellFiles = ['index.html', 'style.css', 'app.js', 'manifest.json', 'sw.js'];
const parts = [];
for (const file of shellFiles) parts.push(await readFile(path.join(site, file)));
const gz = gzipSync(Buffer.concat(parts), { level: 9 }).length;
const raw = parts.reduce((sum, part) => sum + part.length, 0);
console.log(`自研外壳（HTML/CSS/JS/清单/SW）: raw ${(raw / 1024).toFixed(1)} KB · gzip ${(gz / 1024).toFixed(1)} KB`);
console.log('（另需从 jsDelivr 加载 trystero 与 qrcode-generator 的 ESM 模块；完整首屏约 100 KB）');
for (const file of shellFiles) {
  const info = await stat(path.join(site, file));
  console.log(`  ${file.padEnd(16)} ${(info.size / 1024).toFixed(1)} KB`);
}
