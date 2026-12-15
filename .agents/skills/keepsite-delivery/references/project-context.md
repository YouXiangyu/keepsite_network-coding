# keepsite 项目运行信息

## 2026-11-11 GitHub CI 暂停

- 按用户明确要求，工作流 `Application CI`（388197937）与 `Deployment recovery`（388185377）已设为 `disabled_manually`。暂停包含前者的制品发布步骤；恢复须用户明确要求。
- main 分支保护没有 `required_status_checks`；活动 ruleset `main-owner-only-merge`（26608367）仅含 deletion、non_fast_forward 和 update 规则，因此本次无需删除平台 CI 门禁。仍要求一位代码所有者批准和解决审查对话。
- PR #30 已合并为 `d0539438ad9ce735df982dca934076894ffce4ca`。合并后的 Application CI 运行 43032861637 首次因 Ubuntu 软件源 DNS 解析失败而未能安装浏览器依赖；重试也以 failure 结束。发出取消请求时运行已经完成，GitHub 返回 409，无运行被记为成功或已取消。
- `Dependency Graph` 为独立的依赖元数据流程，保持启用。此次仅调整上述两条 CI 工作流；EC2 实际运行版本须另行核验。
- 合并及验证约定以根 `AGENTS.md` 的“2026-11-11 CI 暂停约定”为准。

## 2026-11-06 自动发布修复准备

用户明确选择恢复 GitHub Actions 构建、EC2 从私有 S3 拉取的既定流程。北京时间22:25起现场核对：远端main为 `a65fba4d7e577635431c680fa83ba0fd99f0f835`，Backend、Frontend、Android、deployment-recovery检查成功；发布任务因旧仓库名称门禁而skipped。准确实例 `i-0e9ba9bc6f4b1c019` 为running，两项状态检查ok，公网IP为固定EIP `13.230.217.247`。current及实际MainPID cwd仍为32b4e03，服务健康；自动拉取timer enabled/active，两个自动关机timer disabled/inactive。

本次先用准确main的独立工作树完成手工候选准备，尚未激活；制品SHA256为 `3f34940257d68d28466c3b0f2fe3a52cf099bc4a2d4c63fb1ea94f39379cedec`，11420672bytes。用户选择自动流程后停止手工切换。业务及认证SQLite在线备份位于 `/opt/keepsite/predeploy-backups/main-a65fba4-20261106T143037Z`，root-only；两库integrity及外键检查通过。该候选和备份保留，不将其视为GitHub制品已发布或EC2已更新。

修复将GitHub当前名称/API与v1 manifest固定标识分开，并按稳定repository ID限制工作流；不修改已安装reader、S3前缀或IAM。AWS实时信任仍为原immutable subject；连接器不支持OIDC设置查询，通过本机Git凭据查询的替代方案被自动审批拒绝且未执行。实际OIDC交换、S3新制品发布、EC2自动激活及最终运行提交，须在修复获授权合并后现场验收；本节不宣称链路已恢复。

## 2026-11-05 现状核验（只读）

北京时间19:05至19:06，通过既有可信SSH核对准确实例 `i-0e9ba9bc6f4b1c019`，当前发布链接及实际MainPID工作目录均为 `/opt/keepsite/releases/32b4e0326ad6bdb1c0603049491b9a753e71ae81`。`keepsite.service` 为active/running、NRestarts=0；内部及公网 `/api/health` 均返回HTTP 200和status=ok，公网首页HTTPS 200。

本次文档整理前，GitHub远端main为 `823e4417c0642c45647bf288dfda9e8196d8496d`（2026-10-27北京时间01:56合并PR #17）。该提交与服务器32b4e03之间的差异仅涉及Android、AGENTS及Android说明/设计文档，`backend/`、`demo/`、`deploy/`、`scripts/`及工作流无差异；不能据此声称服务器提交已经等于最新main。

准确main的Application CI运行40373313695中Backend tests、Frontend tests、Android tests均成功，Deployment recovery运行40373313633成功，但Publish checked main artifact任务为skipped。工作流仍以旧仓库名 `YouXiangyu/network-coding` 作为发布条件，实际仓库已改名为 `YouXiangyu/keepsite_network-coding`；自动制品发布名称条件及OIDC/发布器链路的同步验证仍为待办，本次未修复。服务器 `keepsite-autodeploy.timer` 为enabled/active，最近worker仍返回current/32b4e03；轮询运行不代表已收到最新main制品。

`keepsite-auto-stop.timer` 与旧 `memoverse-auto-stop.timer` 均为disabled/inactive，继续按全天运行约定管理。本次只读核验，未部署、启停或修改服务器设置，也未重新检查AWS云控制面、Cognito配置及GitHub分支保护。下方历史配置和验收结论只代表各自记录日期。

Android后续进展：PR #17已合并，v0.1 Release已更新到main 823e4417，APK为versionName=0.1.0、versionCode=3，固定连接 `https://keepsite.space`。APK发布与EC2运行版本分别记录；下方10月26日“旧提示随下次APK发布更新、本次未发布APK”仅指当日发布范围，不代表目前APK仍待更新。两台Android真机验收仍由用户执行，不能由CI或历史本机结果替代。

## 2026-10-26 密码规则上线（main 32b4e03）

用户明确要求部署已合并的新版。准确main为 `32b4e0326ad6bdb1c0603049491b9a753e71ae81`，Application CI 40283190710及Deployment recovery 40283190700全部成功，应用与文档独立审查在PR #13/#15阶段完成。GitHub制品发布任务因仓库改名后的旧名称门禁而跳过；本次走正式手工发布入口，不把CI成功当作制品已发布。

准备期间共享工作区被其他任务切换到 `codex/android-mine-library-refresh` 并有两张UI参考图的未提交删除，发布入口正确拒绝脏工作区。本次保留另一任务分支及改动，改用D盘 `.cache/password-deploy-32b4e03` 的干净、分离HEAD工作树，以准确提交构建并发布；未把共享开发状态带上服务器。

发布前在线备份业务与认证SQLite到 `/opt/keepsite/predeploy-backups/password-32b4e03-20261026T130018Z`，目录root0700、数据库文件0600。Cognito完整原始池配置、原可回滚更新请求及目标请求也以root0600保存在同目录的cognito-*.json。本机受限配置备份位于 `.cache/server/password-release-32b4e03-0fb883b403`，不进入Git。

Cognito更新方案经独立复核。初次显式payload被自动审批拒绝，担心省略设备/短信/add-on配置；并未发生云端写入。随后用实时Describe证明这些字段原本未配置，在同一MCP脚本按当前SDK全部可写字段复制已有配置、断言仅五个密码字段变化后更新，读回所有其他可写配置完全一致，未捏造可能启用设备跟踪的空对象。新密码MinimumLength=8，RequireUppercase/RequireLowercase/RequireNumbers/RequireSymbols全部false，TemporaryPasswordValidityDays仍为3；邮件、验证、MFA、恢复方式、标签、tier、key/issuer和不可变身份配置均保持。AWS短期会话过期时按原授权刷新，未把本机AWS凭据放到服务器。

通过scripts/deploy-ubuntu.ps1先PrepareOnly再Execute，current与实际MainPID cwd均为32b4e03，服务active、NRestarts=0；回滚证据 `/opt/keepsite/activation-backups/activation-vrJW2jXj`。正式tar大小11388928bytes、SHA256=e1f333647e71fa3746d0f779b6bb82fb59ececa2385423be6a5cac6c43483fba。再次核对GitHub main准确SHA及各工作流/任务成功后，以条件写上传同一tar及commit manifest到既有私有部署前缀，校验服务器完整SHA256及元数据，再以旧ETag条件更新latest到32b4e03；保留v1协议中的既有仓库别名，未改用户媒体。自动拉取恢复enabled/active，真实worker返回current/32b4e03，不会因旧latest切回5d27e90。改名后的下一次GitHub制品发布名称及OIDC同步仍需单独处理。

真实验收使用本次临时合成Cognito账号（邮件SUPPRESS，随机密码仅存内存）：8位纯小写密码成功创建并登录，7位被Cognito及后端注册接口拒绝；空票夹归属、匿名私有API401、缺失媒体404、退出后401通过。测试身份、会话和自身空记录已精确清理并核验；没有上传验收照片或调用VLM。公网HTTPS200/TLS校验通过。与发布前备份比较，原3个用户、7张票根、11个资产的ID全部保留，SQLite integrity/FK通过。两auto-stop timer仍disabled/inactive，继续全天运行。既有Android APK可以提交简单密码，旧提示随下次APK发布更新；本次未发布APK。

## 2026-10-26 合并审查约定更新

用户明确授权检查通过后合并PR #13、#15，并要求后续取消AGENTS.md中的GitHub Codex自动审查要求。现行合并门槛保留准确head提交的CI成功、独立子代理代码审查及用户明确合并授权；无GitHub Codex结果不再单独阻塞。历史各节的Codex等待/本次例外仅反映当时规则，不作为今后强制要求。

首次Merge API返回405，要求至少1个有写权限的代码所有者批准。随后用户另外明确授权将required_approving_review_count从1改0、require_code_owner_reviews从true改false；已读改写并逐项验证其余保护不变，enforce_admins仍true。该次操作完成后，GitHub平台不再强制这两项批准条件；这是2026-10-26的核验结果，后续操作前须重新核对。项目的准确head CI、独立审查及明确合并授权仍保留。PR #13以cf3b389、PR #15以32b4e03合入main。规则集为空，平台required_status_checks无强制context的历史现状未在该操作中改变。

## 2026-10-26 main新版发布与准备权限修复

用户明确要求部署新版。核对准确实例running、2/2检查及固定EIP后，部署main `5d27e907aec3f53740c24b39b8b22f0b7c6e3590`。该提交的Application CI（40253253768）及Deployment recovery（40253253937）均成功，Backend/Frontend/Android/deployment-recovery及制品发布均通过。仓库当前名称为 `YouXiangyu/keepsite_network-coding`，稳定repository ID仍为1423372245；旧地址已重定向，不是另一个项目。

根因实测：自动发布unit的UMask=0077使Python tar data_filter提取的源码目录成为root:root0700，keepsite用户无法穿越backend执行venv。修复提交094af02在全部制品路径、内容和哈希验证后，仅把制品源码目录及隐含父目录规范为0755，覆盖新提取和同SHA恢复；不递归改venv、共享cache、状态、凭据或文件权限。独立审查通过；Windows29项控制流测试通过（其中2项POSIX权限测试跳过），真实Ubuntu8项制品测试全部通过。

已备份并安装root管理prepare-release.py，SHA256=e60d05fc4d4244b7e6a1321de037cc9d93edb52a6abfd162a91a3550ad892fa0，备份在 `/opt/keepsite/host-backups/prepare-094af02/prepare-release.py.before`。使用CI的准确S3 tar（11376640bytes，SHA256=5880a1975ab6181cfc5384f9860947f3f7e25404218ab4cd5fab58bc1bbeae33）恢复失败候选权限后，通过scripts/deploy-ubuntu.ps1先计划再Execute完成准备及原子激活，未删除候选或伪造prepared标记。current与实际MainPID cwd均为5d27e90，应用active、NRestarts=0。激活回滚证据 `/opt/keepsite/activation-backups/activation-0wzNQogT`。

发布前在线备份业务及认证SQLite至 `/opt/keepsite/predeploy-backups/main-5d27e90-20261026T033809Z`（root目录0700、文件0600），完整性与FK通过。验收对比备份：原3个用户、6张票根、9个资产的ID全部保留；期间用户继续使用，最终为3用户/7票根/11资产。临时合成Cognito账号仅用于真实HTTPS登录、空票夹归属、匿名401/无归属媒体404及退出401验证；测试身份、会话和自身空元数据已精确清理并核验，无验收图片或VLM调用。

服务器实际新代码已验证：奥德赛(2D)及语言/3D括号后缀清理为奥德赛，第三部信息保留。旧奥德赛票根仍是历史no_match，未替用户改字段或重跑照片；详情页“重试处理”可发起新版任务。公网HTTPS200/TLS通过，health正常；两关机timer仍disabled/inactive，保持全天运行。自动发布timer恢复enabled/active，实际worker返回current/5d27e90并自行把attempts归零，未手工重置。

后续自动制品发布注意：此次GitHub仓库已改名，workflow/publisher及OIDC信任中的旧仓库名仍需按稳定ID核对同步；本次只部署已发布且通过CI的main制品，不把当前轮询正常等同改名后的下一次main发布已验收。PR #13仍待合并，主机管理脚本已按明确运维授权独立更新。上述旧日期失败记录仅为当时事实，不代表当前应用仍停留v0.1。

## 2026-10-26 全天运行（D-083）

用户在确认全天运行基础费用约24.47 USD/月后，明确要求现有EC2持续24小时开机，取代58分钟自动关机。AWS登录刷新后核对账户与准确实例/EIP，2026-10-26北京时间09:08:41启动 `i-0e9ba9bc6f4b1c019`；2/2状态检查通过，固定IP仍为13.230.217.247，shutdown behavior=stop。经既有可信SSH核对并执行disable --now，keepsite与旧memoverse的auto-stop.timer均disabled/inactive，没有systemd手动关机计划。应用、Nginx、Redis active，内部health正常，固定IP绑定域名的公网HTTPS 200/TLS校验通过。

自动发布timer保持enabled/active。发现root worker旧实现按58分钟减uptime，常开48分钟后会永久跳过更新；源码改为读取真实timer及手动shutdown计划，无计划时无期限，读取异常fail closed，原准备/激活十分钟保护及数据/锁/校验/回滚保留。34项本地测试和独立审查通过。管理脚本源码提交35aab39后已单独备份并原子安装到 `/opt/keepsite/admin/pull-release.py`（root:root 0644），SHA256为27a0eab93e17757586c413844fc8bc7045246c5072f032b1604860d2bcdced22；旧副本在 `/opt/keepsite/host-backups/always-on-35aab39/pull-release.py.before`。真实root运行remaining()返回无期限，自动发布timer恢复enabled/active；真实拉取遵守原候选失败次数，返回candidate_failed_twice，未清空次数或强制切换。

本次开机时，已发布main候选0522594自动准备返回prepare_failed，线上保留5b8e35d；这是另一个发布准备问题，未清空attempts、未强行切换或删除失败目录。旧日期各节仅为历史事实，现行启停策略以本节和运行表为准。验收结束不自动停机；后续停止或重启仍需用户明确要求。

## 2026-10-25 自动发布管理组件安装与磁盘清理

用户选择第三种自动部署方案，持续授权 main 经检查后由 CI 构建、EC2 开机/每五分钟拉取制品；不自动合并 PR、不自动开机、不调整 58 分钟关机时间。实现提交 81ca045，SDK 客户端显式关闭修复 a07db35；root 管理组件已安装，源代码和发布工作流仍在 PR #11，工作流合入 main 前尚不能宣称 GitHub 自动发布已启用。

独立 IAM Policy Autopilot 从两段实际 SDK 代码生成基线并收窄到私有桶 deploy/keepsite/* 前缀。EC2 角色新增 KeepsiteDeploymentRead（GetObject、受 prefix 限制的 ListBucket），原媒体权限保留；新增 keepsite-github-main-publisher（GetObject/PutObject/受 prefix 限制 ListBucket），无删除、ACL 或 KMS 权限。OIDC audience=sts.amazonaws.com，实际 immutable subject 只信任 repo:YouXiangyu@148185441/network-coding@1423372245:ref:refs/heads/main，没有长期 AWS 密钥。源码、helper、SDK 管理 venv 均在 root-owned /opt/keepsite/admin，不从业务可写环境加载。

keepsite-autodeploy.timer 已 enabled/active，OnBootSec=2min、OnUnitInactiveSec=5min；首次真实 S3 检查返回 no_candidate。当前已验证 v0.1 发布包另存为部署前缀基线，在实例上完整读取并校验 12812800 bytes 和 SHA256=14fb797e37e9786be774db78f33c0cb57411066ec936c2d4d9608192177331c2 后写 latest.json，指向已运行 5b8e35d，仅供验证，不切换业务版本。随后临近关机时返回 shutdown_window，证明窗口保护生效；原 auto-stop 到期仍为 2026-10-25 23:59:53，未延长。尚未验证 GitHub OIDC 首次发布和开机后候选自动激活，须工作流合入 main 后继续核对。

worker 与 publisher 已独立审查，20 项定点测试通过，含哈希拒绝、无更新不重启、准确 main/workflow/App/check suite 门禁、两次失败限制、认证健康、enable 失败重试、prepare 后重新核对十分钟窗口及 SDK 关闭。首版不自动删除任何 release；空间不足停止。源代码已提交推送，最新提交 CI 须重新核对，不能沿用旧 head 的结果。

用户另明确授权删除用不到的历史内容。核对旧 memoverse 服务 inactive/disabled、当前所有可读进程 cwd/exe/fd/maps 无目标引用后，删除 /opt/memoverse/releases 下五个已核验旧发布、旧 current 链接及 /opt/memoverse/shared/cache（旧 3D 依赖/模型/安装缓存），并清空 apt 下载缓存。当前 keepsite 5b8e35d、上一回滚版 810f900、keepsite 共享缓存、原票、数据库、各数据备份和旧 initial-template 均保留。10 GiB 卷的根文件系统约 8.65 GiB，当前应用连依赖约 128 MiB；主要旧占用来自系统、2 GiB swap、历史发布及旧模型缓存。释放约 2.02 GiB，安装管理 SDK 后可用约 3.20 GiB（3440336896 bytes）。清理证据在 output/autodeploy-2026-10-25/disk-cleanup.json，没有扩大到 S3 用户媒体或其他云资源。

## 2026-10-25 再次开机与自动部署方案评估

用户明确要求再开机一次，并提出 main 更新自动部署、比较 GitHub Actions 与 Linux cron 的方案。通过官方 AWS MCP 核对账户和实例后启动同一 keepsite 实例；本次 LaunchTime 为北京时间 23:01:48，后续状态检查 2/2 通过，固定 IP 仍为 13.230.217.247，DNS、应用、Nginx 和开机 publish 均正常，HTTPS 200 且证书校验通过。实际应用仍为 v0.1 5b8e35d，未合并 PR #11 或切换应用发布。

原 keepsite-auto-stop.timer 本次到期北京时间 2026-10-25 23:59:53，未延长或重置。已验证关机后固定 IP/DNS 保留及再次开机恢复访问。状态和期限仅代表此次核验，后续仍现场查询。

在该评估时点（后续安装见上节），自动部署尚处于方案评估，尚未安装 cron/timer、GitHub runner 或自动发布工作流，未新增 GitHub/AWS 部署身份或权限。服务器约 2 GB 内存、根盘剩余约 1.3 GB，已有 Git 但没有 Node/npm；不宜把频繁前端构建放在此机器。推荐方向为 CI 构建准确 main 提交的同源制品，服务器开机及定时仅检查成功制品、有更新才准备并激活，复用现有哈希、锁、健康检查与回滚。3 分钟轮询可行，建议 5 分钟；具体自动部署实现与首次启用仍待后续完成，不把建议视为已安装。

## 2026-10-25 片名规范与同名最新策略（D-082，开发分支）

用户明确调整规则：VLM 的片名去除 2D/3D、中文版/英文版等放映元信息，保留第二部/第三部/第四部、数字续集及 Part II；同名电影默认选最新上映作品。这一决定取代本日较早“同名全部保持歧义”的策略，产品规格更新为 v0.23、D-082。

实现提交 `3d0233f1fd800e96cd76fa3faa77cfe84b235bae`：更新千问提示，五字段原始校验通过后清理完整末尾元信息；海报检索复用同一轻量函数，用户手工字段保持原值。TMDB 先收集所有片名/原名精确命中，无精确命中才验证最多 8 个候选的完整别名集合；不按搜索前几条抽样。显式年份及观影年份上限筛选后选唯一最新完整上映日期；缺失/非法日期、最新日期并列或最新作品缺海报时保留原票，不退回旧电影。27 条两页“奥德赛”夹具可选择 2026-07-15，同年较早、旧作品、热度和结果顺序不改变选择。

独立代码、字段边界与文档审查均通过。定点识别/海报/处理 206 项通过、2 项本机真实 Redis/链接能力跳过；完整本机后端 656 项通过、7 项明确跳过，安全 XML 在 `output/fixed-ip-2026-10-25/`。另用现有千问配置运行两张合成票面：奥德赛（2D 英文版）输出奥德赛；示例电影第三部（3D 中文版）保留第三部，均通过隔离识别链。此为合成样本，不是实际用户原票准确率或真实海报下载验收。没有改用户票根或重新入队。

仍在 PR #11 的 `codex/fixed-ip-and-poster-query` 分支，未合并或部署；线上应用仍是 v0.1 `5b8e35d59cd1d4c9f08bfc6c5075744c3e7dec2e`。APK 使用域名 `https://keepsite.space`，固定 IP 和本次纯后端规则不要求重新发 APK。

用户询问网站不可达时，2026-10-25 北京时间 22:19:38 经官方 AWS MCP 只读核对账户、实例、EIP 三项 API 均成功：实例 stopped，原因为 InstanceInitiatedShutdown，与原 22:15 自动关机规则一致；固定 IP 13.230.217.247 和 association 保留。公网 DoH 返回 A=13.230.217.247、TTL 60，HTTPS 连接超时为已停机的预期现象。已验证正常停机后 IP/DNS 保留，本次未重新开机，不能宣称完整停机/再开机周期已验收。

## 2026-10-25 固定 Elastic IP 与电影制式排查

用户明确决定使用固定 IP。已在东京账号 `125647512944` 分配并绑定 `13.230.217.247`，allocation `eipalloc-012aaafbbd3622359`、association `eipassoc-02d09de9926cec3aa`，准确关联 keepsite 实例 `i-0e9ba9bc6f4b1c019` 和 ENI `eni-03ecbb87b6f13ccc7`。旧自动公网地址 `43.207.138.243` 已被替换，不再用于连接。固定地址保留期间（包括停机）按当前公开价格 0.005 USD/小时计费，30/60 天约 3.60/7.20 USD，税费与抵扣另计；释放需另行明确授权，不能为清理自动释放。

DNS 源码修改在 `efbd6c9947bae7308c7ea018ba2e9842168c86d6`：keepsite-ddns.service 删除 ExecStop withdraw，保留开机 publish；28 项 DDNS 测试通过并经独立审查。线上安装前备份 `/opt/keepsite/host-backups/fixed-ip-20261025-bc71a2e9/keepsite-ddns.service.before`，安装后 systemd-analyze verify/daemon-reload 通过，实际 ExecStop 为空。旧 memoverse-ddns 服务现场 inactive/disabled，未动旧文件或 timer。新 IP 通过既有严格 SSH 主机校验；显式 publish 返回 published_update，两个 Cloudflare 权威 NS 与 1.1.1.1 均读回 A=`13.230.217.247`、TTL 60；新 IP HTTPS 与本机系统代理域名访问均 200，证书校验通过。DNS-only 模式与受限 Token 保留。

58 分钟自动正常关机策略保持，本次 timer 仍到期于北京时间 2026-10-25 22:15:00，未启动/重启/延长 timer，也未重启实例。关机后应继续保留 A 记录并停止网站服务；本次未为了测试提前关机，尚不能把配置核验写成完整停机/再开机实测。以后停机验收应确认 stopped、EIP 仍绑定且 A 记录保留；不得沿用旧“停机撤 DNS”规则。当前应用仍是 v0.1 `5b8e35d59cd1d4c9f08bfc6c5075744c3e7dec2e`，本次仅按用户授权更新独立主机 DNS 配置。

另按用户报告只读排查“奥德赛 (2D)”：票根和作业保存的 VLM 标题均包含 (2D)，来源为 ocr（历史类别名），任务 no_match/error=null、无海报，证明此次票面识别已成功。使用线上 TMDB 配置仅查询公开电影元数据：带后缀 0 条，纯“奥德赛”27 条，包含多条纯同名电影及两条 2026 年记录。制式后缀影响搜索，去掉后仍存在身份歧义，不能按排名/热度猜片。没有发送用户图片、修改票根、重新入队或调用付费识别模型。

海报边界修复保留存储标题，只从查询身份剥离尾部括号完整 2D/3D，保留年份与多电影拒绝规则；修复在开发分支，未发布服务器，不宣称这张同名电影已经选图成功。海报/处理定点测试 88 通过、2 项平台/真实 Redis 跳过；补充空/超长边界后海报与 DNS 74 通过及 30 子测试通过。安全证据在本机 `output/fixed-ip-2026-10-25/`，不记录任何凭据。

## 2026-10-25 v0.1 发布与线上千问切换

用户明确授权合并当前 PR、发布 v0.1 APK/标签并部署主线，并在 GitHub Codex 审查一直运行时明确取消本次等待要求。PR #10 先合入 PR #9，PR #9 以 merge commit `5b8e35d59cd1d4c9f08bfc6c5075744c3e7dec2e` 合入 main；其内容与已验证组合 head `31a58b1d6248b1b268fec46bbfa0faea7a8e8ad8` 相同，Backend、Frontend、Android、deployment-recovery 共八项 CI 均成功。本次是用户明确例外，不将仍在运行的 GitHub Codex 审查写成通过，也不修改后续默认合并流程；实现阶段独立审查已完成，本次临时验收脚本另经子代理只读复核。

附注标签 `v0.1` 已推送并读回核对，指向上述应用提交；保留 `v0`。正式 [GitHub Release v0.1](https://github.com/YouXiangyu/network-coding/releases/tag/v0.1) 于北京时间 21:26:18 发布，包含 `keepsite-v0.1-android-debug.apk`、`SHA256SUMS.txt` 和 `apk-verification.json`，远端大小和 SHA-256 均读回一致。APK 为 versionName 0.1.0 / versionCode 2，沿用既有开发证书、debuggable，API 为 `https://keepsite.space`，不是正式商店签名包。主线重新构建通过，Android 源树与已完成 56 项 JVM 测试及 Lint 的组合版本一致。真实问题 HEIC、API 26/27 和完整双真机矩阵仍待用户验收，不把合成票面验证作为真实识别准确率证明。

原配置维护开机已按 58 分钟规则自动停止；用户对上次延长的回答以“审查需要 EC2”为条件，该条件不成立，未延长。本次为已授权部署重新启动同一实例，2/2 状态检查通过，核验公网地址 `43.207.138.243`。当次 `keepsite-auto-stop.timer` enabled/active，OnBootSec=58min，正常关机到期北京时间 2026-10-25 22:15:00，shutdown behavior=stop，未延长或重置；后续状态/IP 必须现场查询。SSH 通过已信任的 `memoverse-i-0e9ba9bc6f4b1c019` 别名严格校验，本机新别名尚未登记，不关闭主机校验。

通过 `scripts/deploy-ubuntu.ps1` 先 prepare-only 后激活；实际 current 链接及 keepsite MainPID cwd 均为上述应用提交，NRestarts=0。配置回滚信息为 `/opt/keepsite/activation-backups/activation-2TrtNVB1`。切换前 SQLite online backup 与完整性/FK 检查通过，新备份 `/opt/keepsite/predeploy-backups/v0.1-20261025T132117Z-33c3735d`（root:root，目录 0700、文件 0600）；此前有效备份仍保留。一次失败尝试留下的准确空目录已用 rmdir 清理，未扩大删除。

新发布运行环境没有 RapidOCR、ONNX Runtime 或 backend.ocr，仅使用千问 VLM；旧模型缓存及旧发布用于回滚而保留。使用实际发布代码、服务身份和现有受限环境完成合成票面五字段识别（约 2.291 秒），无真实用户照片上传。HTTPS 页面/health、HTTP→HTTPS、匿名票夹/媒体/备份 401、临时空账号登录与 processing capability、退出均通过；两轮临时 Cognito 身份与自身空元数据已清理，无 QA 票根/S3 对象。原 2 个用户、3 张票根、4 个资产及数据库完整性保持。首轮验收受本机代理/虚拟 DNS 的 198.18.* 地址影响，后续仅在验收进程绑定已核实实例地址并保留 TLS 域名/证书校验，不修改系统 DNS。

本机安全证据集中于 `output/release-v0.1/`，凭据不入 Git 或 APK。此节作为发布后的运行记录单独提交，不改变 v0.1 应用代码，不为文档记录制造额外线上版本；线上应用与标签的源码提交保持一致。保留 EC2 供用户验收，到期正常关机；代理验证通过不等于用户确认提前停机。

## 2026-10-25 千问识别配置与独立联调（未发布应用代码）

用户明确以本人北京百炼工作空间的 `qwen3.7-flash` 替换本地 OCR（D-081），并授权将提供的 Key 配置到本机与 EC2。Key 仅保存于本机 `.cache/server/keepsite-qwen.env`（当前用户与 SYSTEM 访问，Git 忽略）及服务器 `/etc/keepsite.env`（root:root 0600），不记录值或哈希。配置项为 `KEEPSITE_QWEN_API_KEY`、`KEEPSITE_QWEN_BASE_URL`、`KEEPSITE_QWEN_MODEL`；本机文件按后端 README 显式加载到进程，不全局写入注册表。浏览器核对了官方模型页和工作空间调用示例，保留原“免费额度用完即停”设置。

本机手工兼容接口、源码识别适配器的 45 秒隔离进程、EC2 keepsite 服务身份均完成一次合成票面五字段调用验证；这些是单样本连通与结构验证，不是实际票据准确率或性能基准。安全明细在本机 `output/qwen-recognition-2026-10-25/`。服务器测试临时客户端已移除，没有写业务库、上传用户照片或更改 S3/Cognito/TMDB 配置。

本次仅为配置维护启动 `i-0e9ba9bc6f4b1c019`，状态检查 2/2 通过，核验时 IP 为 `13.114.44.30`。`keepsite-auto-stop.timer` enabled/active，仍为 OnBootSec=58min，本次到期为北京时间 2026-10-25 19:03:16，未延长或重置；实例 shutdown behavior 已核对为 stop。后续状态和 IP 必须重新查询。

实际 `/opt/keepsite/current` 仍指向 `810f900cd6f3d664cf96af3095b44a5bbea197ff`，没有切换应用发布链接或手动重启应用服务。千问新代码须完成独立审查、测试、提交及后续明确授权发布后才进入生产流水线；不能把凭据已配置写成线上 OCR 已替换。旧 CPU 模型、依赖副本、数据库及回滚发布均保留。

## 2026-10-25 V0 基线与测试 EC2 清理

用户确认当前版本为 V0。附注标签 `v0` 已推送并读回核对，指向 `main@2cb7b06b73cc4adbb6a42320872b022635489cec`；后续修复从该基线继续。

用户明确确认两台旧测试实例及各自根磁盘均无需保留数据，允许永久删除、不创建快照。东京账号 `125647512944` 下的 `i-0f636c3e4868d24d7`（t3.nano，名称含 test）和 `i-06f3d9b03ffbf42aa`（未命名 t3.micro）已终止；读回均为 `terminated`。两块随实例删除的 8 GiB gp3 卷 `vol-07f1c7efbe59aaf5d`、`vol-081d1d6d77d3f04db` 按 volume-id 过滤查询结果为空。执行前核对账号、停止状态、无实例角色、准确卷映射、DeleteOnTermination 和无 Auto Scaling 归属；没有扩展删除安全组、密钥或其他云资源。

keepsite 的 `i-0e9ba9bc6f4b1c019` 与 10 GiB 卷 `vol-0bb6aa01805d28c75` 保留，清理后实例读回为 `stopped`。本次未启动、部署或更改其 58 分钟自动关机策略，也未改 S3、Cognito 或业务数据。清理明细保存在本机 `output/aws-test-cleanup-2026-10-25/`，不纳入 Git。

当日 AWS Pricing API 核实东京 gp3 容量价为 `0.096 USD/GB-month`。删除 16 GiB 测试磁盘预计减少抵扣前容量费用 `1.536 USD/月`，keepsite 10 GiB 约 `0.96 USD/月`；实际按持有时间、抵扣和税费结算。该估算不是新增收费或全部云资源月费用承诺。

## 2026-10-25 阶段收尾与用户试用反馈

当前进入主要开发完成后的测试、debug 与修复阶段，不把这一结论等同于所有文档验收项完成。2026-10-24 后续已在连接的手机安装 `io.github.youxiangyu.keepsite`，确认前台为新包，票夹及《流浪地球2》海报正常显示；旧应用及数据保留。2026-10-25 用户反馈对两台手机简单使用后感觉没有明显问题，记录为用户简单试用反馈，不据此宣称并发修改、断网重连、跨网络和全部双真机矩阵已完成。

下节是 2026-10-24 发布当时的核验记录，其中运行状态、IP、剩余时间和待验收事项均有时间范围，不代表当前实时状态。此次 Git 收尾不启动、停止或部署服务器，不修改密钥或用户数据；正式签名与升级分发、完整边界场景及长期可用性安排仍按后续需要处理。
## 2026-10-24 最新主线发布与实际迁移

用户明确授权合并 PR #6 并发布最新 main。最新 head `f55dc6d` 的 Backend、Frontend、Android、deployment-recovery 均成功（一次 PowerShell 测试超时已定点重跑通过），Codex 对同一 head 完成审查且无发现。合并后的 `main@810f900cd6f3d664cf96af3095b44a5bbea197ff` 已正式运行；`current` 与实际 MainPID cwd 核验一致，重启次数 0。

本次实例 `i-0e9ba9bc6f4b1c019` 已开机，公网 IP `52.196.89.220`；这是本次核验值，后续操作仍须实时查询。`keepsite.service`、Nginx、Redis、`keepsite-ddns.service` 均 active。新 `keepsite-auto-stop.timer` 已启用并核对与旧 timer 完全相同的本次开机期限：北京时间 2026-10-24 23:53:26，未延长或重置。旧应用、DDNS 与旧 timer 已停用自启动。

实际运行目录已切为 `/opt/keepsite/current`、`/var/lib/keepsite-v3` 与 `/etc/keepsite.env`。原 `/var/lib/memoverse-v3`、原发布与配置保留。迁移前的 1 个账户、1 张票据及原图引用核对保留，S3 原对象通过校验，认证库完整迁移，账户 ID 未变化。备份位于 `/opt/memoverse/predeploy-backups/keepsite-810f900-20261024T1455`，激活回滚记录位于 `/opt/keepsite/activation-backups/activation-Xbu3i4ae`。新系统接受写入后不得直接回退到过时的旧数据库。

TMDB 只读令牌已从本机 `.cache/server/keepsite-tmdb.env` 安全配置到服务器 `/etc/keepsite.env`（root:root 0600），实际进程已确认启用 TMDB。以 keepsite 服务身份完成真实电影检索和 780×1170 海报下载/解码、OCR 模型检查、Redis ping 及原图对象校验；未把 AWS 本机 root 登录凭据上传到服务器，应用继续使用实例角色。Cognito/S3/Cloudflare 原凭据及资源 ID 保留，未创建或重命名云资源。

源站和服务器公网 HTTPS 200、证书校验通过、HTTP 跳转正常；匿名 session 显示邮箱/Google 均启用，票夹及账户绑定接口拒绝匿名访问。实际用户登录、双登录方式绑定和旧票据重新处理仍待用户验收。手机尚未安装新包，旧包使用旧协议，测试新版原生功能需要安装 keepsite 包；保留旧应用和未同步草稿。候选端口已关闭，本次候选数据副本及上传临时密钥已清理；正式数据、模型、release 和回滚备份保留。机器剩余磁盘约 1.4 GB。

本机详细发布证据 `.cache/server/deploy-keepsite-20261024.json`；以下旧名称与状态是历史定位，不得替代本节与实时核验。
## 2026-10-24 改名前的迁移计划（历史）

用户明确要求软件及技术标识统一为小写 `keepsite`，并确认执行显式完整迁移。当前源码目标：Android `io.github.youxiangyu.keepsite`、`KEEPSITE_*` 环境变量、`keepsite.sqlite3`、`keepsite.service`、`keepsite-auto-stop.timer`、`/opt/keepsite`、`/var/lib/keepsite-v3`、`/etc/keepsite.env`。数据复制与验证工具为 `scripts/migrate-keepsite.py`，迁移步骤见 `docs/keepsite迁移.md`。

本节记录改名当时的计划。2026-10-24 晚间的实际切换见上文；原账户 ID 和 S3 对象归属没有因为改名而变化。下面旧名称、资源 ID、桶名、路径及验收记录用于定位真实旧环境与回滚，保留原文；禁止把旧资源值直接字符串替换后当成真实云资源。

## 改名前的历史运行记录

2026-10-24 视觉第二轮：Web `e6f414a`、Android `ce37eb1` 完成参考图的真错列、紧凑层次及搜索/排序，新增失败图片刷新和对比度回归。88 Web单测、56浏览器（含本机参考素材）、34 Android JVM、真机5项UI通过，Lint 0错误/13警告。Sol实现/独立审查，Astra定位并修正测试自动填充弹窗和旋转同步问题，未改生产权限或密码库。证据 [历史 visual-redesign-20261024.json](https://github.com/YouXiangyu/network-coding/blob/d23f04d886d7cd656c542c3f4bd69826906c8c55/docs/evidence/visual-redesign-20261024.json)，最新版包及截图 `.cache/visual-redesign-20261024/`。用户授权参考裁图仅用于隔离夹具，不提交素材、不改真实账号。延续PR #5和旧提交，不合并/部署。为用户查看保留本机4180视觉夹具及当前手机ADB reverse（仅本机预览、模拟身份/存储）；看完后可按 `.cache/m7-native-control.json` 的本轮归属正常关闭，不能把预览当生产服务。以下为此前交付记录。

最近更新：2026-10-24，北京时间。AWS CLI 重新登录并确认项目 EC2 stopped、无公网 IP；S3 版本控制与阻止公开访问启用、无 CORS，Cognito Google/COGNITO 与既有回调配置存在。只对一枚随机合成 S3 对象进行创建、校验和精准版本清理，未改云配置、未启动或部署。下方 2026-10-18 运行信息为历史定位，不能替代操作前查询。

2026-10-24 移动端阶段：Web 视觉改版 `7af2946`、传输完成确认修复 `dded2c1`；Android 两列票夹/图标底栏、360dp 输入框滚动坐标修复和明确选择真机的互通工具已实现。Web 最终 88 单测、54 浏览器、7 双浏览器通过；Android 34 JVM、Lint 0错误/10警告、模拟器三档9次UI、模拟器/单台真机CRUD及JNI双向传图通过。真机完整UI仪器测试最终3/3通过：Sol高思考子代理定位系统START_ABORTED，并仅在测试launch期间临时采用后台启动权限，finally释放，API29判断保留；生产代码及手机长期权限未改变。原断言、旋转与后台恢复均通过，独立审查通过，无需Astra。默认HTTPS debug APK与loopback制品在 `.cache/mobile-delivery-20261024/`，不是正式签名或上线验收。完整范围见 [历史 mobile-delivery-20261024.json](https://github.com/YouXiangyu/network-coding/blob/d23f04d886d7cd656c542c3f4bd69826906c8c55/docs/evidence/mobile-delivery-20261024.json)。用户已明确允许代理在当前手机安装和交互，第二台真机及最终体验确认尚未完成；历史“由用户执行”不限制本次已授权单台自动验证。`docs/UI_example/` 和 `output/` 保留且不入提交。以下2026-10-23段落为历史检查点。

2026-10-23 Git 交付整理：Web PR #4 已按用户明确授权以保留历史的 merge commit `6126bf50e5b2bf96e3bef1d2e842328cb7d7e0a8` 合入 `main`，本地与 GitHub 主线已读回核对。合并前最新 head `2ebd2b09959280c5d721e9a1503a6d1d392800c0` 的 `Backend tests`、`Frontend tests`、`deployment-recovery` 均成功，Codex 对该提交的审查已完成且无未解决问题。旧海报残留、恢复保护标记与迁移并发覆盖三项修复均有回归测试；最新 Linux 后端 CI 为 477 项及 11 子测试通过、无跳过。本次主线交付范围为文档与 Web M1—M6，包含 300 条记录的 540 个主读取任务及 20 张合成票据的真实 OCR 流水线。已验证文档分支 `docs/spec-and-dev-plan@df53192` 与 Web head 均为主线祖先，随后删除这两个本地/远端分支并清理专用测试工作树。旧浮雕分支的 10 个独有提交按用户另行授权保存在已推送标签 `archive/subject-relief-prototype-20261023`（指向 `0594620`），PR #3 已关闭、分支已删除，未合入新版。

原生 Android 工作继续保存在独立 `codex/android-native-progress` 的 M7 WIP 检查点，本次同步已合入主线的审查修复，不作为已验收交付。此前两个 4180 测试 APK、34 项 JVM 测试与 Lint 通过；后台闲置连接 EOF 已修复并通过相同 6000ms 场景复测。完整 UI 矩阵、原生 CRUD、Android↔Web 双向传图、默认 HTTPS 验收包和两台真机验收尚未完成。全量本地后端 472 项及 11 子测试通过、5 项明确跳过；随后测试夹具定点 4 项通过。准确边界见开发计划、Android README 与 [历史 android-m7-checkpoint-20261023.json](https://github.com/YouXiangyu/network-coding/blob/d23f04d886d7cd656c542c3f4bd69826906c8c55/docs/evidence/android-m7-checkpoint-20261023.json)。`a2cb349` 的 Android、后端及部署恢复 CI 通过，前端任务因依赖准备耗时而触及 20 分钟上限，未报告为通过；同步后的验证以进度分支最新提交为准，Web PR 的检查不能代替 M7 验收。本次 Git 整理不恢复大规模功能联调；临时模拟器、本机夹具和自建 ADB 已关闭，个人新增的 `docs/UI_example/` 和既有 `output/pdf/` 保留、不夹带进代码提交。

产品方向仍为私有 S3 长期保存原票与海报、账号缓存、P2P 加速和服务器回退，服务端使用轻量 CPU OCR。以上本机结果使用合成数据、fakeredis 与本机/内存对象存储，不证明真实 S3、TURN、Cognito、跨网络或物理设备验收；免费 TURN 保持关闭。这些改动均未发布到 EC2。下列云资源位置仅供后续明确授权操作定位；旧模型、用户数据和回滚文件不得因文档或分支整理清理。EC2 非常驻时的信令与鉴权可用性仍按用户要求暂缓决定，本次不改变 58 分钟定时器、不启动或部署云资源。

## 位置与入口

下表是 2026-10-24 发布后的定位。实例是否仍在运行、当次公网 IP 必须现场查询，不能把表中的历史地址当成当前地址。云资源显示名没有随软件改名。

| 项目 | 已知值 |
| --- | --- |
| 项目 | keepsite / network-coding |
| 本机根目录 | `D:\100-code\110-Project\network-coding` |
| GitHub 仓库 | `https://github.com/ZhezhengJiuhan/keepsite_network-coding`，repository ID 1423372245；原network-coding地址为重定向 |
| 默认分支 | `main` |
| 改版前 Git 核验（2026-10-21） | GitHub `main` 为 `eb486c9`；当前工作分支 `docs/spec-and-dev-plan` 的改版前检查点 `d7945d8` 已推送并读回核对。检查点无源码改动；之后的文档提交以 Git 日志为准 |
| 本机技能入口 | `C:\Users\游翔宇\.codex\skills\keepsite-delivery`，链接到项目 `.agents/skills/keepsite-delivery` |
| 网站 | `https://keepsite.space` |
| AWS 服务 / 区域 | 普通按需 EC2 / 东京 `ap-northeast-1` |
| 实例 ID / 名称 / 可用区 | `i-0e9ba9bc6f4b1c019` / `memoverse-keepsite` / `ap-northeast-1a` |
| 规格 | `t3.small`：x86_64、2 vCPU、2 GB RAM；CPU credits 为 standard，避免 surplus credit 费用 |
| 系统与磁盘 | Canonical Ubuntu 24.04；10 GB 加密 gp3 根卷 `vol-0bb6aa01805d28c75`，旧 20 GB 卷已删除 |
| 最近运行状态 | 2026-11-05北京时间19:05至19:06经SSH核对准确实例，应用active/running、内部/公网health及首页HTTPS 200；两个auto-stop timer均disabled/inactive。此轮未查EC2控制面状态检查；操作前重新查询 |
| 最近应用运行提交 | 2026-11-05现场核对仍为 `32b4e0326ad6bdb1c0603049491b9a753e71ae81`，current与MainPID cwd一致、服务健康，自动worker确认current；与本次文档整理前远端main 823e4417不同。Cognito密码策略见10月26日历史记录，本次未重查 |
| 公网 IPv4 | 固定 Elastic IP `13.230.217.247`，allocation `eipalloc-012aaafbbd3622359`，绑定本实例。停机仍保留及计费；操作前仍核对绑定。此前动态地址仅供历史定位 |
| Launch template / 新建默认版本 | `lt-016bca8507ac81480` / `2`，根盘默认 10 GB |
| 安全组 / SSH key pair | `sg-0f472ac3891c65681` / `memoverse-ec2-20261017` |
| SSH 用户 | `ubuntu` |
| DNS | Cloudflare，A 指向固定 EIP，DNS-only、TTL 60。keepsite-ddns 开机 publish，2026-10-25 起正常关机保留 A；旧 memoverse-ddns 已核对 inactive/disabled。停机后读回确认地址保留 |
| 电源策略 | 2026-10-26 用户明确改为24小时持续运行；keepsite 与旧 memoverse 的 auto-stop.timer 均 disabled/inactive，实例关机行为保持 stop。停止或重启需用户明确要求 |
| S3 | 东京私有桶 `memoverse-media-125647512944-apne1`，Block Public Access、BucketOwnerEnforced、AES256、版本控制已启用 |
| EC2 实例角色 / profile | `memoverse-ec2-app-20261018`，只附着本项目实例；保留 `media/*`、`models/*` 的原 Get/Put 与 ListBucket 权限；新增 `deploy/keepsite/*` 的 GetObject 和 prefix 限制 ListBucket。不能写/删除部署制品，无 ACL、其他桶或 `ops/*` 读取授权 |
| Cognito | `ap-northeast-1_02QmwLnbG`（`memoverse-test-users`），Essentials，小范围测试 MFA OFF；邮箱验证码、短效令牌、刷新轮换与撤销已配置 |
| Cognito 网站客户端 / 登录域名 | `4eitpctiqil0pjgv0no8j1i8if` / `https://keepsite-125647512944.auth.ap-northeast-1.amazoncognito.com`；无客户端密钥，Google 与 COGNITO 已启用 |
| Google 登录项目 | `keepsite-auth-20261018`。控制台显示名仍是 `MemoVerse Login`，本次没有修改 Google 品牌。Web OAuth 只回调 Cognito 的 `/oauth2/idpresponse`，应用保持外部测试模式 |

管理端公网 IP 受 EC2 安全组 SSH 规则限制。连接失败先核对当前规则和管理端 IP，不直接放宽到所有来源。账户原有另外两台测试实例已按上方 2026-10-25 用户授权清理记录终止；该次授权不扩展到 keepsite 或其他资源。

## 本机与服务器路径

本机路径以项目根目录为基准；这些敏感文件不得加入 Git。

| 用途 | 路径 |
| --- | --- |
| 本机旧业务数据 | `backend/data`、`backend/data-v2` 保留不覆盖；不能直接作为 schema 3 运行目录 |
| 电影票代码默认目录 / 已发布数据 | 本机 `backend/data-v3`；2026-10-24 起服务器为 `/var/lib/keepsite-v3`，schema 3。旧 `/var/lib/memoverse-v3` 保留，不覆盖 |
| 最近已部署的账号目录 | `/var/lib/keepsite-v3`。旧 `/var/lib/memoverse-v2` 与 schema 1 的 `/var/lib/memoverse` 保留 |
| 初始化模板 | 本机 `.cache/initial-template-v1`。旧服务器模板 `/opt/memoverse/shared/initial-template-v1` 保留用于历史回滚；新版账号从空票夹开始，不使用该模板 |
| 本机网页 / API | `http://127.0.0.1:4173` / `http://127.0.0.1:8000` |
| SSH 私钥 / 已知主机 | `.cache/server/ssh/id_rsa` / `.cache/server/ssh/known_hosts` |
| SSH 主机身份别名 | v0.1 使用已信任的 `memoverse-i-0e9ba9bc6f4b1c019` 严格校验；本机 `keepsite-i-0e9ba9bc6f4b1c019` 尚未登记。均指同一实例，不得为改名关闭校验 |
| 站点测试账号与口令 | `.cache/server/access.json`，只记录位置，不读取或输出明文来做一般巡检 |
| Cloudflare DDNS 配置 | 本机 `.cache/server/cloudflare.json`；当前服务读取 `/etc/keepsite/cloudflare.json`。旧安装目标 `/etc/memoverse/cloudflare.json` 保留。Token 只允许本域名 DNS 编辑 |
| Google OAuth 凭据 | 本机 `.cache/server/google-oauth.json`，仅本机用户可读；已安全配置到 Cognito，临时 S3 传输副本已按版本删除并核验为空 |
| 应用环境 | 正式文件 `/etc/keepsite.env`；候选 `/etc/keepsite.env.next`。本机候选 `.cache/server/account.env.next`。含会话加密密钥，不输出或纳入 Git。旧 `/etc/memoverse.env` 保留 |
| DDNS 服务 / 程序 / 状态 | `keepsite-ddns.service` / `/opt/keepsite/admin/sync-cloudflare-dns.py` / `/var/lib/keepsite-ddns/state.json`。旧 `memoverse-ddns.service` 与 `/var/lib/memoverse-ddns/state.json` 保留 |
| 本机识别配置与历史模型 | 新源码使用 `.cache/server/keepsite-qwen.env`，依赖在 `backend/.venv`；已退役 CPU 模型 `.cache/ocr-models/ppocrv6-tiny`、旧 `.cache/models`、`.cache/anyimage`、`.cache/anyimage-deps` 保留，不作为新发布运行前置 |
| 部署入口 | `scripts/deploy-ubuntu.ps1`，`Server` 必填，默认计划模式，`-Execute` 执行；`-PrepareOnly` 只准备，`-EnvironmentPath /etc/keepsite.env.next` 与 `-NginxPath /etc/nginx/sites-available/keepsite.next` 指定候选配置；新机另加 `-InitializeHost` |
| 旧版一次性数据打包（已退役） | 旧 schema 1/3D 打包工具已移除；历史见清理前提交 `72d9b3d` 中的 `scripts/package-server-data.py`，不用于当前票根数据 |
| Linux 安装 / 识别配置 | `deploy/ubuntu/install.sh` 仅安装基本依赖；千问三项环境由受限文件单独配置，不自动写入凭据。新运行链不再准备 CPU/AnyImage 模型，旧生产版本事实见上文 |
| 发布目录 / 当前链接 | `/opt/keepsite/releases/<完整commit>` / `/opt/keepsite/current`。旧 `/opt/memoverse/current` 保留到切换前 |
| 服务器持久数据（最近已部署版本） | `/var/lib/keepsite-v3`。旧 `/var/lib/memoverse-v2` 与 `/var/lib/memoverse` 保留 |
| 服务器共享模型缓存 | `/opt/keepsite/shared/cache`。旧 `/opt/memoverse/shared/cache` 保留，新版不覆盖旧模型目录 |
| 应用服务 | `keepsite.service`，单 Uvicorn worker，`127.0.0.1:8000`。旧 `memoverse.service` 已停用自启动 |
| 自动关机 units | `/etc/systemd/system/keepsite-auto-stop.timer`、`keepsite-auto-stop.service`；源码在 `deploy/ubuntu/`，只启用 timer，普通应用发布不会修改或重置。旧 timer 已停用自启动 |
| Nginx 配置 | `/etc/nginx/sites-available/keepsite`。旧 `/etc/nginx/sites-available/memoverse` 与启用入口保留到回滚所需的范围 |
| 旧 Nginx BasicAuth 哈希 | `/etc/nginx/memoverse.htpasswd`，当前网站使用应用账号登录 |
| 本次激活回滚元数据 | v0.1 `/opt/keepsite/activation-backups/activation-2TrtNVB1`；数据备份 `/opt/keepsite/predeploy-backups/v0.1-20261025T132117Z-33c3735d`。此前 activation-Xbu3i4ae 及旧名称阶段备份保留，不混用 |
| TLS 证书与私钥目录 | `/etc/letsencrypt/live/keepsite.space` |
| TLS 配置脚本 | `deploy/ubuntu/enable-https.sh` |
| 日志 | `journalctl -u keepsite`；`/var/log/keepsite/`；本机 `.cache/server/`。旧 `/var/log/memoverse/` 保留 |

## 2026-10-18 及更早的运行记录

以下段落保留改名和本次发布之前的原始记录。其中的服务名、路径和“当前已停机”都是当时事实。

HTTPS 由源站 Nginx 使用 Let's Encrypt 证书提供，`certbot.timer` 续期并重载 Nginx。历史账号迁移阶段先 prepare-only，再以 127.0.0.1:8001 候选验证 Cognito/S3 后正式切换；本轮发布运行观测版本 `2e74f23`，真实 HTTPS 与匿名业务 API 401 通过。当前已停机，网站暂不可访问。旧 BasicAuth 配置保存在历史回滚备份。后续激活仍须先验证匿名拒绝和会话配置；回滚应先停止公共 Nginx、恢复并验证旧访问控制，再启动旧应用。自动 DDNS 只修改指定 A 记录，不擅自改变 Cloudflare 代理模式。

旧运行版本的 SQLite、原图和模型仍完整保留在原目录；新账号版本已使用 SQLite schema 2 与私有 S3，经鉴权后端代理文件访问。模板版本 `efc6dc4631e0466ed4de23463deb73a3b8e3b6f3af2bda57d7bf3e314dc14b5e`，73 个服务器文件逐一 SHA 验证通过（不含 source.sqlite3），权限 root:memoverse、目录 0750 / 文件 0640；18 图 / 18 模型与全部初始内容 ready。真实双账号隔离、私有文件、CPU 生成、备份、退出及刷新轮换均已验证。当前生成流程是官方 AnyImage MoGe2 CPU 推理加项目网格/GLB 导出；不是 Blender Bake Mesh，也不是 Lambda。2 GB 实例配置了 2 GB swap，应用 drop-in 设置 MemoryHigh=1200M、MemoryMax=1500M。

`61e6bd2` 的相同 commit、环境和站点配置重复激活曾返回 `Already active`，当时 MainPID 保持 `2314`。随后 `80d7681` 的真实浏览器 Cognito 退出回站与 Back 匿名保护通过。历史 Google 控制台核验应用为 Testing、测试名单含当前用户账号（个人邮箱不入 Git），当时仅验证授权跳转；用户于 2026-10-18 19:40 明确确认“Google 登录和邮箱收件都已验证”。临时 Cognito QA 账号使用 MessageAction=SUPPRESS，不作为邮件投递证据。历史清理与本轮清理分别记录，详见 [历史 EC2部署验收.md](https://github.com/YouXiangyu/network-coding/blob/d23f04d886d7cd656c542c3f4bd69826906c8c55/docs/EC2部署验收.md)。

本轮队列实测 processing=1 → ready=1；GLB 3,663,024 bytes，轮询 ready 109.005 秒，JSON 流水线 107.20122 秒包含下载、推理、校验、上传。MemoryPeak=830,328,832 bytes、Swap=0、OOM=0、NRestarts=0；健康公网往返最大 288.203 ms，不能解释为纯 API 耗时或容量上限。清理在应用停止后执行，两个 QA 业务账号及新增 asset/model/job 已删除，其他账号保持 1 user、17 collections、18 assets、18 models、0 jobs，QA 活动 session 为 0，integrity/FK 通过。四个精准 S3 key 的 versions/deleteMarkers 均清空，两个临时 Cognito 身份分别查询为空。共享模板及用户本人账号保留。本机本轮 credentials.json 已删除、验收浏览器页已关闭；没有新增业务数据备份，证据位于 `.cache/operations-acceptance/`。

## 启停与计费决策

- 2026-10-20 起，部署、启动或停止实例只在用户明确要求时执行；开发代理完成测试、提交与 PR 后停止，不自行发布或开机。
- 2026-10-26 用户明确改为现有 `t3.small` 全天持续运行；取消并禁用 keepsite 与旧 memoverse 的 auto-stop timer，取代 2026-10-18 的58分钟关机规则。停止、重启或恢复自动关机仍需用户明确要求，验收完成不自动停机。
- 后续开机核对两个关机 timer disabled/inactive。自动发布只依据真实关机计划执行窗口保护，没有计划时不因 uptime 超过58分钟跳过更新；管理脚本单独更新，应用发布不会覆盖。
- 发布前始终查询上述明确 instance ID 的状态和当次公网 IP；启动后等待状态检查及 DDNS 就绪。停机后确认 `stopped`、EIP 仍绑定且域名 A 仍指向该固定地址。不要用历史状态或 IP 驱动操作。
- 普通按需 EC2 停止后不再计计算费；2026-10-25 起使用的 Elastic IP 及 EBS 磁盘继续保留和计费。不得把停机说成完全零费用。
- 2026-10-17 AWS Pricing API 核验：`t3.small` 计算费 `0.0272 USD/小时`，动态公网 IPv4 `0.005 USD/使用小时`，当前 10 GB gp3 磁盘约 `0.96 USD/月`。实例与 IP 运行时合计 `0.0322 USD/小时`；税费、抵扣和额外流量另计。gp3 容量按秒折算、最低 60 秒，不按实际文件占用计费；未来报价重新查询。
- 旧 Lightsail `memoverse-keepsite`、`memoverse-keepsite-ip` 和部署公钥已删除；旧 IP `52.196.70.26` 已释放。新 EC2 已验收迁移完整性；本机 `.cache/migration-lightsail-ec2` 暂存目录删除被自动审批拦截，已交用户手动清理。
- 账户既有 5 USD 月预算提醒不等于金额硬上限，不自动调整预算。

来源：[EC2 状态与计费](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)、[公网 IPv4 计费](https://aws.amazon.com/vpc/pricing/)。

## 现有约束与文档

- 2026-10-23 GitHub API 核验：可靠性 PR #1、观测能力 PR #2 与电影票 Web PR #4 已合并。旧浮雕 PR #3 已关闭但未合并，代码以归档标签保留；其历史检查结果不用于验收新版。

- 2026-10-18 合并流程核验：`main` 已包含 PR #1 的解耦、可靠性修复及前后端 CI。当时 PR 和 main push 自动运行 `Backend tests`、`Frontend tests` 与 `deployment-recovery`；2026-10-22 的 M2 同时将分支触发扩至 `codex/**`，`f1e2039` 的三项检查均成功。Codex 仓库自动代码审查已设置为“所有 PR”“每次推送时”；这不自动批准或合并 PR。
- 同日读取 GitHub 设置：当前私有仓库没有 classic branch protection 或 ruleset；两类设置页面均提示当前套餐不会强制执行私有仓库保护规则。未创建无效规则，未改变仓库可见性或账户套餐。因此当前是代理遵循的合并检查流程，不能宣称平台已强制拦截；后续套餐或配置变化须重新核验。
- 根 `AGENTS.md` 与 `demo/AGENTS.md`：一般工作规则、响应式 Web 运行契约和账号隔离要求。
- `docs/项目定义与决策主文档.md`：当前电影票产品规格；`docs/开发计划.md`：实施工作包与验收顺序。旧产品文档、原始研究、五张设计图及旧 API 说明已按用户授权清理，通过改版前 Git 检查点 `d7945d8` 追溯。
- `deploy/ubuntu/README.md`：安装、发布与恢复流程。
- Lightsail 退役证据保存在上述 Git 检查点；该环境已退役，不能用于定位当前实例。
- [历史 EC2部署验收.md](https://github.com/YouXiangyu/network-coding/blob/d23f04d886d7cd656c542c3f4bd69826906c8c55/docs/EC2部署验收.md) 与 [历史 可靠性与解耦验收.md](https://github.com/YouXiangyu/network-coding/blob/d23f04d886d7cd656c542c3f4bd69826906c8c55/docs/可靠性与解耦验收.md)：保留旧实现的运行/测试证据与历史时点，不证明本次新功能已经实现或上线。
- 通用 Ubuntu 发布脚本会核验制品哈希与准备状态后复用同一 commit；未知目录或内容冲突停止，不自动删除。激活失败后依旧要核对回滚输出与真实运行状态，不能将尝试回滚等同成功。
- 当前没有统一 formatter。遵循现有风格，不放宽 Web 运行契约或扩散到无关代码。
- 2026-10-18 最新阶段已发布运行观测版本，19:40 用户明确确认 Google 登录和邮箱收件后完成精确 QA 清理，19:46 核验 stopped。58 分钟 timer 全程未改或延长；本轮未新增业务数据备份。历史阶段的 22 + 6 项、9 个模板合成测试目录以及 7 个认证/后端测试目录删除被自动审批拒绝，未绕过；该历史待清理记录不等于本轮 QA 未清理，清单集中在 [历史 EC2部署验收.md](https://github.com/YouXiangyu/network-coding/blob/d23f04d886d7cd656c542c3f4bd69826906c8c55/docs/EC2部署验收.md)。保留业务数据、模型、模板、正式凭据、当前准确发布制品、配置回滚元数据和验收证据。文档更新无需再次发布应用。
- DNS 限定一个实例管理一个域名。2026-10-25 起固定 EIP 模式在关机时保留 A，开机 publish 核对绑定。2026-10-18 动态地址阶段曾验证停机后 A 归零，仅为旧策略的历史证据。人工撤回或释放 EIP 须另行授权并同步域名，避免指向已回收地址。
