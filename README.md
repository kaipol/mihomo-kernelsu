# Mihomo FlClash WebUI · v1.2.18

Android arm64-v8a 的 **KernelSU / Magisk 模块**（ID `mihomo_flclash_webui`），FlClash 风格本机 WebUI，内置 Mihomo v1.19.35。模块不安装 APK，不启动常驻 Java 或 QuickJS 服务；通过原生 gVisor TUN 与 UID 策略路由接管名单应用流量。

> [功能亮点](#功能亮点) · [安装与首次使用](#安装与首次使用) · [页面与功能](#页面与功能) · [运行方式与架构](#运行方式与架构) · [管理接口](#本机管理接口) · [故障恢复](#故障恢复与卸载) · [更新日志](#更新日志)

## 功能亮点

| 能力 | 说明 |
|---|---|
| **TUN 透明接管** | 唯一捕获路径为 Mihomo native TUN `mfw-tun`，`stack: gvisor` 在用户态处理 TCP/UDP；`only` / `bypass` 名单通过 IPv4/IPv6、UID `uidrange` 策略规则在初始路由阶段进入 table 100（兼容 Android 自带 iproute2，不依赖 `ipproto`），直连网段经 `throw` 走系统路由；同时保留 mangle UID MARK 规则，不叠加 TPROXY 或 DNS NAT |
| **仪表盘** | 实时上下行速度曲线、出站模式（Rule / Global / Direct）、当前规则出站 IP 与属地、内网 IP、设备/内核流量统计 |
| **代理** | 策略组标签 + 两列节点卡；Selector / URLTest / Fallback 支持手动指定并回读实际出口；单节点和整组测速；测速目标可选预设或自定义 HTTPS；按“订阅 + 节点 + URL”持久缓存延迟 |
| **配置与订阅** | 在线订阅名称留空时自动读取远程标题（含 `Content-Disposition` / RFC 5987 / 百分号编码中文）；Android 系统文件选择器导入本地 `.yaml/.yml`；编辑、立即更新、自动更新周期、流量额度与到期显示；失败不覆盖旧缓存 |
| **应用访问控制** | 通过一次性 `app_process` + DEX 读取 PackageManager 标签和图标；按包名或 UID 维护名单；无法读取时回退包名与生成式标识 |
| **工具** | 请求日志、活动/历史连接、脚本与规则/规则集、Mihomo 内核更新（官方摘要校验）、本地加密备份与 WebDAV、TUN 接管开关、IP 属地查询、基本配置 |
| **安全与隔离** | 认证 CGI；订阅和脚本在隔离 QuickJS（chpst、UID/GID 9999、12 秒、128 MiB）中转换；候选 YAML 通过 `mihomo -t` 后原子提交并支持回滚；管理端口 9090 由双栈 `MFW_GUARD` 保护，仅本机使用 |
| **FlClash 风格** | 四页移动端界面、紧凑卡片、订阅卡片菜单、连接管理与流量图表；不依赖 APK，也不启动常驻 Java 服务 |

## 安装与首次使用

1. 先备份现有配置，停用其他透明代理模块、VPN 和占用相同端口的程序。确认系统存在 `/dev/net/tun`，并支持 `iptables` / `ip6tables` 的 mangle、MARK、owner、策略路由和双栈地址族查询；GKI/OEM 本身不保证这些组件组合可用。
2. 在 KernelSU 或 Magisk 管理器中安装 `dist/mihomo-flclash-webui-v1.2.18-arm64-v8a.zip`，不要解压、套文件夹或从 Recovery 刷写。重启手机。覆盖升级**不要先卸载**，订阅、密钥、脚本、分流名单和基本设置会保留。
3. 点击模块 **操作**，查看运行状态、面板地址和本机生成的 32 位十六进制密钥。仅在自己的手机输入密钥，不要分享操作截图。没有操作按钮时，可在授权的本机 Root 终端运行 `sh /data/adb/modules/mihomo_flclash_webui/action.sh`。
4. 用手机浏览器打开 **http://127.0.0.1:9090/ui/**；内核停止但管理服务仍在时，用 **http://127.0.0.1:9091/** 启动内核。不要使用其他主机名或把端口转发到局域网。
5. 「配置 → 添加订阅」填写 HTTPS 订阅链接（名称可留空自动识别）；也可切换“本地文件”，点“浏览本地 YAML 文件”打开 Android 系统文件选择器选择 `.yaml/.yml`，旧的 Download 目录绝对路径仍兼容。系统先下载/读取订阅、执行覆写并校验 YAML 与 Mihomo 配置，成功后才添加；失败不新增、不覆盖原有缓存。点击 **激活** 应用配置；无激活项时只运行 DIRECT 配置，不接管手机流量。
6. 激活后默认尝试开启 TUN 接管。可在「工具 → TUN 接管」查看 **已接管** 状态；首页只显示当前状态，不提供切换按钮。可在工具页关闭接管并保留面板与手动代理（默认 `127.0.0.1:7890`，以基本配置为准）。分流名单一行一个已安装包名或完整数字 UID，例如 `com.android.settings`，最多 512 条；包名按用户解析，包重装后请重新保存名单。

## 页面与功能

- **仪表盘**：固定两列卡片展示网络速度、出站模式、当前规则出站 IP/属地、内网 IP 和流量统计。IP 卡只经本机 Mihomo 混合端口请求回显服务，遵从当前规则，返回当前规则出站 IP/属地；直连模式或无法确认活动节点时跳过查询并说明原因；失败显式提示。模式的临时切换只在运行时生效，重载时回到基本配置的默认出站模式；重启会中断已有连接。
- **代理**：顶部横向策略组标签切换当前组，两列紧凑节点卡显示类型、延迟与当前选择。Selector / URLTest / Fallback 可手动指定成员，写入后回读实际出口，自动组可恢复自动选择。单节点与整组测速使用当前测速目标；「代理选项 → 测速目标」支持 Google / Cloudflare / Android 204 预设或自定义 HTTPS 地址，延迟历史按 URL 隔离；“测速中/排队”状态可见，绿色只代表所选测速目标的结果。延迟结果按活动订阅、节点和测速 URL 持久保存在浏览器本地，切换节点或页面后仍保留对应结果。
- **配置**：订阅以全宽卡片显示名称、类型/节点数、流量额度、到期时间与相对更新时间。卡片菜单（靠近屏幕底部时向上展开并避开底部导航与“添加订阅”按钮）可编辑订阅、立即更新、调整自动更新周期或删除（使用中订阅不可删除）。悬浮“添加配置”按钮打开添加流程。本地文件通过认证 CGI 上传到模块私有缓存，不依赖临时 URI 授权，最大 8 MiB，可重新选择同名文件替换缓存；在线订阅名称优先取自最终响应的 Profile 标题或 `Content-Disposition` 文件名，缺失时回退到 URL 主机名。
- **应用访问控制**：使用 PackageManager 的 `loadLabel()` 与 `loadIcon()` 批量读取标签、按可见列表分批加载图标；一次性 `app_process` + DEX helper 通过认证 CGI 按需返回结果，不安装 APK、不常驻服务。仅 `only` 名单为空时全部直连；`bypass` 名单表示排除项。
- **工具**：请求日志、活动/历史连接、资源（Mihomo 更新）、语言、主题、备份恢复、TUN 接管与访问控制从工具列表进入独立子界面；IP 属地查询为独立页面。内核更新依赖 GitHub，只覆盖 `data/mihomo`，可回退到随包内核。
- **脚本与规则**：保留附件原文 `script/override.js`，入口 `main(config, profileName)`；Tab 缩进，Ctrl+S 或按钮保存。保存时用激活订阅缓存重建；无激活项时只检查脚本可加载。只使用可信脚本。规则页展示内核 `/rules`，不是展开远程规则集内容；规则集页可查看 provider 并手动刷新。
- **连接**：按域名、进程、TCP/UDP 筛选，断开单条或全部连接；只有系统与内核提供进程名时才可按进程名搜索。页面隐藏后暂停流量与连接轮询。

输入应为 **Clash/Mihomo YAML**，非空且不超过 8 MiB；不包含通用 Base64 节点链接转换器。优先使用 `proxies`；支持 inline `proxy-providers`，拒绝 HTTP `proxy-providers` 和订阅指定的本地 provider 文件路径。卡片节点数是生成时静态 `proxies` 数量，不含内核运行后下载的动态节点；需要联网的规则集与动态节点即使 `mihomo -t` 通过也不代表远端可达。

### 基本配置

- `mixed-port`（默认 7890）、`allow-lan`（默认关闭）、局域网共享地址/客户端白名单与独立 `mfw-wifi` 监听（7892，仅 TCP），开启前需确认。
- Hosts（最多 128 条）、IPv6、域名嗅探、覆盖目标地址、进程查找、TCP 并发、统一延迟、Geo 内存占用、日志级别、测速超时、TCP 保活、DNS 遵循分流规则。
- DNS 默认遵循代理规则、禁用 DoH HTTP/3，代理节点域名 bootstrap 固定为 `223.5.5.5` / `119.29.29.29`，避免代理节点域名解析循环。`basic.json` 保存基本配置；损坏时读取保留原文件并允许检查默认值后手动修复。

## 运行方式与架构

安装目录 `M=/data/adb/modules/mihomo_flclash_webui`。`service.sh` 等待系统启动完成；`script/runtime.sh` 初始化 `$M/data`，启动 BusyBox httpd 与 Mihomo 核心。Mihomo 工作目录为 `$M/data`，仅把 `$M/ui` 追加到 `SAFE_PATHS`，不关闭安全路径检查。一个休眠等待的 shell 负责核心退出时撤销接管，不循环拉起崩溃进程；另有休眠式维护任务处理定期更新与统计，不持有唤醒锁，无常驻 JS 引擎。

- **配置转换隔离**：`script/runner.js` 与随包 js-yaml 在独立 QuickJS 进程中解析 YAML；由 BusyBox `chpst` 切到只含静态 qjs、runner 与解析库的目录及 UID/GID 9999，使用预打开文件输入输出，时间上限 12 秒、JS 内存上限 128 MiB。隔离失败不会回退到 Root 直接执行覆写脚本。隔离不是安装不可信代码的保证。
- **订阅兼容层**：只从订阅接收节点与节点提供器，保留覆写脚本的 DNS、分组与规则；运行时过滤显式回环节点、Windows `.exe` 进程规则及组内对应引用，改正 Loyalsoldier `.txt` 的 YAML 格式，移除 provider 自定义缓存路径。Windows 专用规则会被过滤；动态下载的规则集内容不经过该过滤层。
- **配置提交与回滚**：`script/manager.js` 生成候选 YAML，经 `runtime verify`（`mihomo -t`）通过后才原子提交缓存、索引、脚本和 `data/active_config.yaml`；通过 `PUT /configs?force=true` 和 `{}` 让核心读取启动时指定的文件。内核拒绝时回退，未完成事务在开机恢复；接管失败保留可管理配置并提示。内核更新先校验摘要再解压，失败可删除 `data/mihomo` 回到随包核心。
- **控制端口保护**：生成 `external-controller: 0.0.0.0:9090` 与 `external-ui`，用随机密钥与双栈 INPUT `MFW_GUARD` 限制访问；无法建立防护时不启动 9090。备用管理服务仅监听 `127.0.0.1:9091`。不要清空系统防火墙；第三方删除该链可能让 9090 对外可达。面板密钥只存当前浏览器会话，本地持久化文件受 Root 权限保护但不加密。
- **TUN-only 接管**：`allow-lan: false`、`mixed-port: 7890`；唯一透明捕获路径为 native TUN `mfw-tun`，`stack: gvisor`、`auto-route: false`、`auto-redirect: false`、`dns-mode: disabled`，启用 `dns-hijack: ['any:53', 'tcp://any:53']`。模块安装 pref 100、table 100 的按 UID 策略规则（`uidrange`，适配 Android 自带 iproute2-ss171113 不支持 `ipproto` 选择器的情况），让名单 UID 的 IPv4/IPv6 流量在初始路由查找阶段即选择 `mfw-tun`，与 Android VpnService 应用流量进入 tun 的时机一致；这避免 OEM `fw_OUTPUT` 中带 `-o wlan+` 的按 UID 过滤在 mangle 重路由前抢先匹配。原有的 OUTPUT UID MARK `0x80000000/0x80000000`（保留安卓 fwmark 其他位）与 fwmark 规则继续保留。table 100 为私网、回环、组播等直连网段添加 `throw` 路由，跳过 TUN 表后继续匹配 Android 原生策略路由；不安装 TPROXY listener、PREROUTING 投递或 DNS NAT。
- **名单与排除**：跳过 UID 0（含核心）、回环、组播与私网段（`10/8`、`172.16/12`、`192.168/16`、`100.64/10`、`127/8`、`fc00::/7`、`fe80::/10`，经 table 100 `throw` 路由保留直连）；`only` 只为名单 UID 生成策略规则并标记，`bypass` 排除名单 UID 后覆盖其余 UID；规则按 UID 生效，Mihomo gVisor 处理 TCP/UDP。默认脚本仅包含通用 DNS、规则集与直连网段，不含个人或特定校园/企业规则。只处理本机流量，不接管热点转发，也不是断网保护器。遇到 table 100 / pref 100 被占用或遗留未知链时拒绝覆盖；TUN 策略对象（链、UID 规则、fwmark 规则、路由）按本次 boot_id 记录所有权，支持回滚清理。
- **DNS 与分流**：Mihomo DNS 监听 `127.0.0.1:1053`，TUN 入站劫持 UDP/TCP 53；Private DNS（853）和 DoH/DoQ（通常 443）不属于 53 端口拦截范围。在线订阅下载优先用随包 curl 默认解析器直连，失败后尝试固定 DNS 直连及本机混合端口（默认 `127.0.0.1:7890`）代理；仅内网可解析的订阅建议导入本地文件，HTTP 链接不加密，建议使用 HTTPS。
- **与 FlClash 共存说明**：FlClash 的 Android VpnService 与本模块 native TUN 是两套接管路径，不能同时启用；请在两者中只启用一个。`script/tproxy.sh` 仅保留管理端口 guard、应用清单与旧 TPROXY 规则清理，`enable` 已被禁用。
- **架构参考**：[FlClash Android VpnService](https://github.com/concord-net/FlClash/blob/main/android/service/src/main/java/com/follow/clash/service/VpnService.kt)、[Mihomo TUN DNS hijack 文档](https://wiki.metacubex.one/config/inbound/tun/)。

## 本机管理接口

CGI：`http://127.0.0.1:9091/cgi-bin/api.sh?action=...`。面板统一发 POST，`Content-Type: text/plain`，请求为 JSON 并包含 `key`。原生客户端可用 `X-MFW-Key` 请求头调用兼容 GET：`list`、`script`、`bypass`、`activate&id=...`、`refresh&id=...`、`delete&id=...`；不从地址栏接收密钥。Mihomo REST 端口另用 Bearer 认证。CGI 检查 JSON 的 `ok`、`code`、`error`；并发修改可能返回 409。

| action | POST 字段 / 返回 |
|---|---|
| basic | 无字段读取基本配置、默认值和可选 Wi-Fi 地址；传 `settings` 与 `expected` 校验保存；损坏的配置可在页面检查后手动保存修复 |
| list | profiles、active_id、running、uptime、enabled、tun、tun_ready、warning、delay_timeout |
| add / profile-upload | 在线订阅：`name` 可留空自动识别远程标题，`type`（http/file）、`uri`，可选 `auto_update`、`update_interval`；本地选择器：`filename`、`content`（≤ 8 MiB），上传后缓存为本地文件订阅 |
| profile-edit | id、name、type、uri、auto_update、update_interval；编辑来源时先校验新来源 |
| profile-settings | id、auto_update、update_interval（3600–604800 秒） |
| usage / geo / public-ip / device-traffic | 内核历史 / 本地 IP 属地 / 当前规则出站公网 IP 与属地 / 设备网卡累计与今日、本月汇总；后两项仅支持认证 POST；直连模式或无活动节点时前端跳过 `public-ip` |
| apps / apps-list / apps-icons | 不传字段读取应用标签、包名、UID；传 `mode`（bypass/only）、`entries` 保存；图标按需批量加载 |
| backup / restore | `active_only` 可选 / `payload`、`keep_routing` 可选；本机加密与解密由浏览器完成 |
| webdav-upload / webdav-download | `url`、`user`、`password`、`filename`；上传加密备份 Base64 或下载密文，不落盘凭据 |
| core-info / core-update | 检查官方发行版 / `version`、`sha256`；只安装官方 Android arm64 且摘要匹配的核心 |
| activate / refresh / delete | `id` |
| script | 无字段读取；传 `script` 字符串保存 |
| bypass | 无字段读取；传 `bypass` 字符串数组更新 |
| tun | `enabled` 布尔值；`tproxy` 作为旧客户端兼容别名 |
| outbound-check | 经本机混合端口测试固定 204 目标并报告 TUN 就绪与名单模式 |
| reload / restart | 重新处理当前缓存 / 重启核心 |

## 故障恢复与卸载

如果显示「尚未初始化」，先确认已重启且模块已启用，再点一次「操作」。日志位于 **`/data/adb/modules/mihomo_flclash_webui/data/`**（需 Root）。`install.log` 表示安装脚本执行到最后；`service.log` 的 `入口=service`、`入口=completed`、`入口=action` 分别代表开机、开机完成和手动补启动；只有 `action` 记录说明之前没有可见的自动启动记录。`start.stage` 是最近初始化阶段；数据目录不可写时入口会尝试写入模块根目录的 `startup-error.log`。

排查只需提供「最近启动阶段」、启动退出码、内核/管理服务状态和失败提示。**不要发送「管理密钥」或整个操作页截图**。9090 未就绪但管理服务已运行时可用 9091 备用页。`TUN：未接管` 只表示当前未安装本模块 TUN policy，不等同于模块未初始化。

首选在面板关闭 TUN 接管；无法访问面板时，仅在自己的手机 Root 终端运行：

```sh
M=/data/adb/modules/mihomo_flclash_webui
sh "$M/action.sh"
sh "$M/script/tun.sh" status
# 持久关闭 TUN 接管并立即撤销本模块流量规则；不停止本机面板
touch "$M/data/tproxy.off"
sh "$M/script/tun.sh" disable
```

恢复接管用面板开关；`tproxy.off` 是为既有安装保留的历史标志名。`script/tproxy.sh` 只用于清理旧 TPROXY 规则，不要用它替代 `tun.sh disable`。必要时在管理器停用模块并重启，或执行 `sh "$M/script/runtime.sh" stop` 后重启。不要使用 `iptables -F` 或清空系统路由表。诊断查看 `$M/data` 下的 `service.log`、`httpd.log`、`core.log`、`cgi.log`、`transform.log`、`check.log`、`worker.log`、`firewall.log`；日志可能包含 URL 或节点信息，分享前先脱敏。卸载会停止本模块进程并撤销自有规则，模块数据由管理器移除。

## 离线构建与上游二进制

项目已包含上游依赖和预构建 `bin/appmeta.dex`。在项目根目录的 Linux / macOS shell 或 Windows Git Bash 执行 `bash build.sh`，需要 Python 3.9+ 与 `sh`，不需要 Node、Gradle、NDK 或 APK。若要从 Java 源码重建 DEX，另需 JDK 8+、Android SDK platform API 36 与 build-tools 36.0.0：

```sh
ANDROID_SDK_ROOT=/path/to/android-sdk sh tools/build-appmeta.sh
bash build.sh
```

`tools/android/MfwAppMetadata.java` 只依赖 Android framework，使用 `app_process` 的系统上下文调用 PackageManager；构建脚本不下载依赖，目标系统对隐藏跨用户上下文 API 的访问尚未验证。

输出 `dist/mihomo-flclash-webui-v1.2.18-arm64-v8a.zip` 和 `.zip.sha256`。构建只收录白名单文件，不带 `data/key`、订阅缓存、日志、临时文件、主机验证器或构建工具。`script/override.js` 为通用默认模板；覆盖升级会保留用户已有脚本，请勿在仓库或默认模板中写入个人规则、密钥或私有订阅。`tools/inputs.sha256` 固定落盘依赖摘要，`tools/fetch.py` 固定原始下载摘要；缺少依赖时用 `bash build.sh --fetch`。若修改 Java helper，先重建 `bin/appmeta.dex`，校验不通过不要跳过。

| 依赖 | 下载与放置 |
|---|---|
| [Mihomo v1.19.35](https://github.com/MetaCubeX/mihomo/releases/download/v1.19.35/mihomo-android-arm64-v8-v1.19.35.gz) | gunzip 后放 `bin/mihomo`；Android 系统 `/system/bin/linker64` + libc/liblog/libdl，非完全静态 |
| [QuickJS-ng v0.18.0](https://github.com/quickjs-ng/quickjs/releases/download/v0.18.0/qjs-linux-aarch64) | 原名重命名为 `bin/qjs`；静态 AArch64，需支持 `--std`、`--script` 与 `os.exec` |
| [BusyBox 1.38.0](https://github.com/thejjw/busybox-static/releases/tag/v1.38.0) | 从 aarch64-linux-musl 包提取 `busybox` 到 `bin/busybox`；需含 httpd、CGI、flock、chpst，不能替换为任意精简版 |
| [curl 8.24.0](https://github.com/stunnel/static-curl/releases/tag/8.24.0) | 从 linux-aarch64-musl 包提取 `curl` 到 `bin/curl`；内嵌 CA，支持 `--dns-servers` |
| [js-yaml 4.3.3](https://www.npmjs.com/package/js-yaml/v/4.3.3) | `package/dist/js-yaml.min.js` → `script/js-yaml.min.js` |
| [MetaCubeX geodata](https://github.com/MetaCubeX/meta-rules-dat/releases/tag/latest) | 2026-12-14 快照：`country-lite.mmdb` → `data/Country.mmdb`，`country.mmdb` → `data/Location.mmdb`，`geosite.dat` → `data/GeoSite.dat`；latest 滚动更新，摘要变化会拒绝下载，请保留项目内已校验副本 |
| [Magisk 安装入口](https://github.com/topjohnwu/Magisk/blob/v30.6/scripts/module_installer.sh) | `META-INF/com/google/android/update-binary`，配合 `#MAGISK` `updater-script` |

上游代码与构建来源见链接及 `licenses/`；BusyBox 对应源码为 [busybox-1.38.0.tar.bz2](https://busybox.net/downloads/busybox-1.38.0.tar.bz2)，配置见 `licenses/busybox.config`。本包面向个人设备；再次分发前请遵循各组件许可，提供对应源码与声明，并检查个人覆写规则内容。

## 验证范围

主机可用同版本受信任本机二进制运行 `python -I tools/smoke.py /absolute/path/to/qjs /absolute/path/to/mihomo`。仅对自己信任的 `override.js` 运行主机检查；主机验证器不运行 Android 隔离脚本。它覆盖管理逻辑、脚本转换、Windows 规则与回环节点过滤、离线 IP 库、两份配置的 `mihomo -t`，并以模拟 Android 命令检查定时更新、计数、恢复回退、升级迁移、远程订阅自动命名及本地选择器上传缓存。

- `python -I tools/flock-smoke.py`：BusyBox 文件锁模拟器排他锁、非阻塞竞争、退出码与释放。
- `python -I tools/fd-lock-smoke.py`：关闭正确锁 FD，保留脚本与同后缀诱饵 FD。
- `python -I tools/boot-smoke.py /absolute/path/to/qjs`：临时目录检查开机入口、管理锁忙、初始化失败、补启动、重复触发及经路径锁运行的真实 CGI 认证请求；网络规则由 mock 命令替代，不修改主机路由。
- `python -I tools/tproxy-mark-smoke.py`：静态检查 TUN policy、UID 优先策略规则与直连 `throw` 路由、gVisor stack、旧规则拒绝启用与迁移门禁。
- `python -I tools/route-smoke.py`：本机回环代理选择/回读、URLTest、持久测速缓存、菜单对底部导航与 FAB 的避让。
- `python -I tools/line-ending-smoke.py`：安装器行尾归一化与执行权限恢复。

真机仍需检查：SELinux 下 CGI 与 chroot、真实订阅和远程规则集、TCP/UDP 与双栈路由、局域网直连、绕过名单、反复切换开关、断开连接及卸载回收。v1.2.13 已在 Android 16 真机验证 gVisor TUN 下 Vivaldi 直连百度与代理 Google/Cloudflare DoH 会话均进入 Mihomo 并收到数据；v1.2.15 已在真机安装并读取到 v1.2.15/10215 状态；v1.2.17 已在 Android 16 真机实测：Gmail 刷新出当天邮件、Google 账号管理页正常加载，UID 10242 探测不再触发 OEM `fw_OUTPUT` 拒绝且 `mfw-tun` 接收计数增加；v1.2.16 因 `ipproto` 不兼容未能启用，已由 v1.2.17 修复。

## 更新日志

- **v1.2.18**：清理公开仓库中的个人环境配置：默认 `script/override.js` 移除校园网、个人域名/应用、远程桌面与本地代理定义，改为通用 DNS/规则集/直连网段模板；README 移除个人环境说明与具体设备型号；仓库仅保留当前发布构建产物。
- **v1.2.17**：修复 Android `iproute2-ss171113` 不支持 `ipproto` 导致 UID 策略规则安装失败并回滚的问题；UID 规则仅使用 `uidrange`，名单 UID 的 IPv4/IPv6 流量在初始路由阶段进入 `mfw-tun`，直连网段仍经 `throw` 走系统路由。已在 Android 16 真机实测 Gmail 收到当天邮件、Google 账号管理页可正常加载，UID 10242 探测不再触发 OEM `fw_OUTPUT` 拒绝。
- **v1.2.16**：引入按 UID 的 pref 100 / table 100 初始路由策略与直连网段 `throw` 路由，避免 OEM `fw_OUTPUT` 中 `-o wlan+` 的按 UID 过滤在 TUN 重路由前抢先拦截名单应用；本版在 Android 16 真机因 `ipproto` 兼容性问题未能启用，由 v1.2.17 修复。
- **v1.2.15**：支持 Android 系统文件选择器导入本地 `.yaml/.yml`（认证上传、模块私有缓存、8 MiB 限制、同名可替换）；在线订阅名称留空时自动读取远程 Profile 标题或 `Content-Disposition`（含 RFC 5987 与百分号编码中文）；测速延迟按订阅、节点、URL 持久缓存；订阅菜单改为挂到 `body` 的固定定位层，避开底部导航与“添加订阅”按钮。
- **v1.2.14**：补充测速延迟持久缓存与订阅菜单避让初版。
- **v1.2.13**：TUN `stack` 从 `mixed` 改为 `gvisor`，避开 Android system TCP NAT/listener 路径导致名单应用 TCP 超时；真机确认 Vivaldi 直连与代理连接恢复；仍为 TUN-only。
- **v1.2.12**：TPROXY 迁移为单一 native TUN（UID MARK + table 100）；旧 TPROXY/mixed 活动配置启动时自动重建并有门禁；仪表盘 IP 改经本机混合端口并跳过直连/未确认节点；测速目标可自定义并按 URL 隔离；TUN 状态 API 与面板统一。
- **v1.2.11**：修复 TPROXY 下 DNS/53 重定向与 DNS listener 绑定；真机定位 TPROXY 投递失效，成为后续改 TUN 的依据。
- **v1.2.10**：DNS 默认遵循代理规则并固定 bootstrap DNS；内核更新镜像优先检查与官方摘要校验；测速反馈与排序优化。
- **v1.2.8 / v1.2.9**：TPROXY 使用掩码 mark，镜像下载回退，规则集列表与手动刷新，网页编辑与规则诊断增强。
- **v1.2.6 / v1.2.7**：基本配置、应用清单、流量统计、配置卡片与连通性诊断。
- **v1.2.1–v1.2.5**：访问控制与独立只读 `apps-list`、订阅/日志/设置子页、单屏仪表盘与 FlClash 风格交互完善。
- **v1.2.0**：FlClash 风格界面、本地加密备份/WebDAV、Mihomo 内核更新。
- **v1.1.5 / v1.1.6**：Android mksh 锁描述符修复与兼容性加固。
- **v1.0.0**：初始发布（本机 WebUI + 认证 CGI + 隔离 QuickJS + 一次性 DEX helper）。
