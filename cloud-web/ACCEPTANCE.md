# cloud-web 本地试跑验收清单（明日验收）

## 当前运行状态

- Web 壳：`http://127.0.0.1:8088/`
- 隔离 DSH：`127.0.0.1:3093`（token 已捕获，由 Web 壳服务端持有，经 `/dsh/` 反代）
- 桌面端：`3083` 与 `C:\Users\Darling\.dsh` **未触碰**
- 启动方式：`cd cloud-web && node start-local.mjs`（自动跳过 `3083` 选空闲端口）

## 已实测通过

| 项 | 证据 |
|---|---|
| 场景栏加载 | 显示 `DSH 引擎 / B站 / 命令 / 运营后台 / RAG 检索 / ＋`（来自 `我的工作台/外壳/scenarios/*.json`） |
| 启动遮罩收起 | `boot-overlay` 进入 `hide` |
| 场景切换与面板渲染 | 点「命令」后渲染 2 块面板：记忆神经元 + 每日计划 |
| 余额显示 | `¥0`（`balance:get` 返回 `currency/total/toppedUp/granted/isAvailable`） |
| `window.app` 桥接 | 命名空间与 `preload.js` 对齐，`/api/ipc` 统一路由 |
| `/dsh/` 反代 | iframe `src=/dsh/?token=...`，浏览器不直接持有 DSH 端口 |
| 端口回退 | `freePort()` 从 3093/8088 起找空闲并跳过 3083 |
| Docker 配置 | `Dockerfile` + `compose.yml` 单容器、1536m / 1 CPU、仅 `127.0.0.1`；本机守护进程未启动，故走宿主隔离回退 |

## 仍为试跑骨架（尚未完成）

1. 完整 IPC→API 语义（目前多数只读/空列表回退，非桌面全部功能）；
2. 场景/记忆/会话/计划的服务端持久化（目前 `scene-tab-order.json` 落盘，其余仍读桌面目录或空数据）；
3. embed 外站反代白名单与 CSP 细化；
4. 多用户鉴权与 TLS；
5. Docker 镜像实际构建（需先启动 Docker Desktop）。

## 明日可按这个顺序验收

1. 打开 `http://127.0.0.1:8088/`，看场景栏与「命令」场景面板；
2. 点「DSH 引擎」标签，确认 iframe 加载 `/dsh/` 并出现登录/对话界面；
3. 检查桌面端 DSH（3083）与 `C:\Users\Darling\.dsh` 未受影响；
4. 若要验 Docker：启动 Docker Desktop 后重跑 `node start-local.mjs`，它会改用 1 个最小容器。

## 内存与隔离

- 当前：1 个隔离 DSH 进程（`DSH_HOME=cloud-web/data/home`）+ 1 个 Web 壳进程（约 100 MB）；
- Docker 模式：额外 1 个 `wb-cloud-dsh` 容器（上限 1536 MB），不开 Caddy、不开多容器。
