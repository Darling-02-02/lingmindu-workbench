# cloud-web · 工作台云端 Web 化本地试跑

本目录是 `lingmindu-workbench` 的**独立云 Web 试验目录**，不修改 `我的工作台/` 桌面版，也不使用或写入桌面 DSH（`C:\Users\Darling\.dsh`、端口 3083）。

## 本地试跑（最小内存占用）

```powershell
cd F:\AAA秋招\AAA方向\01生信岗位\lingmindu-workbench\cloud-web
node start-local.mjs
```

启动器自动选择空闲回环端口：

- DSH 从 `3093` 起找空闲端口（跳过桌面端口 `3083`）；
- Web 壳从 `8088` 起找空闲端口；
- 如果 Docker 守护进程可用，只启动 **1 个**最小 DSH 容器（`compose.yml`，内存上限 1536 MB / 1 CPU，仅映射 `127.0.0.1`）；
- 如果 Docker 没启动，则用**隔离的 `DSH_HOME=cloud-web/data/home`** 在宿主机跑同一个最小 profile，不碰本地引擎。

浏览器只访问：

```text
http://127.0.0.1:<WEB_PORT>/
```

Web 壳在服务端捕获 DSH token，把 `/dsh/` 反代给 iframe，浏览器看不到 DSH 原始端口和长期 token。

## 组成

```text
cloud-web/
├─ dsh-profile/          # 最小 DSH profile：仅 dsh-base + dsh-web-app
├─ Dockerfile            # node:24-slim + 全局安装 dsh@0.2.2-rc.1
├─ compose.yml           # 单容器、内存 1536m、仅回环端口
├─ web-shell/
│  ├─ server.mjs         # HTTP 服务 + 静态 renderer + /api/* + /dsh/ 反代
│  └─ app-bridge.js      # window.app 的 HTTP 替代 + <webview>→<iframe> shim
├─ start-local.mjs       # 端口选择 + Docker/宿主回退 + token 捕获
└─ data/                 # 运行时数据，不进版本控制
```

## 当前阶段说明

这是**本地试跑骨架**，不是完整云版：

- 已实现：静态 renderer 服务、CSP 调整、`window.app` 主要 API 的 HTTP 替代、`<webview>`→`<iframe>` 兼容层、DSH `/dsh/` 反代与 token 注入、端口自动回退、桌面端零接触。
- 待补齐：完整 IPC→API 映射、场景/记忆/会话的服务端持久化、embed 站点的反代白名单、多用户鉴权、Docker 镜像在真实云主机上的压测。

## 内存预算

- Docker Desktop 守护进程：约 2 GB（若启用）
- DSH 最小容器：上限 1.5 GB
- Web 壳：约 80–150 MB
- 仅 1 个容器，不开 Caddy / 不开额外服务
