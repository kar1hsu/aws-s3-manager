# S3 文件管理器

在 macOS 和 Windows 上浏览、上传和下载 AWS S3 或兼容存储中的文件。可保存多个连接、配置自定义 S3 Endpoint，并为私有文件生成临时访问链接。

[English](#english) · [更新日志](CHANGELOG.md) · [MIT 许可证](LICENSE)

![S3 文件管理器 0.3.0 文件浏览界面，使用演示连接](docs/images/files-0.3.0.png)

## 下载 0.3.0

源码版本 **0.3.1** 新增连接排序和凭据查看功能，尚未发布安装包。下方下载的是已发布的 0.3.0。

| 系统 | 安装包 |
| --- | --- |
| macOS 13 及以上 · Apple 芯片（M 系列） | [s3-manager-0.3.0-macos-arm64.dmg][mac-arm64] |
| macOS 13 及以上 · Intel 芯片 | [s3-manager-0.3.0-macos-x64.dmg][mac-x64] |
| Windows 10 / 11 · x64 或 ARM64 | [s3-manager-0.3.0-windows-x64-arm64-setup.exe][win] |

[查看发布说明][release] · [下载 SHA-256 校验文件][checksums]

- **macOS**：打开 DMG，将「S3 文件管理器」拖入「应用程序」。应用使用开发证书签名，未经过 Apple 公证。若首次打开被拦截，先核对下载来源和 SHA-256，再到「系统设置 → 隐私与安全性」按系统提示允许打开。
- **Windows**：运行安装器并按向导完成安装，安装器会选用对应架构。安装器未签名，SmartScreen 可能提示未知发布者。请先核对下载来源和 SHA-256。Windows 安装包为交叉构建，尚未在 Windows 实机安装和运行验证。

### 配置文件

连接配置保存在当前用户目录：macOS 为 `~/.s3-manager-config.json`，Windows 为 `%USERPROFILE%\.s3-manager-config.json`。应用只读写此文件，不会自动读取或迁移旧名称的配置文件。替换应用前请先退出，并保留配置文件。

## 配置和使用

1. 打开「连接设置」，填写 Bucket 名称、存储区域、Access Key ID 和 Secret Access Key。先点「测试连接」，再保存。
2. AWS S3 可以留空 **S3 Endpoint**。使用兼容存储时，填入服务商提供的 S3 API 地址，包括 `https://`。例如 Silo 使用 `https://s3.ravioncore.dev`、区域 `us-east-1` 和你的 Bucket 名称。API 请求采用路径风格。
3. 如需用 CDN 或 CloudFront 生成普通链接，将基础 URL 填入 **访问域名**。
4. 在顶部选择器切换连接，可按名称、Bucket 或区域搜索。按 `⌘ K`（macOS）或 `Ctrl K`（Windows）打开选择器。
5. 在 0.3.1 中，点击 Access Key ID 或 Secret Access Key 右侧的**眼睛**可单独查看该项，再点隐藏。已保存的值仅供查看，隐藏后可输入新值替换，留空则沿用原值。
6. 在 0.3.1 中，有多个连接时可点击「连接设置」中的**排序**。拖动连接、用上下箭头微调，或按名称升序、降序排列。点击「保存排序」后，顶部选择器同步更新，重启后保留顺序。排序不会切换连接或保存表单里的其他修改。

文件页支持按名称筛选、全局前缀搜索、路径直达、图片预览和批量操作。上传沿用当前目录，支持拖放、逐文件进度和失败项重试。同名上传会覆盖原对象。

### 普通链接与临时链接

| 操作 | 用法 |
| --- | --- |
| **复制文件链接** | 点击文件行的链接图标，或多选后批量复制。普通链接优先使用访问域名，其次使用自定义 S3 Endpoint，最后使用 AWS 默认对象地址。访问受 Bucket 或 CDN 的公开权限控制。 |
| **复制临时链接** | 打开文件行「… → 复制临时链接」，选择 5 分钟、15 分钟（默认）、1 小时、24 小时或 7 天。应用用当前连接的 S3 API 地址生成带签名的读取链接，可用于私有文件。 |

[查看临时链接界面](docs/images/temporary-link-0.3.0.png)。持有临时链接的人可读取该对象。实际有效期还取决于凭据状态和存储服务策略。[AWS 预签名 URL 说明][presigned]

## 开发与构建

项目使用 Electron、Vue 3、Element Plus 和 AWS SDK v3。开发需要 Node.js 22.12+ 和 npm，使用安装包可直接运行应用。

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

- `test:ui` 验证文件操作、临时链接、上传、连接排序和切换等桌面交互。
- `test:main` 验证实际打包的主进程、preload、配置持久化和下载落盘。
- `test:network` 通过本机 HTTP 服务验证真实 Fetch 和文件字节。
- `test:endpoint` 验证 Endpoint、连接顺序在重启后的恢复、上传下载、临时链接、AWS 默认地址和凭据遮蔽。默认使用隔离配置和模拟服务。以上四项 Electron 测试均可通过 `AWS_S3_SMOKE_DIST` 指定构建包。
- `test:artifact` 检查构建目录和 app.asar 是否误含配置或凭据。默认扫描 macOS arm64 构建。检查其他架构时，可用 `npm run test:artifact -- <目标目录或 app.asar 路径>`。

Silo 实测可运行 `AWS_S3_TEST_ENV=/绝对路径/测试凭据.env npm run test:endpoint`。凭据文件需包含 `AWS_ACCESS_KEY_ID`、`AWS_SECRET_ACCESS_KEY`、`AWS_DEFAULT_REGION`、`AWS_ENDPOINT_URL_S3` 和 `S3_BUCKET`。脚本仅允许 `https://s3.ravioncore.dev`、区域 `us-east-1` 下的 `app-storage`、`private-assets` 或 `public-assets`，并会在 `s3-manager-acceptance/` 下留存独立测试对象。Silo 私有桶和公开桶的链接及文件读取已通过实测，AWS 默认连接通过隔离回归。

### 凭据与桌面网络

访问密钥以明文保存在本机配置文件中，设置页默认不将已保存的密钥填入输入框。切换连接或窗口失去焦点后，已显示的凭据会恢复遮蔽。请保护配置文件、`.env` 和临时签名链接，避免将它们提交到仓库或写入公开日志。测试使用专用凭据，应用构建环境不应提供 `VUE_APP_*` 形式的密钥。

桌面端启用渲染进程沙箱和上下文隔离，preload 仅提供配置读写。为支持未配置 CORS 的 S3 服务，桌面端仍使用 `webSecurity: false`，并限制应用导航、弹窗和本地协议访问。

---

## English

**S3 Manager** is a desktop client for browsing, uploading and downloading files on AWS S3 and compatible storage. It supports multiple connections, custom S3 endpoints and temporary links for private files.

[中文](#s3-文件管理器) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)

### Download 0.3.0

Source version **0.3.1** adds connection ordering and credential visibility controls. The installers below are for the current public release, 0.3.0.

| Platform | Installer |
| --- | --- |
| macOS 13 or later · Apple silicon | [s3-manager-0.3.0-macos-arm64.dmg][mac-arm64] |
| macOS 13 or later · Intel | [s3-manager-0.3.0-macos-x64.dmg][mac-x64] |
| Windows 10 / 11 · x64 or ARM64 | [s3-manager-0.3.0-windows-x64-arm64-setup.exe][win] |

[Release notes][release] · [SHA-256 checksums][checksums]

On macOS, open the DMG and drag **S3 文件管理器** into **Applications**. The app uses an Apple Development signature and has no Apple notarization. If macOS blocks the first launch, check the download source and checksum before following the prompt in **System Settings → Privacy & Security**.

On Windows, run the installer. It selects x64 or ARM64 automatically. SmartScreen may flag the unsigned installer as having an unknown publisher. Check the download source and checksum first. The Windows installer was cross-built and awaits installation and runtime testing on Windows hardware.

**Configuration file**. Connections are stored in `~/.s3-manager-config.json` on macOS or `%USERPROFILE%\.s3-manager-config.json` on Windows. The app reads and writes only this file; files with the previous name are not automatically loaded or migrated. Quit the app before replacing it and keep your configuration file.

### Connect and share files

Enter the bucket name, region, Access Key ID and Secret Access Key in connection settings, then test and save. Leave **S3 Endpoint** blank for AWS, or enter the API URL provided by your S3-compatible service. Fill in **访问域名** only if you want a custom base URL for ordinary links, such as a CDN URL. Leave saved credential fields blank to keep them. Use `⌘ K` or `Ctrl K` to find and switch connections.

In **0.3.1**, use the eye beside either credential to show or hide it. Saved values are read-only while visible. Hide a saved value to enter a replacement. Switching connections or leaving the window hides both fields.

With multiple connections in **0.3.1**, choose **排序** in connection settings. Drag rows, use the arrows or sort by name in either direction. **保存排序** saves the order for both the list and the quick switcher across restarts. It keeps your active connection and leaves pending form edits unsaved.

- **Copy file link** uses the configured CDN URL, custom S3 endpoint, or default AWS object URL, in that order. The bucket or CDN determines whether the recipient can open it. Batch copying uses ordinary links.
- **Copy temporary link** in the file’s more menu creates a signed read URL using the active S3 API endpoint. Choose 5 minutes, 15 minutes (default), 1 hour, 24 hours or 7 days. Anyone with the URL can read the object while the signature, credentials and storage policy allow it. [AWS presigned URL documentation][presigned]

[Temporary link dialog](docs/images/temporary-link-0.3.0.png) · [Application screenshot](docs/images/files-0.3.0.png)

### Develop, build and test

Use Node.js 22.12+, then run `npm ci` and `npm run electron:serve`. Development takes place on `0.x`, and verified changes merge into `main`. The [build](#开发与构建) and [test](#验证) commands above cover both Mac installers, the combined Windows installer, and isolated Electron tests. Silo private and public buckets were tested against the live service. Regression tests for default AWS connections use an isolated fixture.

Connection credentials are stored in plaintext in the local configuration file. Saved credentials stay out of the inputs by default. Keep configuration files, environment files and signed URLs out of public logs and source control. The desktop app uses renderer sandboxing and context isolation, and keeps `webSecurity: false` to connect to S3 services without a CORS configuration.

[release]: https://github.com/kar1hsu/s3-manager/releases/tag/v0.3.0
[mac-arm64]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.0/s3-manager-0.3.0-macos-arm64.dmg
[mac-x64]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.0/s3-manager-0.3.0-macos-x64.dmg
[win]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.0/s3-manager-0.3.0-windows-x64-arm64-setup.exe
[checksums]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.0/SHA256SUMS.txt
[presigned]: https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html
