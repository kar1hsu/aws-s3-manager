<p align="center"><img src="public/icon.png" width="80" alt=""></p>
<h1 align="center">S3 文件管理器</h1>

<p align="center">在 macOS 和 Windows 上管理 AWS S3 和兼容存储，快速切换存储桶，按需分享私有文件。</p>
<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a> · <a href="#下载与安装">下载</a> · <a href="CHANGELOG.md">更新日志</a> · <a href="LICENSE">MIT 许可证</a></p>

![0.3.1 中文界面，使用演示连接浏览文件](docs/images/files-zh-0.3.1.png)

## 下载与安装

**[0.3.1][release] 已发布。** 现在可以在侧栏切换简体中文和英文、调整连接顺序，并按需查看已保存的凭据。本版也更新了高清应用图标。

| 系统 | 安装包 |
| --- | --- |
| macOS 13 及以上 · Apple 芯片（M 系列） | [s3-manager-0.3.1-macos-arm64.dmg][mac-arm64] |
| macOS 13 及以上 · Intel 芯片 | [s3-manager-0.3.1-macos-x64.dmg][mac-x64] |
| Windows 10 / 11 · x64 或 ARM64 | [s3-manager-0.3.1-windows-x64-arm64-setup.exe][win] |

[查看发布说明][release] · [下载 SHA-256 校验文件][checksums]

下载后请核对来源和 SHA-256。

- **macOS** 打开 DMG，将「S3 文件管理器」拖入「应用程序」。应用使用 Apple 开发证书签名，尚未公证。首次打开若被拦截，可在「系统设置 → 隐私与安全性」中查看提示。
- **Windows** 运行安装器，按向导安装对应架构的版本。安装器未签名，SmartScreen 可能提示未知发布者。Windows 安装包为交叉构建，尚未在 Windows 实机验证。

## 连接第一个存储桶

1. 在「连接设置」中填写 Bucket 名称、存储区域、Access Key ID 和 Secret Access Key。
2. 根据服务商填写下面两个可选地址，点击「测试连接」。成功后选择「保存并打开文件」。
3. 在文件页按名称筛选当前目录，或用全局前缀搜索跨目录查找文件。点击图片名可预览。拖放上传支持逐文件进度和失败重试，**同名上传会覆盖原对象**。

| 可选地址 | 何时填写 | 示例 |
| --- | --- | --- |
| S3 Endpoint | 连接兼容存储时填写服务商的 API 地址。AWS S3 可留空。 | Silo 使用 `https://s3.ravioncore.dev`，区域为 `us-east-1`，请求采用路径风格。 |
| 访问域名 | 需要通过 CDN 或自己的域名分享普通链接时填写。此项不改变 API 请求地址。 | `https://cdn.example.com` |

## 分享文件

| 需求 | 操作 | 访问条件 |
| --- | --- | --- |
| 复制普通链接 | 点击文件行的链接图标，或多选后批量复制。 | 按访问域名、自定义 Endpoint、AWS 对象地址的顺序选用。能否打开取决于存储桶或 CDN 权限。 |
| 临时分享私有文件 | 点击文件行的「… → 复制临时链接」，选择有效期。 | 使用当前连接的 API 地址签名。持有链接的人在有效期内就能读取该文件。 |

临时链接默认 **15 分钟**，另可选择 5 分钟、1 小时、24 小时或 7 天。凭据失效或存储策略变化可能使链接提前失效。[查看操作界面](docs/images/temporary-link-0.3.1.png) · [AWS 预签名 URL 说明][presigned]

## 连接与语言

- **快速切换** 按 `⌘ K` 或 `Ctrl K`，用名称、Bucket 或区域查找连接。每个连接会记住上次浏览的目录。
- **切换语言（0.3.1）** 打开侧栏左下角的[语言菜单](docs/images/language-zh-0.3.1.png)，选择「跟随系统」「简体中文」或「English」。也可用方向键选择，按 `Enter` 确认或 `Esc` 取消。切换立即生效，重启后保留选择。默认跟随系统，中文系统显示简体中文，其他语言显示英文。
- **调整顺序（0.3.1）** 有多个连接时，在「连接设置 → 排序」中拖动、点击上下箭头或按名称排序。「保存排序」同步更新顶部选择器，保留当前连接和未提交的表单内容。
- **查看凭据（0.3.1）** 点击各字段旁的眼睛分别查看或隐藏。已保存的值仅供查看，隐藏后输入新值可替换，留空则保留。切换连接或窗口失焦会恢复遮蔽。

### 本地配置

| 系统 | 连接配置文件 |
| --- | --- |
| macOS | `~/.s3-manager-config.json` |
| Windows | `%USERPROFILE%\.s3-manager-config.json` |

**此文件以明文存储访问密钥。** 请妥善保管，避免分享或提交到仓库。界面语言偏好单独保存在本机。

**升级到 0.3.1** 时，请先退出旧版并保留上述配置文件。若用户目录里只有旧文件 `.aws-s3-manager-config.json`，请先备份，再将它复制为 `.s3-manager-config.json`。应用不会自动迁移旧文件。若两个文件都存在，请勿覆盖当前配置。

## 开发与构建

项目使用 Electron、Vue 3、Vue I18n、Element Plus 和 AWS SDK v3。开发需要 Node.js 22.12+ 和 npm。

```bash
git clone https://github.com/kar1hsu/s3-manager.git
cd s3-manager
npm ci
npm run electron:serve
```

`main` 为发布主分支，`0.x` 为 0 系列开发分支。开发变更验证后合入 `main`。如需在浏览器预览界面，可运行 `npm run serve`。桌面配置和部分网络行为在 Electron 中验证。

```bash
npm run electron:build:mac -- --arm64 --publish never
npm run electron:build:mac -- --x64 --publish never
npm run electron:build:win -- --x64 --arm64 --publish never
```

默认产物目录为 `dist_electron/`。macOS 打包脚本使用 `/usr/bin/python3`，可通过安装 Xcode 命令行工具准备环境。Windows 命令生成包含 x64 和 ARM64 的 NSIS 安装器。

中英文文案分别保存在 [`zh-CN.json`](src/locales/zh-CN.json) 和 [`en-US.json`](src/locales/en-US.json)，两份文件须使用相同的键和插值参数。修改[图标原图](assets/icons/app-icon-source.png)后，在 macOS 上运行 `bash assets/icons/build-icons.sh`，同步生成应用、安装器和侧栏图标。

打包版按 `F12`，或 `⌘⌥I`（macOS）、`Ctrl+Shift+I`（Windows）打开开发者工具。也可以从终端直接启动应用的可执行文件，并传入 `--devtools` 或设置 `ELECTRON_OPEN_DEVTOOLS=1`。

### 验证

```bash
npm run lint -- --no-fix
npm test

# 先构建 Electron 应用，再验证渲染包和应用主进程
npm run electron:build:current -- --dir
AWS_S3_SMOKE_DIST=dist_electron/bundled npm run test:ui
npm run test:main
npm run test:network
npm run test:endpoint
npm run test:artifact
```

- `test:ui` 验证中英文切换、文件操作、临时链接、上传、连接排序和切换等桌面交互。
- `test:main` 验证实际打包的主进程、preload、配置持久化和下载落盘。
- `test:network` 通过本机 HTTP 服务验证真实 Fetch 和文件字节。
- `test:endpoint` 验证 Endpoint、连接顺序和语言偏好在重启后的恢复、上传下载、临时链接、AWS 默认地址和凭据遮蔽。默认使用隔离配置和模拟服务。以上四项 Electron 测试均可通过 `AWS_S3_SMOKE_DIST` 指定构建包。
- `test:artifact` 检查构建目录和 app.asar 是否误含配置或凭据。默认扫描 macOS arm64 构建。检查其他架构时，可用 `npm run test:artifact -- <目标目录或 app.asar 路径>`。

Silo 实测可运行 `AWS_S3_TEST_ENV=/绝对路径/测试凭据.env npm run test:endpoint`。凭据文件需包含 `AWS_ACCESS_KEY_ID`、`AWS_SECRET_ACCESS_KEY`、`AWS_DEFAULT_REGION`、`AWS_ENDPOINT_URL_S3` 和 `S3_BUCKET`。脚本仅允许 `https://s3.ravioncore.dev`、区域 `us-east-1` 下的 `app-storage`、`private-assets` 或 `public-assets`，并会在 `s3-manager-acceptance/` 下留存独立测试对象。Silo 私有桶和公开桶的链接及文件读取已通过实测，AWS 默认连接通过隔离回归。

### 凭据与桌面网络

请保护配置文件、`.env` 和临时签名链接，避免将它们提交到仓库或写入公开日志。测试使用专用凭据，应用构建环境不应提供 `VUE_APP_*` 形式的密钥。

桌面端启用渲染进程沙箱和上下文隔离，preload 仅提供配置读写和只读的系统语言。为支持未配置 CORS 的 S3 服务，桌面端仍使用 `webSecurity: false`，并限制应用导航、弹窗和本地协议访问。

[release]: https://github.com/kar1hsu/s3-manager/releases/tag/v0.3.1
[mac-arm64]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.1/s3-manager-0.3.1-macos-arm64.dmg
[mac-x64]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.1/s3-manager-0.3.1-macos-x64.dmg
[win]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.1/s3-manager-0.3.1-windows-x64-arm64-setup.exe
[checksums]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.1/SHA256SUMS.txt
[presigned]: https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html
