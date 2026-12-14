/*
 * 端到端验收：
 *  - 用系统 Edge/Chrome 打开两个独立上下文，模拟两台设备
 *  - 走完整 UI：创建房间 → 输入房间码加入 → 互见 → 发文件
 *  - 校验接收端下载文件的 SHA-256 与源文件一致（大文件 + 16 KiB 以下小文件各一次）
 *  - 检查二维码、Service Worker 离线应用外壳
 *  - 保存桌面 / 手机宽度截图到 tests/screenshots/
 *
 * 运行：npm test（需要 node_modules 与系统里的 Edge 或 Chrome）
 */
import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const site = path.join(root, 'src');
const tmp = path.join(root, 'tests', 'tmp');
const shots = path.join(root, 'tests', 'screenshots');
const port = Number(process.env.TEST_PORT || 4181);
const externalBase = process.env.TEST_BASE || '';
let base = externalBase || `http://127.0.0.1:${port}/`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    let relative = decodeURIComponent(url.pathname);
    if (relative.endsWith('/')) relative += 'index.html';
    const target = path.normalize(path.join(site, relative));
    if (!target.startsWith(site)) throw new Error('outside');
    const body = await readFile(target);
    response.writeHead(200, { 'content-type': MIME[path.extname(target)] || 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end('not found');
  }
});

function findBrowser() {
  const candidates = [
    process.env.EDGE_PATH,
    process.env.CHROME_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate));
}

const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

async function waitForRoom(page) {
  await page.waitForFunction(() => {
    const el = document.querySelector('#roomCode');
    return el && /^[2-9A-HJ-KM-NP-Z]{6}$/.test(el.textContent.trim());
  }, { timeout: 10000 });
  return (await page.textContent('#roomCode')).trim();
}

async function waitForPeer(page, name) {
  await page.waitForFunction((expected) => {
    return Array.from(document.querySelectorAll('.peer-card')).some((card) => card.textContent.includes(expected));
  }, name, { timeout: 90000 });
}

async function sendFileAndCheck(sender, receiver, filePath, fileName) {
  const downloadPromise = receiver.waitForEvent('download', { timeout: 90000 }).catch(() => null);
  const chooserPromise = sender.waitForEvent('filechooser', { timeout: 15000 });
  await sender.click('.peer-send');
  const chooser = await chooserPromise;
  await chooser.setFiles(filePath);

  await receiver.waitForFunction((name) => {
    return Array.from(document.querySelectorAll('#transferList .transfer')).some((row) =>
      row.textContent.includes(name) && row.classList.contains('done'));
  }, fileName, { timeout: 90000 });

  const download = await downloadPromise;
  assert.ok(download, `接收端应触发浏览器下载：${fileName}`);
  assert.equal(download.suggestedFilename(), fileName);
  const downloadPath = path.join(tmp, `downloaded-${fileName}`);
  await download.saveAs(downloadPath);
  const expected = sha256(await readFile(filePath));
  const actual = sha256(await readFile(downloadPath));
  assert.equal(actual, expected, `SHA-256 应一致：${fileName}`);

  await sender.waitForFunction((name) => {
    return Array.from(document.querySelectorAll('#transferList .transfer.out')).some((row) =>
      row.textContent.includes(name) && row.textContent.includes('已送达'));
  }, fileName, { timeout: 45000 });
  console.log(`  ✓ ${fileName}  ${await readFile(filePath).then((b) => b.length)} bytes  SHA-256 一致`);
}

let browser;
const errors = [];
try {
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  await mkdir(shots, { recursive: true });
  if (!externalBase) await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

  const executablePath = findBrowser();
  assert.ok(executablePath, '找不到 Edge/Chrome，请设置 EDGE_PATH 或 CHROME_PATH');

  const bigFile = path.join(tmp, 'big-test.bin');
  const smallFile = path.join(tmp, 'small-note.txt');
  await writeFile(bigFile, crypto.randomBytes(2 * 1024 * 1024 + 12345));
  await writeFile(smallFile, '轻传 · 小于 16 KiB 的内联文件\n' + 'hello p2p\n'.repeat(60));

  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-crash-reporter']
  });

  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await ctxA.addInitScript(() => { try { localStorage.setItem('qc.name', '测试-A'); } catch {} });
  await ctxB.addInitScript(() => { try { localStorage.setItem('qc.name', '测试-B'); } catch {} });

  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  for (const [label, page] of [['A', pageA], ['B', pageB]]) {
    page.on('pageerror', (error) => errors.push(`[${label}] pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') console.log(`  [${label} console]`, message.text());
    });
  }

  await pageA.goto(base, { waitUntil: 'networkidle' });
  await pageA.screenshot({ path: path.join(shots, 'home-desktop.png'), fullPage: true });
  await pageB.setViewportSize({ width: 390, height: 844 });
  await pageB.goto(base, { waitUntil: 'networkidle' });
  await pageB.screenshot({ path: path.join(shots, 'home-mobile.png'), fullPage: true });

  console.log('创建 / 加入房间');
  await pageA.click('#createBtn');
  const code = await waitForRoom(pageA);
  console.log('  · 房间码', code);
  await pageB.fill('#codeInput', code);
  await pageB.click('#joinForm button[type="submit"]');
  await waitForRoom(pageB);

  console.log('等待两端互相发现（公共信令中继）…');
  await waitForPeer(pageA, '测试-B');
  await waitForPeer(pageB, '测试-A');
  console.log('  ✓ 两端已互相看到');

  await pageA.screenshot({ path: path.join(shots, 'room-desktop.png'), fullPage: true });
  await pageB.screenshot({ path: path.join(shots, 'room-mobile.png'), fullPage: true });

  console.log('A → B 发送 2 MiB 文件');
  await sendFileAndCheck(pageA, pageB, bigFile, 'big-test.bin');

  console.log('B → A 发送 16 KiB 以下小文件');
  await sendFileAndCheck(pageB, pageA, smallFile, 'small-note.txt');

  await pageA.screenshot({ path: path.join(shots, 'transfers-desktop.png'), fullPage: true });
  await pageB.screenshot({ path: path.join(shots, 'transfers-mobile.png'), fullPage: true });

  console.log('二维码');
  await pageA.click('#qrBtn');
  await pageA.waitForSelector('#qrDialog[open]');
  assert.ok(await pageA.$('#qrBox svg'), '应生成二维码 SVG');
  assert.ok((await pageA.textContent('#qrLink')).includes(`#r=${code}`), '二维码链接应包含房间码');
  await pageA.screenshot({ path: path.join(shots, 'qr-dialog.png'), fullPage: true });
  await pageA.click('#qrClose');

  console.log('PWA 离线应用外壳');
  const swOk = await pageA.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return false;
    const reg = await navigator.serviceWorker.ready;
    return Boolean(reg.active);
  });
  assert.ok(swOk, 'Service Worker 应注册成功');
  await ctxA.setOffline(true);
  await pageA.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageA.waitForSelector('#createBtn', { timeout: 10000 });
  assert.ok(await pageA.isVisible('#createBtn'), '离线时应用外壳应仍可打开');
  await ctxA.setOffline(false);
  console.log('  ✓ 离线仍可打开界面');

  assert.deepEqual(errors, [], `页面不应有未捕获异常：${errors.join('; ')}`);
  console.log('\n全部通过 ✅');
} catch (error) {
  console.error('\n测试失败 ❌');
  console.error(error);
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (!externalBase) await new Promise((resolve) => server.close(resolve));
}
