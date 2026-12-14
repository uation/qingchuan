# 轻传

一个**约 80 KB**（gzip 后）的跨平台文件直传应用：Android、iPhone / iPad、Windows、macOS 互相传文件，不需要安装四个安装包，不需要注册，不需要数据线，文件在设备之间点对点直传。

> 它不是把四个原生 App 各写一遍，而是**一个可安装的 PWA**：
> 安卓用 Chrome 打开后“添加到主屏幕”，iPhone 用 Safari 分享 → “添加到主屏幕”，Windows / macOS 用 Edge / Chrome 安装。装好后有独立窗口和图标，体积只是浏览器里的几十 KB 代码。

**在线版**：<https://uation.github.io/qingchuan/>  
**源码**：<https://github.com/uation/qingchuan>

## 怎么用

1. 两台设备各自打开轻传。
2. 第一台点 **创建房间**，得到一个 6 位房间码（也可以点“复制链接”或“二维码”给对方）。
3. 第二台输入房间码，或直接打开链接 / 扫码。
4. 两台设备互相出现在“附近的设备”后，点对方的 **发文件**，或者把文件拖到对方卡片 / 页面上。
5. 接收端自动下载保存，同时在“传输记录”里留一个“保存”按钮（iPhone 上如果自动下载被拦截，点这个按钮即可）。

文字说明：

- 配对前需要连上网络（公共信令中继只负责交换加密的握手信息）。
- 握手成功后，文件通过 WebRTC DataChannel **直接**从一台设备发到另一台，不经过服务器；代码里没有上传逻辑，也没有统计 / 账号 / 云端存储。
- 房间码同时用作房间密码，信令内容会被加密。
- 单文件上限 512 MB（在浏览器内存中重组文件，实际大小还受设备内存限制）；建议先传日常的照片、文档、安装包、视频。
- 两台设备在同一 Wi-Fi 下通常最快；跨网络时如果双方 NAT 较严格，可能连不上，此时换到同一个 Wi-Fi 或开手机热点重试。
- 浏览器下载目录就是文件落盘位置。iOS 上下载文件通常进入“文件” App 的“下载”目录。

## 安装到四端

| 设备 | 做法 | 装好后的样子 |
| --- | --- | --- |
| Android | Chrome / Edge 打开在线版 → 菜单 → 添加到主屏幕 / 安装应用 | 桌面图标、独立窗口 |
| iPhone / iPad | Safari 打开在线版 → 分享按钮 → 添加到主屏幕 | 桌面图标、全屏窗口 |
| Windows 10/11 | Edge / Chrome 打开在线版 → 地址栏右侧的安装图标，或菜单“安装轻传” | 开始菜单应用、独立窗口 |
| macOS | Chrome / Edge / Safari 打开在线版 → 安装到 Dock / 添加到 Dock | 程序坞应用、独立窗口 |

装好后首次打开仍需要联网加载一次（之后由 Service Worker 离线缓存应用外壳；**发现新设备**需要信令网络，已经建立的直连不依赖它）。没有装到主屏幕也可以在浏览器里直接用，功能一样。

## 为什么这么小

- 没有打包 Chromium，没有打包 Flutter / Qt，也没有四个平台各自的运行时。
- 界面是手写 HTML / CSS / 原生 ES Module，唯一的运行库是负责 WebRTC 的 [trystero](https://github.com/dmotz/trystero)（默认使用 Nostr 公共中继池）和用于二维码的 [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)。
- 服务端 = 0：配对靠公共中继，文件走 DataChannel。

体积数据（`site/` 产物，实测）：

| 文件 | 原始 | gzip |
| --- | ---: | ---: |
| `app.js`（含 WebRTC 与二维码库） | 约 193 KB | 约 70 KB |
| `style.css` | 约 23 KB | 约 4 KB |
| `index.html` + 清单 + Service Worker | 约 11 KB | 约 3 KB |
| 应用外壳合计（不含图标） | 约 227 KB | **约 80 KB**（brotli 约 70 KB） |
| 图标（192 / 512 / maskable / apple-touch / favicon） | 约 10 KB | 按需加载、离线缓存 |

> 上面的 kB 用 1024 进制；gzip 数字是脚本实测。浏览器装到本机后约占三百 KB 级缓存，和动辄 30–100 MB 的原生传输 App 不在一个量级。

## 自己跑 / 自己部署

```bash
npm install
npm run build      # 生成 site/（需要能运行 esbuild）
npm run serve      # http://127.0.0.1:4173/
```

- 开发时可以直接改 `src/` 里的三个核心文件：`index.html`、`style.css`、`app.js`。
- 真实设备测试：让电脑和手机在同一个 Wi-Fi，用 `HOST=0.0.0.0 npm run serve` 起服务后，手机访问电脑的局域网 IP（此时不是 HTTPS，手机浏览器会限制 Service Worker，但页面本身和传输仍可用；正式使用建议部署到任意 HTTPS 静态托管）。
- 部署：仓库里的 `.github/workflows/pages.yml` 会把 `site/` 发布到 GitHub Pages。任何静态托管（Cloudflare Pages、Netlify、Vercel、自己的 Nginx）都可以直接托管 `site/` 目录。
- 想换信令方式：`src/app.js` 里的 `joinRoom` 配置可以换成自己的 MQTT / WebSocket 中继；私有部署时建议自建信令，文件路径完全不变。

### 目录

```text
src/
  index.html            界面骨架
  style.css             手写样式（浅色 / 深色自动）
  app.js                逻辑：房间、发现、发送、接收、二维码、PWA
  sw.js                 Service Worker（离线应用外壳）
  manifest.json         PWA 清单
  icons.base64.json     PNG 图标（base64，构建时还原到 site/icons/）
  icons/favicon.svg     SVG 站点图标
site/                   构建产物，可直接部署（已加入 .gitignore）
build.mjs               打包脚本（esbuild）
serve.mjs               本地静态服务器
scripts/                辅助脚本
tests/                  端到端测试（npm test）
```

## 已知边界

- **信令依赖网络**：默认用 Trystero 的公共 Nostr 中继池发现对方；完全断网（同一 Wi-Fi 但没有互联网）时，两个设备无法自动发现。已经建立好的连接不受影响。需要纯离线场景时，请在局域网内自建信令中继。
- **浏览器内存上限**：Trystero 的 action 会在内存里拼接完整文件，512 MB 只是本应用设置的上限，设备内存小时请传更小的文件。
- **自动保存**：部分浏览器 / 系统会拦截脚本触发的下载，此时点记录里的“保存”即可。
- **后台运行**：手机切到后台可能暂停 WebRTC，传大文件时请保持页面在前台。
- **iOS 私有网络 / 本地网络权限**：首次使用若系统询问本地网络权限，请允许。

## 实现要点

- 房间 = 6 位码 + 应用 ID 派生的加密空间；`identity: 'none'` 表示每次进入都是新身份，不落任何用户数据。
- 设备名 / 平台通过 Trystero 的 `makeUserState` 同步；文件用 `makeAction('file')` 传递，利用其分块、背压、进度回调和接收端大小确认。
- 文件以小帧内联（< 16 KiB）或分块流式传输（大文件），接收端重组为 `Blob` 后触发保存；发送端可按文件逐个取消。
- 对端离开时，正在进行的发送 / 接收会被标记为失败，避免进度条卡死。
- 所有来自对端的名字 / 文件名都经过转义后插入 DOM，文件名在下载前做字符清理。
- `sw.js` 缓存应用外壳；`manifest.json` 提供独立窗口、主题色与 maskable 图标。

## 许可

本仓库代码使用 MIT 许可。随包分发的第三方库：trystero（MIT）、qrcode-generator（MIT）。
