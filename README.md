<div align="center">

<a href="https://keepsite.space"><img src="demo/public/brand/ticket-k.svg" width="50" alt="票根形的字母 k" /></a>&nbsp;&nbsp;<a href="https://keepsite.space"><picture><source media="(prefers-color-scheme: dark)" srcset="demo/public/brand/keepsite-light.svg" /><img src="demo/public/brand/keepsite.svg" width="194" alt="keepsite" /></picture></a>

### 散场以后，记忆还在放映。

拍下电影票，收藏原票和海报，写下走出影院时的心情。

**[keepsite.space](https://keepsite.space)** · **[安卓下载](https://keepsite.space/download/android)** · [版本说明](https://github.com/ZhezhengJiuhan/keepsite_network-coding/releases/latest)

</div>

<a href="https://keepsite.space/about"><picture><source media="(prefers-color-scheme: dark)" srcset="demo/public/cinema/dusk.webp" /><img src="demo/public/cinema/day.webp" width="100%" alt="海边的露天电影院。点击进入 keepsite 产品介绍。" /></picture></a>

## 从一张票，回到那一天

**第一次来？** 在[登录页](https://keepsite.space/login)选择「以游客身份体验」，翻看六张示例票。游客票夹保留七天，想继续使用，请在到期或退出前绑定邮箱或 Google 账号。

<p align="center">
  <img src="docs/readme/wallet.png" width="31%" alt="票根墙，按片名或影院搜索，原票和海报按比例展示" />&nbsp;
  <img src="docs/readme/note.png" width="31%" alt="夜场模式下的海边来信，显示放映时间、影院、座位和观影随笔" />&nbsp;
  <img src="docs/readme/calendar.png" width="31%" alt="十月观影日历，标出三个观影日和对应电影票" />
</p>

- **收藏票根**　从照片里提取片名、影院、影厅、座位和时间。发现错字可以手动改，想看原票随时翻回去。
- **写下感受**　在手机上记下「回家路上，还在哼片尾曲」，回到电脑上接着写。
- **重温一场**　用片名或影院的拼音找票，按月份翻日历，或者点「随机回看」试试手气。

以上截图来自移动版 Web，使用虚构的电影票。用同一个正式账号登录网页和 Android，就能在两端打开同一份票夹。

## 票夹如何跨设备同步

<img src="docs/readme/architecture.svg" width="100%" alt="Web 和 Android 经 HTTPS 与 WebSocket 连接 FastAPI。SQLite 持久化记录，Redis 分发通知和任务，私有 S3 保存图片。千问识别票面后按配置检索海报。" />

[查看架构大图](docs/readme/architecture.svg)

**上传和识别分开进行。** 后端核验原图后保存票根。启用自动识别时，后台任务将图片交给千问视觉模型，校验五个字段，再按配置从 TMDB 或 Wikimedia Commons 查找海报。没有匹配时仍显示原票。手动改过的字段优先，迟到的识别结果不会覆盖它们。

**首次加载和后续同步。** 第一次打开票夹时，客户端分页读取快照。之后 WebSocket 提醒设备有更新，客户端按游标获取变更。如果游标失效或服务端标识改变，客户端会重新获取快照。

**图片按需读取。** 客户端先检查本机缓存，再尝试从本人在线设备通过 WebRTC 获取。直连不可用时仍可走授权的云端下载。清理本机缓存不会删除已保存的云端原图。

<details>
<summary><strong>技术栈与源码入口</strong></summary>

| 模块 | 实现与职责 |
| --- | --- |
| [响应式 Web](demo/README.md) | React、TypeScript、Vite。共用一套路由，适配桌面、平板和手机。[票夹界面](demo/src/Prototype.tsx) · [同步逻辑](demo/src/app/accountSync.ts) |
| [原生 Android](android/README.md) | Kotlin、Android Views、ViewBinding、OkHttp。支持草稿恢复、按需读图和安装包签名验证。[应用源码](android/app/src/main/java/io/github/youxiangyu/keepsite/) |
| [身份与访问控制](backend/auth.py) | FastAPI、Amazon Cognito。邮箱与 Google 登录、游客绑定、服务器会话、CSRF 校验。所有票根和媒体请求都按账号授权。 |
| [持久化](backend/store.py) | SQLite 分开存放业务与认证数据。票根变更与操作回执在同一事务写入，支持幂等重试、删除同步和[账号备份](backend/backups.py)。 |
| [异步处理](backend/processing.py) | Redis Streams 投递任务，SQLite 保留任务状态与重试依据。[千问视觉识别](backend/ticket_recognition.py) · [TMDB](backend/tmdb_posters.py) · [Commons](backend/posters.py) |
| [多端同步](backend/sync_http.py) | HTTP 快照与增量、[WebSocket 通知](backend/sync_socket.py)、[Redis 缓存](backend/shared_state.py)。重连时从有效游标继续，必要时重建快照。 |
| [图片存储](backend/object_storage.py) | 私有 S3、[上传恢复](backend/media.py)、[WebRTC 信令](backend/peer_service.py)及 DataChannel。图片哈希用于完整性校验，下载权限由服务端核实。 |

</details>

<details>
<summary><strong>本地开发与验证</strong></summary>

按 [后端](backend/README.md)、[Web](demo/README.md) 和 [Android](android/README.md) 的说明准备环境。完整功能依赖 Cognito、私有 S3、Redis、千问视觉 API 及海报来源。密钥只保存在受限环境中，不写入源码或安装包。

可在仓库根目录运行后端、迁移和部署恢复测试。

```powershell
python -B -m pytest backend/tests scripts/tests -q
python -B -m pytest deploy/ubuntu/tests -q
```

在 `demo/` 运行 `npm run check:runtime`、`npm run test:unit`、`npm run build`、`npm run test:web` 和 `npm run test:reliability`。Android 单元测试、Lint、构建与真机验收见 [Android 指南](android/README.md)。

项目的 `Application CI` 和 `Deployment recovery` 目前手动暂停。PR 需要本地验证和独立审查，提交、合并、发布 Android 安装包及部署服务器分别核验。

</details>

<details>
<summary><strong>部署、数据迁移与许可</strong></summary>

网站部署在 AWS 东京区域的 EC2，使用 Nginx 和 HTTPS。部署与回滚见 [Ubuntu 操作说明](deploy/ubuntu/README.md)，账号数据和认证数据应分别备份。仅恢复个人票夹 ZIP 无法恢复登录身份。

已有旧版数据请先阅读 [keepsite 迁移说明](docs/keepsite迁移.md)。应用不会在启动时自动升级旧库。对一致的离线 schema 2 快照，可先生成只读迁移清单。

```powershell
python scripts/migrate-movie-tickets.py --source-snapshot D:/isolated/source-schema2.sqlite3
```

快照旁存在 WAL 或回滚日志时，迁移工具会拒绝执行。仅当指定 `--execute`、`--source-media` 和全新隔离目标 `--destination` 才会创建新库。工具核验归属与图片完整性，保留源库和迁移报告。旧收藏日期不会被当作放映时间。

仓库尚未指定项目开源许可证。第三方许可和来源见 [THIRD_PARTY.md](THIRD_PARTY.md)。

</details>

---

[产品规格](docs/项目定义与决策主文档.md) · [开发计划](docs/开发计划.md) · [版本验收](docs/KeepSite-v0.2-UX.md) · [历史](docs/V0验证摘要.md)
