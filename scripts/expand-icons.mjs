/* 可选的单独步骤：只把 src/icons.base64.json 里的 PNG 还原到 site/icons/（GitHub Actions 用不到，npm run build 已包含） */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const icons = JSON.parse(await readFile(path.join(root, 'src', 'icons.base64.json'), 'utf8'));
const dir = path.join(root, 'site', 'icons');
await mkdir(dir, { recursive: true });
for (const [name, data] of Object.entries(icons)) {
  await writeFile(path.join(dir, name), Buffer.from(data, 'base64'));
  console.log('wrote', name, Buffer.from(data, 'base64').length, 'bytes');
}
