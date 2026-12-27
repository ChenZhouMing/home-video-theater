# 映室 · 局域网家庭影院

一个零外部 CDN 依赖、开箱即用的局域网家庭影院系统。支持电脑、手机、平板与 **Android TV 电视端（独立 APK 自动发现）**，并可打包为 Docker 容器常驻后台、开机自启动。

## AI 智能体一键部署（复制即用）

如果你正在使用编程智能体（如 Antigravity、Claude Code、Cursor、Codex 等），直接复制下方提示词发给它，即可自动完成克隆、环境检测、启动服务，并告诉你如何放入电视剧：

```text
请帮我一键安装并运行这个开源局域网家庭影院项目：https://github.com/ChenZhouMing/home-video-theater.git

请你按以下步骤自动执行：
1. 将仓库克隆到本地合适目录（如当前工作目录的 `home-video-theater`）。
2. 自动检测本机环境并启动服务：
   - 如果已安装并运行 Docker：复制 `.env.example` 为 `.env`，自动探测本机局域网 IP 填入 `HOST_LAN_IP`，然后执行 `docker compose up -d --build` 后台启动。
   - 如果没有 Docker：检查 Node.js (>=18)，执行 `npm install` 并在后台启动 `node server.js`。
3. 确认服务已在 3000 端口正常响应（检查 `http://localhost:3000`）。如果当前是 Windows 且局域网设备可能无法访问，请提示我可以运行项目根目录的 `放行局域网防火墙.bat` 放行 TCP 3000 和 UDP 41234 端口。
4. 启动完成后，请用通俗易懂的方式告诉我以下信息：
   - 电脑访问地址（`http://localhost:3000`）和手机/平板/电视局域网访问地址（`http://<我的局域网IP>:3000`）。
   - **如何把电视剧放进去、放到哪个文件夹**：
     1) 默认视频存放文件夹的完整路径（即项目里的 `sample-videos` 文件夹；如果是 Docker 部署，也可以直接修改 `.env` 中的 `HOST_MEDIA_DIR` 指向我电脑上已有的电影/电视剧总目录，不必移动视频文件）。
     2) 网页端如何直接切换本地已有视频目录（不用复制文件）。
     3) 文件夹命名规范示例：每部剧建一个文件夹（如 `sample-videos/剧名/第01集.mp4`），多季剧集可建子文件夹（如 `第一季/`、`第二季/`），以及如何放封面图（`poster.jpg`）和外挂字幕（与视频同名的 `.srt` / `.vtt`）。
```

## 核心特性

- **按文件夹自动归类剧集**：每个文件夹自动识别为一部剧集/合集，支持嵌套分季（`第一季` / `第二季`）与智能自然排序。
- **DPlayer 影院播放器**：本地离线打包 DPlayer（v1.27.1），支持进度条拖拽、倍速、外挂中文字幕（`.srt` 自动转 WebVTT 且兼容 GBK/UTF-8）、截图、网页全屏与 AirPlay。
- **跨设备断点续播实时同步**：通过原生 SSE（`/api/sync/events`）实时推送最新进度，手机/平板/电视首页免刷新更新「继续观看」与每集进度条；不同设备互不打断，打开同一部剧时可一键跳转到最新进度。
- **TV 大屏与遥控器深度适配**：支持 `?tv=1` 与 Android TV 10 英尺大屏安全边距、高亮琥珀金焦点框、方向键空间导航、确认键播放/暂停、左右键快进退、返回键逐层退出。
- **指纹校验局域网服务发现（防误连其他项目）**：
  - 唯一项目身份校验：`appId = com.crazee.homevideo.theater`，`protocol = home-video-lan-v1`，`fingerprint = HV-THEATER-7F3A9C2E`。
  - 服务端同时提供 HTTP `/api/discover`、UDP 广播响应（`41234/udp`）与 mDNS（`_homevideo-theater._tcp.local`）。
  - Android TV APK 通过「上次记录复检 → UDP 广播 + NSD mDNS → 局域网 `/24` 并行指纹扫描」三层发现机制，且**每个候选地址都必须通过 `/api/discover` 三重身份校验**，确保只会自动打开本项目。

## 安全提示

> **本项目专为受信任的家庭局域网（LAN）设计**：无登录认证，且支持在网页端切换/浏览宿主机媒体目录，Android TV 端允许局域网明文 HTTP 连接。
> **请勿将 `3000` 端口直接暴露至公网**；如需远程观看，请通过 VPN（如 Tailscale / WireGuard）接入内网后使用。

## 快速开始

### 方式一：本地 Node.js 直接启动（Node.js >= 18）

```bash
npm install
npm start
# 或指定你的本地视频目录与端口：
# node server.js --dir "D:/电视剧" --port 3000
```

Windows 用户也可以直接双击 `start.bat` 启动（或将视频文件夹拖拽到 `start.bat` 上）。

如需快速生成测试演示视频，可运行：

```bash
python scripts/generate_demo_videos.py
```

### 方式二：Docker 常驻后台与开机自启动（推荐）

本项目已配置 `Dockerfile` 与 `docker-compose.yml`（内置 `restart: unless-stopped` + 健康检查）。只要 Docker Desktop（或 Linux Docker 服务）已开启开机自启，容器就会随系统自动在后台拉起。

```bash
# 1. 复制环境变量配置模板并按需修改
cp .env.example .env

# 2. 构建并后台常驻启动
docker compose up -d --build

# 查看运行状态与健康检查
docker ps --filter "name=home-video-theater"

# 查看服务日志
docker logs -f home-video-theater
```

#### 挂载你自己的视频文件夹
编辑项目根目录下的 `.env` 文件，修改 `HOST_MEDIA_DIR` 为你存放电影/电视剧的文件夹路径（例如 `E:/我的电视剧` 或 `/mnt/media`），再执行 `docker compose up -d` 生效：

```env
PORT=3000
DISCOVERY_PORT=41234
HOST_LAN_IP=192.168.1.100
HOST_MEDIA_DIR=./sample-videos
```

## Android TV APK 安装与编译

- 可从 **GitHub Releases** 下载已签名的 `home-video-tv.apk`，或自行编译到 `dist/home-video-tv.apk`。
- 将 APK 放入 `dist/home-video-tv.apk` 后，也可直接在电视浏览器或手机打开局域网地址，点击右上角 **「局域网观看」** → **「下载 TV APK」**（或直接访问 `http://<你的局域网IP>:3000/download/home-video-tv.apk`）。
- 电视安装打开 **「映室 TV」** 后会自动在局域网搜索并校验 `home-video` 指纹，发现后直接全屏打开影院界面；按遥控器 **菜单键** 可随时切换服务器或重新搜索。
- 如需自行编译并签名 APK（需安装 JDK 17 与 Android SDK 34）：
  ```powershell
  $env:ANDROID_HOME = "你的 Android SDK 路径"
  $env:JAVA_HOME = "你的 JDK 17 路径"
  $env:KEYSTORE_PASS = "你的签名密码"
  powershell -ExecutionPolicy Bypass -File .\android-tv\build-apk.ps1
  ```

## Windows 防火墙放行（局域网其他设备打不开时）

可双击 `放行局域网防火墙.bat`，或以管理员身份运行 PowerShell 执行一次，同时放行 HTTP 流媒体端口 `3000/tcp` 与 UDP 服务发现端口 `41234/udp`：

```powershell
New-NetFirewallRule -DisplayName "Home Video Theater HTTP 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
New-NetFirewallRule -DisplayName "Home Video Theater UDP Discovery 41234" -Direction Inbound -Protocol UDP -LocalPort 41234 -Action Allow
```
