# Mihomo FlClash WebUI · v1.2.15

Android arm64-v8a 的 KernelSU / Magisk 模块，ID `mihomo_flclash_webui`。这是独立实现的 FlClash 风格本地面板。模块通过认证 CGI 按需启动一次性 `app_process` + DEX 读取应用信息和检测出口，无需 APK 或常驻 Java 服务。v1.2.13 已在 PJX110 验证 gVisor TUN 下 Vivaldi 直连和代理会话均进入 Mihomo 并收到数据；v1.2.14 增加测速缓存和菜单避让；v1.2.15 增加系统文件选择器导入与远程订阅名识别。

## v1.2.15 本地文件选择器与远程订阅名称

从 v1.2.14 在 KernelSU 或 Magisk 管理器内覆盖安装后重启，**不要先卸载**。订阅、密钥、脚本、分流名单及基本设置保留；安装后刷新面板。

- 仪表盘 IP 卡只通过本机 Mihomo 混合端口请求 IP 回显服务，遵从当前配置规则，返回当前规则出站的 IP/属地；不再尝试直连服务，也不把直连地址误标为节点出口。规则/全局模式且已确认活动节点时显示当前规则出站；直连模式或无法确认节点时跳过查询并说明原因，CGI 或探测失败时显示具体错误而不吞掉。
- 代理页移除固定测速目标说明；“代理选项 → 测速目标”可选择 Google、Cloudflare、Android 204 测试地址或输入自定义 HTTPS 地址。延迟缓存按活动订阅、节点名和测速 URL 持久化；切换节点/页面后保留该节点上次结果，切换测速目标则显示对应 URL 的缓存或提示首次测速。订阅卡片的菜单靠近屏幕底部时自动向上展开，并抬高层级，避开底部导航与添加订阅按钮。
- 添加订阅支持 Android 系统文件选择器选择 `.yaml/.yml`，文件通过认证 CGI 上传后写入模块私有缓存，不依赖临时 URI 授权；本地文件最大 8 MiB，可重新选择同名文件替换缓存。在线订阅名称留空时，优先读取最终响应的 Profile 标题或 `Content-Disposition`（包括 RFC 5987 `filename*`），缺少远程名称时回退到 URL 主机名。
- 添加订阅支持 Android 系统文件选择器选择 `.yaml/.yml`，文件通过认证 CGI 上传后写入模块私有缓存，不依赖临时 URI 授权；本地文件最大 8 MiB，可重新选择同名文件替换缓存。在线订阅名称留空时，优先读取最终响应的 Profile 标题或 `Content-Disposition`（包括 RFC 5987 `filename*`），缺少远程名称时回退到 URL 主机名。
- 真机诊断（v1.2.12）：Vivaldi UID `10615` 的 TCP MARK 规则命中；受控数字 IP TCP 探测命中 MARK、`mfw-tun` 收发计数各增加 9 包，但请求超时且 Mihomo `/connections` 没有对应会话。与此同时，当前绿色节点的延迟探测为 206 ms，本机 7891 代理对同一 gstatic 204 请求成功，故节点/本机代理端口并非这次应用 TUN TCP 断点。
- 真机结果（v1.2.13）：gVisor TUN 启动日志显示 `ip stack: gVisor`；Vivaldi UID `10615` 的数字 IP TCP 探测退出码为 0，直连百度会话有下行数据，代理 Google 会话和 Cloudflare DoH 会话均在 Mihomo `/connections` 中出现且收到数据。新版本完整网页渲染、所有应用和 FlClash 并行接管未做全量验证。
- 修复路径是把 `stack: mixed` 改为 `stack: gvisor`：Mihomo v1.19.35 的 sing-tun `mixed` 实现把 TCP 交给系统 TCP NAT/listener、UDP 交给 gVisor；全 gVisor 避开 Android 系统 TCP 重注入路径。升级时启动迁移会将 v1.2.12 的 mixed 活动配置从订阅缓存重建为 gVisor 配置。
- FlClash 的 VPNService 和模块 native TUN 是两套同时接管的路径，不支持同时启用；请在两者中只启用一个。
- 从 v1.2.11 及更早版本升级时，若已有活动订阅，首启会从本地订阅缓存和覆写脚本重新生成、校验 TUN-only 活动配置；不下载订阅。缓存缺失或校验失败时保留原配置并写入 `data/warning`，启动门禁拒绝用旧 TPROXY 配置启动核心，需重新激活订阅后再接管。

## v1.2.11 名单应用 DNS/53 接管修复

从 v1.2.10 在 KernelSU 或 Magisk 管理器内覆盖安装后重启，**不要先卸载**。订阅、密钥、脚本、分流名单及基本设置保留；安装后刷新面板。

- `apps.mode=only` 时仅名单 UID 的 IPv4 TCP/UDP 目的端口 53 进入本机 DNS；`bypass` 时排除绕过名单后处理其余代理流量。UID 0、回环和私网目标不改写。mangle OUTPUT 在 MARK 前跳过这些 DNS 包，IPv4 `nat/OUTPUT` 用 `REDIRECT` 转到 Mihomo `127.0.0.1:1053`；PREROUTING 对重定向回环 1053 做精确 `RETURN`，避免二次送入 7893。DNS listener 未就绪时跳过 DNS 重定向、保留原 TPROXY 路径，并在 firewall.log 说明；listener 恢复后，启动/操作入口及维护检查会在发现 DNS 接管状态不同步时重新应用。
- 基本配置生成器保证使用本机 DNS listener；`runner.js` 不再强制写入 `tun.enable:false`；但 `tun` 字段仍不在当前配置白名单中，本版本不启用或管理 Mihomo TUN 路由。本模块继续以 UID TPROXY 实现名单分流，不叠加第二套 TUN 接管。
- 目标手机的 `ip6tables nat` 表不存在，因此仅实现 IPv4 DNS/53 重定向；IPv6 DNS 保留原 TPROXY 路径，不能宣称 IPv6 DNS hijack 已验证。Private DNS（853）和 DoH/DoQ 不属于端口 53 重定向。
- 真机诊断记录：设备当前已安装 v1.2.11。Vivaldi UID `10615` 在名单且 DNS/53 UDP 重定向计数增长；页面对 Cloudflare Secure DNS 仍报错，随后数字 IP HTTP 请求也超时。该版只处理 DNS/53，不能接管加密的 DoH/DoQ 通道；TCP TPROXY 计数与核心连接/日志尚不能证明请求成功。
- 实现参考：FlClash 的 [Android VpnService](https://github.com/concord-net/FlClash/blob/main/android/service/src/main/java/com/follow/clash/service/VpnService.kt) 建立 VPN/TUN 并把接口交给 Mihomo；官方 [Mihomo TUN DNS hijack 文档](https://wiki.metacubex.one/config/inbound/tun/) 说明 `dns-hijack` 属于 TUN 入站。公开的 [DresOS 项目说明](https://github.com/The-DresOS-Foundation/DresOS-The-Android-Defensive-Security-System#what-each-component-does) 将 InviZible Pro 的 root DNS 模式描述为把 UDP/TCP 53 导向本机 DNSCrypt 5354；这是项目说明而非其规则源码。本模块保留按 UID TPROXY，并将 DNS 接管限定为本机 IPv4 53 重定向，不复制 Android VPNService 路径。

## v1.2.10 DNS 出站、镜像检查与节点测速反馈

从 v1.2.9 在 KernelSU 或 Magisk 管理器内覆盖安装后重启，**不要先卸载**。订阅、密钥、脚本、分流名单及基本配置保留；安装后刷新面板。

- DNS 默认遵循代理规则，禁用 H3，并将代理节点域名 bootstrap resolver 固定为 `223.5.5.5`、`119.29.29.29`，避免 HTTPS DNS 上游既不能直连、又需经过尚待解析的代理节点而形成依赖循环。工具 → 基本配置新增“DNS 遵循分流规则”开关；开启后使用上述 bootstrap DNS。Mihomo 文档明确建议 `respect-rules` 配置 `proxy-server-nameserver`，并不建议与 `prefer-h3` 同用。
- 升级时只迁移能由安装器 SHA-256 标记确认的 stock 配置，且要求生成的 DNS 块与预期旧值匹配；将旧 DoH proxy-server nameserver 换成 bootstrap DNS。已保存 `basic.json` 中显式的 DNS 开关保留；自定义脚本、其他 DNS 块均不自动改写。迁移后必须重载/重启核心才生效。
- 内核更新检查先尝试经本机 Mihomo 代理访问 `ghfast.top` 上的 GitHub Release API，再经同一代理回退到官方 API，最后使用 30 天内的官方缓存。官方 API 摘要可信；镜像返回的版本/摘要不自动信任。资产下载经本机代理，先直连 GitHub URL，失败再用镜像转发；始终验证官方/手动摘要。
- 节点默认按已知延迟升序。测速按钮显示测速中/排队，并明确绿色值只代表测速 URL `www.gstatic.com/generate_204`，不代表 X/Twitter 或其他服务端点可用。
- 真机诊断记录：包 `com.twitter.android` 在名单中；刷新时 UID MARK 和 IPv4 TPROXY 计数增长；通过当前节点对 `x.com`、`api.x.com` 的 CONNECT 建立后 TLS 握手超时，候选节点对 X 的测速结果并不一致。截图底部“无连接”覆盖层属于 Fooview，而非 X 页面自身；截图可见时间线但不等价于新连接成功。Mihomo 同时对 X/DoH 主机的 DNS 查询出现 `context deadline exceeded`，并且直连 DoH 超时、通过代理可响应，故本版修复 DNS 路由。此前版本真机记录见 v1.2.11；当前设备已安装 v1.2.11，并出现 Vivaldi Secure DNS 与数字 IP TCP 超时，详情见本文件顶部 v1.2.12。

## v1.2.9 镜像优先更新检查、DNS 分流修复与测速反馈

从 v1.2.8 通过 KernelSU 或 Magisk 管理器内覆盖安装后重启，**不要先卸载**。订阅、密钥、脚本、分流名单及基本设置保留；更新后刷新浏览器页面。

- 内核更新检查先尝试 `ghfast.top` 转发 GitHub Release API；失败后经本机 Mihomo 混合端口访问官方 API，再失败才使用 30 天内的官方元数据缓存。官方 API 和资产下载均通过本机混合代理，避免直连 GitHub 被阻断。下载失败再尝试镜像传输。`ghfast.top` 是第三方服务，镜像元数据不自动作为可信 SHA-256；若只能取得镜像候选版本，必须从可信官方渠道核对摘要，资产仍需通过该摘要校验。官方 API/缓存摘要可自动用于校验。
- TPROXY 只写入/匹配 mark mask `0x80000000/0x80000000`，不覆盖 Android 其他 fwmark 位；升级时兼容清理本模块旧全字 mark。已在设备观察到仅名单中 Twitter UID 的 IPv4 TCP MARK 及 TPROXY 计数递增，但这只证明包进入内核接管路径。
- 安装升级只对随包 stock 覆写脚本的固定摘要打 `upgrade-dns` 标记；`script/manager.js` 仅在生成的顶层 DNS 块精确含旧默认 `respect-rules:false` 与 `prefer-h3:true` 时迁移，不执行或解析用户脚本、不改其他配置。基本配置新增“DNS 遵循分流规则”，默认开启，并在开启时关闭 DoH HTTP/3。
- 已连接 PJX110 上观测到的故障链：Android UDP DNS 可解析 X 域名，但 Mihomo `/dns/query` 对 `x.com` 与 `chrome.cloudflare-dns.com` 返回 5 秒 `context deadline exceeded`；系统直连 DoH 超时，而 DoH 经过 7891 可响应。stock 配置此前 `respect-rules:false`，使核心 DoH 连接直出。现将 DNS 遵循规则设为默认开启并关闭 `prefer-h3`（Mihomo 文档不建议与 `respect-rules` 同开）；旧 stock 脚本生成的活动配置在升级首启时精确迁移，自定义 `basic.json` 显式 DNS 偏好保留。真机实际应用验证需更新模块后重载/重启。
- “工具 → 请求”读取 Mihomo `/logs?level=info`。默认内核日志级别为 `info`，并在请求页发现 `silent/error/warning` 时提示设置到“信息”。旧设备已保存的基本配置值会保留，可通过“工具 → 基本配置 → 内核日志级别”修正。日志可能含域名和节点信息，页面只在内存处理。
- 真机测试中 X 页面仍显示已有时间线；底部“无连接”覆盖层属于 `com.fooview.android.fooview`，不是 X 应用窗口。Twitter UID 在仅名单，启动/刷新期间 MARK 与 TPROXY 计数增长；但经选中节点请求 `x.com` 的 CONNECT 可建立、TLS 握手超时，且没有活动连接快照。因此不能将测速绿色等同 X 可用；节点测速默认按延迟升序，按钮显示排队/测速状态，提示其目标仅为 gstatic。

- 浏览器路由支持 `/ui/proxies/`、`/ui/profiles/`、`/ui/setting/`、`/ui/setting/basic/`、`/ui/setting/requests/` 等路径及前进/后退；发布包含静态页面入口，深层刷新不依赖服务端 SPA rewrite。

## v1.2.8 镜像下载、分流 mark、规则集与浏览器历史

从 v1.2.7 在 KernelSU 或 Magisk 管理器内覆盖安装后重启，**不要先卸载**。现有订阅、密钥、脚本、分流名单和基本设置会保留；安装后刷新面板。

- Mihomo 内核先从 GitHub Release 下载；资产请求失败时尝试 `ghfast.top` 转发同一官方 URL。版本信息和 SHA-256 仍必须来自 `api.github.com`，下载内容仍与该摘要比对，校验不符拒绝安装。`ghfast.top` 是第三方传输服务，不是 GitHub 官方镜像；若官方 API 不可达，本模块不会信任镜像自报摘要，因而无法查询新版本。
- TPROXY 改为只设置/匹配 fwmark `0x80000000` 这一位，避免整字覆盖 Android 已设置的网络标记；更新会在当前启动周期清理由旧版留下的全字标记。Android/OEM 是否使用该高位仍需目标设备实测，真机联网未验证。
- 脚本与规则页面除内核 `/rules` 条目外，还读取 `/providers/rules`，列出 Mihomo 当前加载的规则集及内核返回的类型、行为、格式、规则数、更新时间等可用元数据。脚本生成的 `rule-providers` 仍写入最终配置；此列表表示当前已加载的提供器，不是把规则集内容下载后复制进 UI。
- 页面使用可刷新路由，例如 `/ui/proxies/`、`/ui/profiles/`、`/ui/setting/`、`/ui/setting/basic/`、`/ui/setting/requests/`；浏览器前进/后退可恢复对应主页面和工具子页。安装包包含这些路径的静态入口，刷新深层地址仍由本机 HTTP 服务正确返回，不依赖 hash。备用 9091 根路径使用同一组页面。

## v1.2.7 代理选择、配置卡片与连通性诊断

从 v1.2.6 在 KernelSU 或 Magisk 管理器内覆盖安装后重启，**不要先卸载**。订阅、管理密钥、脚本、分流名单及基本设置会保留；更新后刷新浏览器页面。

- 代理页使用横向策略组标签和两列节点卡片。Selector、URLTest、Fallback 支持手动指定成员并在写入后回读实际出口；自动组测速逐节点执行，不调用会清除固定成员的整组接口。延迟测试结果不等于节点对任意目标均可达。
- 配置页采用紧凑全宽卡片，显示类型、节点数、用量/额度、到期与相对更新时间；菜单保留编辑、立即更新、自动更新周期和删除，新增配置按钮固定悬浮。
- 请求日志与活动/历史连接分离；IP 属地查询移到工具中的独立页面，连接页显示地址和规则信息，不重复渲染请求日志或属地查询。
- 默认域名嗅探启用 `override-destination`，使嗅探域名不仅参与规则匹配，也交给出站节点进行域名拨号。仅对可精确识别为旧内置脚本默认配置的模块执行迁移；用户自定义配置不自动改写。
- 工具 → 网络中的连通性检查经本机混合端口请求固定测试域名，并报告 TUN 就绪状态与分应用模式。该检查不验证某个应用/任意目标，也不证明 Android 真机上的 TUN、IPv6 策略路由和设备网络均正常。根因验证与回归仅使用本机模拟节点，真实手机未验证。

## v1.2.6 基本配置、应用清单、直连检测与实时流量

从 v1.2.5 在 KernelSU 或 Magisk 管理器内覆盖安装后重启，**不要先卸载**。刷新浏览器页面以载入新版界面。原有订阅、密钥、脚本、分流模式和内核统计会保留。

- 应用清单优先由 Android PackageManager 按用户批量读取。系统命令回退通过管道接收结果。完整枚举失败时尝试主用户，再尝试只读系统登记表。部分清单会提示限制，新增选择按数字 UID 保存，重装应用后请重新选择。包名提交仍需完整映射。
- v1.2.6 初次加入仪表盘直连 IP 查询；该实现仅作历史记录，当前行为见 v1.2.12“当前出站检测”。
- 默认“设备”统计 Wi-Fi、蜂窝和以太网接口，含直连，不计回环和 TUN。它是网卡计数估算，无法等同于运营商账单。切换“内核”可查看 Mihomo 的实时速度、累计及独立历史。两种口径的今日、本月互不叠加。设备数据从首次采样开始，首次读数包含本次开机已有的网卡计数。
- 配置页的加号固定在窗口右下方，独立于订阅列表和页面过渡动画。底部保留滚动空间。
- 实现参考 FlClash 的 [PackageResolver](https://github.com/concord-net/FlClash/blob/main/android/app/src/main/kotlin/com/follow/clash/packages/PackageResolver.kt)、[出口检测](https://github.com/concord-net/FlClash/blob/main/lib/providers/outbound_ip.dart)、[流量卡](https://github.com/concord-net/FlClash/blob/main/lib/views/dashboard/widgets/traffic.dart) 和 [配置页](https://github.com/concord-net/FlClash/blob/main/lib/views/profiles/profiles.dart)。内核统计使用 [Mihomo v1.19.35 的 HTTP 流](https://github.com/MetaCubeX/mihomo/blob/v1.19.35/hub/route/server.go#L371-L415)，流不可用时回退到累计计数差分。

### 工具 → 基本配置

点选设置行修改参数，底部「撤销」放弃草稿，「恢复默认」先填入默认值，再点「保存并应用」才会生效。面板依据 [FlClash GeneralView](https://github.com/concord-net/FlClash/blob/main/lib/views/config/general.dart) 和 [端口表单](https://github.com/concord-net/FlClash/blob/main/lib/views/config/general/port_form.dart) 组织选项。

- 本机 HTTP/SOCKS 混合端口默认 7890，可选 1024–49151，保留 1053、7892、7893、9090 和 9091。订阅下载回退也使用该端口。
- Hosts 每行一个域名与一个 IPv4 或 IPv6 地址，空格分隔，最多 128 条。可设置 IPv6、系统 Hosts、追加系统 DNS、统一延迟、进程查找、TCP 并发、Geo 低内存模式、域名嗅探、嗅探域名按域名路由和节点选择记忆。关闭始终查找进程时仍按规则需要查询。IPv6 选项控制解析和出站，不更改系统的双栈接管端口。
- 也可配置默认出站模式、日志级别、单节点和整组测速超时、TCP 保活间隔。调试日志可能含网络信息，请按需开启。
- 局域网共享默认关闭。开启后，仅使用选定的 Wi-Fi IPv4 地址监听独立的 TCP 混合端口 7892，限指定客户端 IPv4。地址限制不能验证设备身份，请仅在可信网络下启用，网络或地址改变时请关闭并重新配置。管理接口 9090 和 9091 仍限本机，面板依赖 9090，因此该项只显示状态。
- 保存后，`data/basic.json` 中的设置在覆写脚本之后合并，适用于后续配置重建。使用已缓存订阅，不重新下载订阅。校验失败不写入，运行中重载或端口检查失败会回退。加密备份包含已保存的基本设置，旧备份保留本机基本配置，恢复时一律关闭局域网共享。

## v1.2.5 订阅兼容、日志脱敏与流程修复

从 v1.2.4 通过 KernelSU 或 Magisk 管理器直接覆盖安装 v1.2.5 并重启，**不要先卸载**。保留订阅、管理密钥、分流名单及自定义脚本；更新后刷新浏览器页面。

- 订阅请求使用按 FlClash 公布的默认格式构造的兼容 UA（`FlClash/v0.9.6 clash-verge Platform/android`），启用 curl 压缩协商/解压，并把重定向上限调整为 5；直连依次尝试系统 DNS、固定 DNS，最后尝试本机 Mihomo 代理。下载体仍限制为 8 MiB，要求 YAML 解析及 Mihomo 配置校验成功才会写入。FlClash 的 `globalUa` 可自定义，Android `appName` 也可能因发行包不同而异；本模块无法读取其他应用的自定义值。
- 历史说明：旧版本公网 IP 检测曾尝试直连 DNS/HTTPS；v1.2.12 已将仪表盘检测改为只经 Mihomo 当前规则出站查询，避免把本机直连地址误作节点 IP。
- 诊断日志修复 Bearer/Basic 短凭据脱敏；访问控制刷新和保存互斥；订阅更新周期对话框忽略过期回调；取消备份恢复确认时保留当前表单。
- 拒绝远程 HTTP `proxy-provider`：其节点由 Mihomo 后续下载，无法经过模块静态回环地址过滤；仍支持 `proxies` 和 inline provider。请把远程 provider 的节点转换为静态 `proxies` 或 inline 数据。
- 今日／本月历史流量采样读取 Mihomo `/connections` 累计 `uploadTotal`、`downloadTotal`。首页实时速度按秒统计进入 Mihomo 的流量；没有应用流量经过内核时显示 0。

## v1.2.4 网络与应用列表修复

从 v1.2.3 通过 KernelSU 或 Magisk 管理器直接覆盖安装 v1.2.4 并重启，**不要先卸载**。保留订阅、管理密钥、分流名单及自定义脚本；更新后刷新浏览器页面。

- 应用列表将 Android 用户枚举超时从 2 秒提高到 5 秒；`cmd user list` 失败或格式不兼容时有界尝试 `pm list users`，保存名单仍要求完整用户与 UID 映射，失败关闭。
- 公网 IP 改为经认证的本机 CGI 查询：模块先直连 IPify，失败后经本机 Mihomo `127.0.0.1:7890` 重试；IP 属地继续用本机数据库。该检测会向 IPify 发送查询设备的出口 IP；若经代理成功，返回的是代理出口 IP。
- 在线订阅下载先尝试设备直连；失败后通过本机 Mihomo 代理重试，下载结果仍必须经过 YAML 覆写及 Mihomo 配置校验才会添加或更新。
- 历史采样改读 Mihomo `/connections` 的累计 `uploadTotal`、`downloadTotal`。随包内核的 `/traffic` 也提供 `upTotal`、`downTotal`，v1.2.6 用它实时刷新内核流量。

## v1.2.3 FlClash 风格交互与访问控制修复

从 v1.2.2 通过 KernelSU 或 Magisk 管理器直接覆盖安装 v1.2.3 并重启，**不要先卸载**。保留订阅、管理密钥、分流名单及自定义脚本；更新后刷新浏览器页面。

- 代理页按 FlClash 官方 `concord-net/FlClash` 的策略组标签/组内节点卡交互重排；维持当前 Mihomo API 支持的节点选择、自动组行为及延迟测试，不复制官方客户端之外的功能。
- 订阅页改为全宽卡片列表，保留用量、更新时间和自动更新信息，增加订阅操作菜单、编辑来源和悬浮添加入口。添加前先下载或读取源文件、执行覆写与 Mihomo 配置校验，全部成功后才原子写入订阅索引和缓存；下载、解析或校验失败时不产生新订阅项。修改现有订阅来源也先验证，失败保留旧内容。
- 访问控制保存和只读应用列表使用限时 PackageManager 查询与一致的包名/UID解析；保存错误附带最近的用户/包名诊断，仍在任一用户查询不完整时拒绝提交并事务回滚。
- 访问控制使用 Android PackageManager 的 `ApplicationInfo.loadLabel()` 和 `loadIcon()` 获取真实标签及图标；标签批量读取，图标按可见列表分批加载并有本地占位回退。helper 以一次性 `app_process` 运行，设置 API/厂商是否允许跨用户上下文及 adaptive icon 绘制尚未在目标设备验证。
- 已对照 FlClash 官方公开仓库的 `lib/views/proxies/{tab.dart,group_tabs.dart,card.dart}`、`lib/views/profiles/{profiles.dart,add.dart,edit.dart}` 的分组切换、卡片菜单和编辑流程；这是交互参考，不表示与 FlClash 视觉或功能完全等同。来源：[FlClash GitHub](https://github.com/concord-net/FlClash)。

## v1.2.2 设置子页与脚本路由修复

从 v1.2.1 覆盖升级 v1.2.2 后，设置工具项进入独立子界面并移除顶部切换栏；“脚本与规则”路由不再回到仪表盘。该版也修复了首页公网 IP 查询序号初始化问题。请从 v1.2.2 覆盖升级到本版，不要卸载。

## v1.2.1 访问控制与单屏仪表盘修复

从 v1.2.0 通过 KernelSU 或 Magisk 管理器直接覆盖安装 v1.2.1 并重启，**不要先卸载**。保留订阅、管理密钥、分流名单及自定义脚本；更新后刷新浏览器页面。

- 访问控制读取改为独立只读 CGI `apps-list`，不获取全局配置锁，也不等待防火墙操作锁；读取名单使用本次请求专属临时文件。移除按每个包启动 `cmd package dump` 的串行流程，改用带 2 秒单命令超时的批量包列表获取 UID/包名；超时不会阻塞其他管理操作。前端 15 秒超时后会显示可重试错误。
- 首页按参考图重排为网络速度全宽卡片、两列出站模式/网络检测/内网 IP/流量统计网格；隐藏移动端额外顶栏，布局不再改为单列长页。首页仅显示接管状态，不再包含“开始接管”或“停止接管”按钮。
- 网络检测自动通过 HTTPS 请求 `api.ipify.org` 获取当前公网出口 IP，再用本机 `Location.mmdb` 查询属地。该检测会把查询设备的公网出口 IP 发送给 IPify；失败或超时时仍可使用本地其他功能。内网 IP 从本机路由查询获取，单个地址族查询最长 2 秒。
- 访问控制的名称显示为包名末段，图标为根据包名生成的颜色字母标识；当前仍非 APK 原生显示名称或图标。

## v1.2.0 界面与工具更新

从 v1.1.6 通过 KernelSU 或 Magisk 管理器直接覆盖安装 v1.2.0 并重启，**不要先卸载**。保留订阅、管理密钥、应用分流和自定义脚本。安装后在浏览器刷新页面以载入新版样式。

- **首页**：采用暖色卡片和四项底部导航，展示当前订阅、核心状态、实时流量与 Rule / Global / Direct 模式；增加离线 IP 属地查询入口及快捷 TPROXY 开关。
- **工具页**：按参考图分组显示请求、连接、资源、语言、主题、备份恢复、访问控制及脚本入口；各项进入独立子界面。
- **访问控制**：列表显示 Android 应用标签名、包名、UID 与本地生成的应用标识，支持搜索显示名、包名和 UID。Android PackageManager 不向 Shell 提供可靠的图标文件读取接口，因此此版本使用稳定颜色标识和名称首字，未声称为 APK 原生图标。
- **WebDAV 备份恢复**：选择 WebDAV 后，先由浏览器使用现有 AES-GCM 格式加密，再将 Base64 密文上传；下载后先解密并预览，再确认恢复。WebDAV 凭据仅用于当前请求，模块不保存。服务端必须支持通过 HTTPS 的 WebDAV PUT/GET；服务端/客户端对单文件限制为 16 MiB 级别的加密载荷（Base64 会增加传输体积）。
- **Mihomo 内核更新**：仅读取 MetaCubeX GitHub 最新发行版中的 `mihomo-android-arm64-v8-*.gz`，使用资产 SHA-256 摘要校验后解压并检查可执行版本，再切换到 `data/mihomo` 覆盖运行版本。更新期间使用标记和上一版备份；更新中断后下次启动自动恢复旧核心或回到随包版本，新核心重启失败时回滚。删除 `data/mihomo` 可回到模块内置版本。更新依赖设备能访问 GitHub；安装行为仍需真机验证。

## v1.1.5 Android mksh 锁描述符修复

你提供的 v1.1.4 设备测试显示：无参数运行 `runtime.sh` 可以通过初始化，但进入 `__locked` 分支后报 `runtime.sh: 10: inaccessible or not found`。根因是上一版用 `eval` 关闭 3–32 号全部文件描述符，Android mksh 正使用其中的 FD 10 读取脚本；关闭它会令正在运行的脚本读取中断。

v1.1.5 改为检查 `/proc/$$/fd`，只关闭目标指向本模块当前锁文件的描述符；找不到对应锁 FD 时明确失败，不再误关脚本读取 FD。修改覆盖启动、停止、维护、异常退出清理、延迟就绪、CGI 和 TPROXY 锁路径。回归测试模拟 FD 3 为锁文件、FD 10 为脚本，验证只关闭 FD 3 且 FD 10 仍可读取。

从 v1.1.4 通过 KernelSU 或 Magisk 管理器直接覆盖安装并重启，**不要先卸载**。保留订阅、管理密钥和本地设置。

## v1.1.6 Android mksh 锁描述符修复

v1.1.4 的实机复测证明，问题并非变量赋值或行尾格式：无参数运行 `runtime.sh` 能完成前置初始化，但进入 `__locked` 子命令后关闭 3–32 号描述符，误关了 Android mksh 用于读取当前脚本的 FD10，随后报第 10 行 `inaccessible or not found`。

v1.1.6 改为比较 `/proc/$$/fd` 的实际目标与 `readlink -f` 解析的锁文件路径，只关闭本模块该次操作实际持有的锁 FD；无法找到时明确拒绝继续。改动涵盖启动、维护、崩溃清理、延迟就绪、CGI 和 TPROXY；未知 `__locked` 命令拒绝执行，CGI 在锁 FD 验证成功前不发送成功响应头。测试模拟 FD3 为锁、FD10 为当前脚本、FD11 为另一个同后缀文件，验证只关闭 FD3。

从 v1.1.4 通过 KernelSU 或 Magisk 管理器直接覆盖安装 v1.1.6 并重启，**不要先卸载**。保留订阅、管理密钥和现有设置。

## v1.1.4 安装阶段行尾修复

**v1.1.3 的归一化步骤顺序有误：它在安装器设置 `bin/busybox` 执行权限之前就调用该二进制，并且重复调用，因此安装器报告“无法规范化脚本行尾”。这属于 v1.1.3 的打包安装缺陷，不是你的操作问题。**

v1.1.4 先设置目录、脚本和二进制权限，再用 `busybox true` 验证 BusyBox 可执行，之后仅运行一次 LF 归一化。转换参数为单个八进制 `\015`，移除 CR 字节；临时替换后显式恢复脚本 0755 权限。安装前回归测试从非执行位的 BusyBox 与 CRLF 脚本开始，验证调用顺序、LF 内容和执行位。

从 v1.1.3 通过管理器直接覆盖安装 v1.1.4，**不要先卸载**，然后重启。订阅、密钥和配置会按原有迁移流程保留。

## v1.1.2 BusyBox 锁兼容修复

v1.1.1 的实机日志证实随包 BusyBox 报 `flock: : Bad file descriptor`：Shell 打开的 FD 传给 BusyBox 锁定时不可用，阻止启动初始化。本版不再用 FD 参数，统一使用 BusyBox `flock FILE PROG ARGS`。已修复开机/手动启动、维护、异常退出清理、延迟就绪、CGI 管理接口与双栈防火墙所有文件锁调用。锁由等待的 flock 父进程持有，子命令关闭继承的锁描述符后执行；CGI 冲突仍返回 409，并且只输出一组响应头。开机入口使用非阻塞锁避免并发初始化。

从 v1.1.1 覆盖安装并重启。保留 `data/key`、订阅及自定义脚本，不需要再次卸载、重新导入订阅或清理路由。如面板之前不可用，安装后点「操作」查看状态。

## v1.1.1 启动修复

从 v1.1.0 覆盖安装后重启，不要先卸载。开机入口先在模块的 `data/` 写 `service.log`，再等待系统就绪，最长 180 秒。支持该钩子的 KernelSU 还会运行 `boot-completed.sh`。两个入口和手动补启动共用同一把管理锁，避免同时初始化。已生成的密钥、订阅和自定义脚本继续沿用。

「操作」检查管理页和内核进程，缺失时尝试补启动一次，显示最近启动阶段、日志绝对路径和可用入口。不重启已运行的内核，不在模块停用、待卸载或系统未就绪时补启动。没有激活订阅时显示「未激活、内核运行中、TPROXY 未接管」是正常的。若已有激活项，补启动和正常开机一样会按保存的开关处理流量。

## v1.1.0 升级与新功能

从 v1.0.0 覆盖安装后重启，安装脚本迁移已有订阅缓存、启用项、脚本、应用名单、透明代理开关和管理密钥。升级前另存原配置；未设置自动更新的旧订阅保持手动。请在手机浏览器刷新面板，避免载入旧版缓存。

| 功能 | 入口与行为 |
|---|---|
| 配置自动更新 | 「配置」→ 订阅卡片时钟。新在线订阅默认 24 小时，本地默认手动，支持逐项 1/3/6/12/24/48/72/168 小时或关闭。后台约 5 分钟检查一次，休眠时不持有唤醒锁，实际检查可能延后。失败后按 5、10、20、40、60 分钟退避。未变化只更新额度和时间；当前项有变化才校验并重载，其他项仅刷新缓存。 |
| 套餐消耗 | 「配置」每张在线卡片和仪表盘显示最近成功更新时服务器 `Subscription-Userinfo` 提供的上行+下行、总额、剩余和到期时间。没有数据时明确提示，不用本机统计替代。 |
| 本机统计 | 设备和内核按本地日期分别记录，保留 35 天，约每 5 分钟保存快照。前台每秒显示增量。设备口径包含绕过应用，内核口径仅包含进入 Mihomo 的流量。跨午夜的采样间隔计入后一天，突然断电可能丢失最近一个间隔。 |
| 分应用 | 「工具 → 访问控制」按应用显示名称、包名或 UID 搜索、筛选、勾选并保存。「直连名单」跳过所选应用，「仅名单接管」只让所选进入 Mihomo。包名匹配所有可查询的 Android 用户；UID 校验遇到用户列表读取失败会拒绝提交并显示诊断，避免静默保存部分名单。名称和图标由随包的一次性 DEX helper 经 PackageManager 获取；helper 不安装 APK、不常驻。目标设备及工作资料兼容性未验证。 |
| 请求日志 | 「工具 → 请求日志」读取本机 `/logs?level=info`，可搜索、暂停或清空。面板在前台时收集，内存最多 200 条日志（筛选后展示最新 80 条），退出管理清空。日志可能遗漏短连接；它是内核路由事件，不是 HTTPS 正文或完整浏览历史，域名规则命中也不代表目标网站可达。 |
| IP 属地 | 仪表盘经本机混合端口、按当前配置分流查询当前出站公网 IP，再由本地数据库查属地；不查询本机直连 IP。「工具 → IP 属地」可对任意 IP 手动查询本地数据库。连接页不提供重复的属地查询。部分公共地址只标注网络服务商，国家库不提供精确城市、位置或完整 ASN 信息。 |

### 备份与恢复

「配置 → 备份与恢复」或「工具 → 备份与恢复」。用至少 8 字符的独立口令导出 `.mfwbackup`。浏览器 Web Crypto 使用 PBKDF2-SHA256（60 万次、随机盐）和 AES-256-GCM；口令不发送给 CGI。建议使用较长随机口令，丢失无法恢复。请确认下载完成并妥善保存文件。WebDAV 模式使用同一加密格式，先加密后上传密文；需要 HTTPS WebDAV 并输入地址、用户名、口令及远程文件名。WebDAV 凭据只在本次 CGI 请求中使用，不持久保存。

备份保存订阅名称、地址、更新周期、激活项、原始 YAML 缓存、覆写脚本、应用名单/模式、TUN 接管开关（历史文件名为 `tproxy.off`）。不包含面板密钥、生成的运行配置、日志、用量历史或外部 Download 文件本身。序列化内容最大 16 MiB；可选仅附当前项缓存。迁移设备后需自行复制本地源 YAML 才能重新刷新。恢复会替换已保存的订阅与脚本，建议先导出本机备份。仅恢复可信文件。选择文件后先解密并预览，再确认应用；有应用未安装时可选择保留本机应用名单。管理密钥始终使用目标设备自己的，运行配置会重新生成并校验。

## 1. 安装与首次使用

1. 先备份现有配置，停用其他透明代理模块、VPN 和占用相同端口的程序。确认系统存在 `/dev/net/tun`，并支持 `iptables` / `ip6tables` 的 mangle、MARK、owner、策略路由和双栈地址族查询；GKI/OEM 本身不保证这些组件组合可用。
2. 在 KernelSU 或 Magisk 管理器中从本地安装 `dist/mihomo-flclash-webui-v1.2.15-arm64-v8a.zip`，不要再解压、套文件夹或从 Recovery 刷写。重启手机。
3. 点击模块 **操作**，查看运行状态、面板地址和本机生成的 32 位十六进制密钥。仅在自己的手机输入密钥，不要分享操作截图。没有操作按钮时，授权的本机 Root 终端可运行 `sh /data/adb/modules/mihomo_flclash_webui/action.sh`。
4. 用手机浏览器打开 **http://127.0.0.1:9090/ui/** 。如内核已停止但管理服务仍在，用 **http://127.0.0.1:9091/** 进入同一面板重启内核。请勿使用其他主机名或把端口转发到局域网。
5. 「配置 → 添加订阅」填写 HTTPS 订阅链接，名称可留空以自动读取远程订阅标题；也可切换“本地文件”并打开 Android 系统文件选择器选择 `.yaml/.yml`。旧的 Download 目录绝对路径方式仍兼容。系统先校验 YAML 与 Mihomo 配置，成功后才添加；本地文件内容保存在模块私有缓存，失败不写入订阅列表。列表菜单可编辑、更新或删除订阅。点击 **激活** 应用配置；初次没有激活项时只运行 DIRECT 配置，不接管手机流量。
6. 激活后默认尝试开启 TUN 接管。可在「工具 → TUN 接管」查看 **已接管** 状态，不要只根据“内核运行中”判断。首页只展示当前接管状态，不提供接管切换按钮。可在工具页关闭接管并保留面板和 `127.0.0.1:7890` 手动代理。分流名单一行一个已安装包名或完整数字 UID，例如 `com.android.settings`；最多 512 条，包名会按用户解析。包重装后请再保存一次名单。

## 2. 页面与数据

- 仪表盘：固定两列卡片展示网络速度、出站模式、当前规则出站 IP/属地、内网 IP 和流量统计；首页仅显示当前 TUN 接管状态，不提供接管切换按钮。直连模式或无活动节点时跳过节点 IP 查询。模式的临时切换只在运行时生效。重载时使用「工具 → 基本配置」里的默认出站模式，初始为规则模式。重启会中断已有连接。
- 代理：顶部横向策略组标签切换当前组，组内两列紧凑节点卡显示类型、延迟和当前选择。Selector、URLTest、Fallback 均可手动指定成员；写入后回读实际出口，自动组可恢复自动选择。组测速逐个测试候选节点，不清除固定成员。“代理选项 → 测速目标”可选择预设或自定义 HTTPS 测试地址；节点延迟只代表所选目标的结果。
- 配置：订阅以紧凑单列全宽卡片显示名称、类型/节点数、流量额度、到期与相对更新时间。卡片菜单可编辑、立即更新或删除（使用中订阅不可删除），并可调整自动更新周期；悬浮“添加配置”按钮打开添加流程。添加和更换订阅源时会先下载/读取并验证配置，通过后再保存；失败时不新增、不覆盖原有缓存。
- 工具：请求日志、活动/历史连接、资源（Mihomo 更新）、语言、主题、备份恢复、TUN 接管与访问控制均从工具列表进入独立子界面，无顶部子页切换栏；IP 属地查询是独立页面。访问控制使用 PackageManager 标签与原生 drawable 图标；无法读取的条目回退到包名和生成式标识。Helper 使用 `app_process` + DEX，按需运行并通过认证 CGI 返回图标，不安装 APK或启动常驻服务。目标设备图标加载/跨用户行为尚未实测。内核更新依赖 GitHub，只覆盖 `data/mihomo`。
- 脚本与规则：保留附件原文 `script/override.js`，入口 `main(config, profileName)`。Tab 缩进，Ctrl+S 或按钮保存。保存时用激活订阅缓存重建；无激活项时只检查入口和脚本可加载性。只使用可信脚本和来源。规则页展示内核 `/rules`，不是展开所有远程规则集的内容。
- 连接：按域名、进程、TCP/UDP 筛选，断开单条或全部连接。只有系统与内核提供进程名时才可按该名搜索。页面隐藏后暂停流量/连接轮询。

输入应是 **Clash/Mihomo YAML**，源文件应非空且不超过 8 MiB；不包含通用 Base64 节点链接转换器。优先用 `proxies`。支持 inline `proxy-providers`；拒绝 HTTP `proxy-providers`，因为内核下载的动态节点无法由模块安全过滤。拒绝订阅指定的本地 provider 文件路径。卡片计数是生成时 `proxies` 中的静态节点数，不含内核运行后再下载的动态节点。对需要联网的规则集和动态节点，`mihomo -t` 通过不代表远端一定可达。

## 3. 运行方式和边界

安装目录 `M=/data/adb/modules/mihomo_flclash_webui`。`service.sh` 等待系统启动完成，`script/runtime.sh` 初始化 `$M/data`、启动 BusyBox httpd 和核心。Mihomo 工作目录是 `$M/data`；仅把 `$M/ui` 追加到 `SAFE_PATHS`，不关闭安全路径检查。一个休眠等待的 shell 负责核心退出时撤销接管，不循环拉起崩溃进程。另有一个休眠式维护任务负责定期更新与统计，不持有唤醒锁，无常驻 JS 引擎。首次激活和保存脚本可能需要等待远程规则集加载。

- `script/runner.js` 与随包的 js-yaml 在独立 QuickJS 进程解析 YAML。通过 BusyBox `chpst` 切到仅含静态 qjs、runner 与解析库的目录和 UID/GID 9999，输入输出用预打开文件，时间上限 12 秒，JS 内存上限 128 MiB。隔离失败时不会回退到用 Root 直接执行覆写脚本。隔离不是安装不可信代码的保证。
- 只从订阅接收节点与节点提供器，保留自带覆写脚本的 DNS、分组和规则。兼容层在运行时过滤显式回环节点、Windows `.exe` 进程规则和组内对应引用，改正 Loyalsoldier `.txt` 的 YAML 格式，移除 provider 自定义缓存路径。源脚本中的 Windows 注释和 Reqable 定义不影响 Android 生成结果。规则集内容由上游独立更新，动态下载的内容不经过该过滤层。
- `script/manager.js` 生成候选 YAML，校验通过才提交缓存、索引、脚本和 `data/active_config.yaml`；用 `PUT /configs?force=true` 和 `{}` 读取核心启动时指定的路径。内核拒绝时回退，未完成的事务在开机时恢复。接管失败时保留可管理的配置并给出提示。内核更新以 `data/mihomo` 覆盖随包核心，下载压缩包在摘要验证后解压；失败时可移除覆盖文件回到内置核心。
- 按需求生成 `external-controller: 0.0.0.0:9090` 和 `external-ui: /data/adb/modules/mihomo_flclash_webui/ui`，通过随机密钥与双栈 INPUT `MFW_GUARD` 限制访问。若不能建立防护，不启动 9090。不要清空系统防火墙；任何第三方删除该链都可能使 9090 对外可达。备用服务仅监听 `127.0.0.1:9091`。面板密钥只存当前浏览器会话；本地持久化文件受 Root 权限保护但不加密。
- `allow-lan: false`、`mixed-port: 7890`；唯一透明捕获路径是 Mihomo native TUN `mfw-tun`，`stack: gvisor` 且 `auto-route`/`auto-redirect` 关闭。gVisor 在用户态处理 TUN TCP/UDP，不依赖 Android system TCP NAT/listener 路径。模块只对 UID 策略选中的本机 TCP/UDP 包设置 fwmark `0x80000000/0x80000000`，通过优先级 100、路由表 100 定向到 TUN；不同时安装 TPROXY listener、PREROUTING 投递或 DNS NAT。TUN 的 DNS hijack 处理 UDP/TCP 53，Mihomo DNS 监听为 `127.0.0.1:1053`；Private DNS（853）和 DoH/DoQ（通常 443）不等于端口 53。UID 0、回环、组播及私网目标排除；`nju.edu.cn` 由脚本直连。策略冲突时拒绝覆盖现有路由；只处理本机 OUTPUT，不接管热点转发，也不是断网保护器。`script/tproxy.sh` 保留防护、应用清单和旧 TPROXY 规则清理入口，不用于当前流量接管。
- 跳过 UID 0（含核心）、回环、组播及私网段，包括 `10/8`、`172.16/12`、`192.168/16`、`100.64/10`、`127/8`、`fc00::/7`、`fe80::/10`；`only` 模式仅给名单 UID 的 TCP/UDP 包打标，`bypass` 模式先让名单 UID 返回，再给其他可代理包打标。TUN 入站接收带标记流量并处理 TCP/UDP；`any:53` 与 `tcp://any:53` 由 Mihomo native TUN DNS hijack 处理。auto-route 关闭时模块显式维护 table 100 和 fwmark rule，不修改系统默认路由。在线订阅下载优先用随包 curl 默认解析器直连并协商/解压压缩响应，失败后尝试固定 DNS 直连及本机 Mihomo 混合端口（默认 `127.0.0.1:7890`）代理；仅内网可解析的订阅建议导入本地文件。HTTP 链接不加密，建议只使用 HTTPS。

- TUN 架构参考：FlClash 的 [Android VpnService](https://github.com/concord-net/FlClash/blob/main/android/service/src/main/java/com/follow/clash/service/VpnService.kt) 建立 VPN/TUN 接口并交给 Mihomo；官方 [Mihomo TUN DNS hijack 文档](https://wiki.metacubex.one/config/inbound/tun/) 的 `dns-hijack` 属于 TUN 入站。本模块使用单一 native TUN，不叠加第二套 TPROXY、PREROUTING 或 DNS NAT；模块维护 UID MARK 与 table 100 策略路由。

### 本机管理接口

CGI：`http://127.0.0.1:9091/cgi-bin/api.sh?action=...`。面板统一发 POST，`Content-Type: text/plain`，请求为 JSON，含 `key`。原生客户端可用 `X-MFW-Key` 请求头调用兼容 GET：`list`、`script`、`bypass`、`activate&id=...`、`refresh&id=...`、`delete&id=...`。不从地址栏接收密钥。Mihomo 的 REST 端口另用 Bearer 认证。CGI 检查 JSON 的 `ok`、`code`、`error`，并发修改时可能返回 409。

| action | POST 额外字段 / 返回 |
|---|---|
| basic | 无额外字段时读取基本配置、默认值和可选 Wi-Fi 地址。传 `settings` 和 `expected` 校验后保存。局域网共享须另行确认。损坏的基本配置可在页面检查默认值后手动保存修复。 |
| list | profiles、active_id、running、uptime、enabled、tun、tun_ready、warning、delay_timeout |
| add / profile-upload | 在线订阅：name 可留空以自动识别远程标题，type/uri、可选 auto_update/update_interval；本地选择器：filename/content（最多 8 MiB），上传后缓存为本地文件订阅 |
| profile-settings | id、auto_update、update_interval（3600–604800 秒） |
| usage / geo / public-ip / device-traffic | 内核历史 / 本地 IP 属地 / 当前规则出站公网 IP 与属地 / 设备网卡累计与今日、本月汇总。后两项仅支持经认证的 POST；直连模式或无活动节点时前端跳过 `public-ip`。 |
| apps | 不传字段读取应用标签、包名、UID；传 mode（bypass/only）、entries 保存 |
| backup / restore | active_only 可选 / payload、keep_routing 可选。本机加密与解密由浏览器完成 |
| webdav-upload / webdav-download | url、user、password、filename；上传加密备份 Base64 或下载密文，不落盘凭据 |
| core-info / core-update | 检查官方发行版 / version、sha256；只安装官方 Android arm64 且摘要匹配的核心 |
| activate / refresh / delete | id |
| script | 无字段读取；传 script 字符串保存 |
| bypass | 无字段读取；传 bypass 字符串数组更新 |
| tun | enabled 布尔值；`tproxy` 仍作为旧客户端兼容别名 |
| reload / restart | 重新处理当前缓存 / 重启核心 |

## 4. 故障恢复与卸载

如果显示「尚未初始化」，先确认已重启且模块已启用，再点一次「操作」。日志不在系统 `/data/` 根目录，而在 **`/data/adb/modules/mihomo_flclash_webui/data/`**，需要 Root 权限查看。`install.log` 表示安装脚本执行到了最后；`service.log` 的 `入口=service`、`入口=completed`、`入口=action` 分别代表开机、开机完成和手动补启动。只有 `action` 记录时，之前没有可见的自动启动记录。`start.stage` 是最近一次初始化阶段；如果数据目录不可写，入口会尝试写到模块根目录的 `startup-error.log`。

排查时只需提供「最近启动阶段」、启动退出码、内核/管理服务状态及失败提示。**不要发送「管理密钥」或整个操作页截图**。9090 未就绪但管理服务已运行时，可先用 9091 备用页。`TUN：未接管` 只表示当前未安装本模块的 TUN policy，不等同于模块未初始化。

首选在面板关闭 TUN 接管。如果无法访问面板，以下命令只在**自己的手机 Root 终端**运行：

```sh
M=/data/adb/modules/mihomo_flclash_webui
sh "$M/action.sh"
sh "$M/script/tun.sh" status
# 持久关闭 TUN 接管并立即撤销本模块的流量规则；不停止本机面板
touch "$M/data/tproxy.off"
sh "$M/script/tun.sh" disable
```

恢复接管用面板开关；`tproxy.off` 是为既有安装保留的历史标志名。`script/tproxy.sh` 仅用于兼容旧 TPROXY 规则清理，不要用它代替 `tun.sh disable`。必要时在管理器停用本模块并重启，或执行 `sh "$M/script/runtime.sh" stop` 后重启。不要使用 `iptables -F` 或清空系统路由表。诊断查看 `$M/data` 下的 `service.log`、`httpd.log`、`core.log`、`cgi.log`、`transform.log`、`check.log`、`worker.log`、`firewall.log`。日志可能包含 URL 或节点信息，分享前先脱敏。卸载前备份自己的脚本和订阅；卸载会停止本模块进程并撤销自有链，模块数据由管理器移除。

## 5. 离线构建与上游二进制

当前项目已含上游依赖和预构建的 `bin/appmeta.dex`。在项目根目录的 Linux / macOS shell 或 Windows Git Bash 执行 `bash build.sh` 需 Python 3.9+ 与 `sh`，不需要 Node、Gradle、NDK 或 APK。若要从 Java 源码重建 DEX，另需 JDK 8+、Android SDK platform API 36 与 build-tools 36.0.0：

```sh
ANDROID_SDK_ROOT=/path/to/android-sdk sh tools/build-appmeta.sh
bash build.sh
```

`tools/android/MfwAppMetadata.java` 只依赖 Android framework，使用 `app_process` 的系统上下文调用 PackageManager。该构建脚本不下载依赖；SDK/JDK 版本由构建者提供。目标 Android 系统对隐藏的跨用户上下文 API 的访问尚未验证。

输出 `dist/mihomo-flclash-webui-v1.2.15-arm64-v8a.zip` 和 `.zip.sha256`。构建只收录白名单文件，不带 `data/key`、订阅缓存、日志、临时文件、主机验证器或构建工具。`script/override.js` 会收录，请勿在其中硬编码秘密。`tools/inputs.sha256` 固定落盘依赖摘要；`tools/fetch.py` 固定原始下载摘要。缺少上游依赖时用 `bash build.sh --fetch`。若修改 Java helper，先按上文重建 `bin/appmeta.dex`；校验不通过不要跳过。

| 依赖 | 下载与放置 |
|---|---|
| [Mihomo v1.19.35](https://github.com/MetaCubeX/mihomo/releases/download/v1.19.35/mihomo-android-arm64-v8-v1.19.35.gz) | gunzip 后放 `bin/mihomo`，Android 系统 `/system/bin/linker64` + libc/liblog/libdl，非完全静态 |
| [QuickJS-ng v0.18.0](https://github.com/quickjs-ng/quickjs/releases/download/v0.18.0/qjs-linux-aarch64) | 原文件重命名为 `bin/qjs`，静态 AArch64，必须支持 `--std`、`--script` 和 `os.exec` |
| [BusyBox 1.38.0](https://github.com/thejjw/busybox-static/releases/tag/v1.38.0) | 从 aarch64-linux-musl 包提取 `busybox` 到 `bin/busybox`，含 httpd、CGI、flock、chpst；不是任意精简版 |
| [curl 8.24.0](https://github.com/stunnel/static-curl/releases/tag/8.24.0) | 从 linux-aarch64-musl 包提取 `curl` 到 `bin/curl`，内嵌 CA，支持 `--dns-servers` |
| [js-yaml 4.3.3](https://www.npmjs.com/package/js-yaml/v/4.3.3) | `package/dist/js-yaml.min.js` → `script/js-yaml.min.js` |
| [MetaCubeX geodata](https://github.com/MetaCubeX/meta-rules-dat/releases/tag/latest) | 2026-12-14 快照，`country-lite.mmdb` → `data/Country.mmdb`（分流），`country.mmdb` → `data/Location.mmdb`（离线查询），`geosite.dat` → `data/GeoSite.dat`。latest 链接滚动更新；摘要变化会拒绝下载，请保留项目内已校验副本 |
| [Magisk 安装入口](https://github.com/topjohnwu/Magisk/blob/v30.6/scripts/module_installer.sh) | `META-INF/com/google/android/update-binary`，配合 `#MAGISK` updater-script |

上游代码与构建来源见相应链接和 `licenses/`。BusyBox 的对应版本源码为 [busybox-1.38.0.tar.bz2](https://busybox.net/downloads/busybox-1.38.0.tar.bz2)，配置见 `licenses/busybox.config`。此包面向个人设备；再次分发前请按各组件授权提供对应源码、许可及必要声明，并检查个人覆写规则内容。

## 6. 验证范围

主机可用同版本的受信任本机二进制执行 `python -I tools/smoke.py /absolute/path/to/qjs /absolute/path/to/mihomo`。仅对自己信任的 `override.js` 运行主机检查；主机验证器不运行 Android 的隔离脚本。它测试管理逻辑、原脚本转换、Windows 规则与回环节点过滤、离线 IP 库、两份配置的 `mihomo -t`，并以模拟的 Android 命令检查定时更新、计数及恢复回退，不会启动真实监听或修改路由。

另用 `python -I tools/flock-smoke.py` 测试主机文件锁模拟器的排他锁、非阻塞竞争、子命令退出码与释放行为；用 `python -I tools/boot-smoke.py /absolute/path/to/qjs` 在临时目录检查开机入口、管理锁忙、初始化失败、补启动和重复触发，以及经路径锁运行的真实 CGI 认证请求、单响应头、409 冲突响应和 IPv4/IPv6 防火墙 guard 调用。使用真实 QuickJS 和配置文件，模拟 Android 系统属性、BusyBox `flock FILE PROG`、服务进程和网络命令；网络规则完全由 mock 命令替代，不修改主机路由。

另用 `python -I tools/fd-lock-smoke.py` 模拟 FD3 指向锁文件、FD10 指向正在读取的 Shell 脚本、FD11 指向名字后缀相同但并非该锁的文件，验证只关闭正确的锁 FD。`tools/tproxy-mark-smoke.py` 静态检查 TUN policy、旧规则拒绝启用和迁移门禁；`tools/state-smoke.js` 在主机 smoke 中覆盖成功/失败迁移、远程订阅自动命名、本地选择器上传缓存与同名文件替换。`tools/route-smoke.py` 检查持久测速缓存和底部订阅菜单对 FAB/导航栏避让。`tools/boot-smoke.py` 的防火墙用例仍只验证旧 helper 的管理端口 guard，不宣称已安装真实 TUN policy。

另用 `python -I tools/line-ending-smoke.py` 检查安装器是否先设置 BusyBox 执行权限，再验证 BusyBox 并仅执行一次 Shell 行尾归一化；测试从 CRLF 脚本输入开始，要求输出与原始 LF 脚本逐字节一致，并检查恢复执行权限逻辑。

实机仍需检查：安装/重启、SELinux 下 CGI 与 chroot、真实订阅和远程规则集、TCP/UDP 与双栈路由、校园网直连、绕过名单、反复切换开关、断开连接及卸载回收。浏览器模拟数据验证不等于这些检查已通过。
