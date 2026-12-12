<p align="center"><img src="public/icon.png" width="80" alt=""></p>
<h1 align="center">S3 Manager</h1>

<p align="center">Browse AWS S3 and compatible storage on macOS and Windows. Switch buckets and share private files with expiring links.</p>
<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong> · <a href="#download-and-install">Download</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="LICENSE">MIT license</a></p>

![English file browser in 0.3.1 using a demo connection](docs/images/files-en-0.3.1.png)

## Download and install

**[0.3.1][release] is available.** Switch between English and Simplified Chinese, reorder your connections and reveal saved credentials on demand. This release also includes a redesigned high-resolution app icon.

| Platform | Installer |
| --- | --- |
| macOS 13 or later · Apple silicon | [s3-manager-0.3.1-macos-arm64.dmg][mac-arm64] |
| macOS 13 or later · Intel | [s3-manager-0.3.1-macos-x64.dmg][mac-x64] |
| Windows 10 / 11 · x64 or ARM64 | [s3-manager-0.3.1-windows-x64-arm64-setup.exe][win] |

[Release notes][release] · [SHA-256 checksums][checksums]

Verify the source and SHA-256 checksum before installing.

- **macOS** — Open the DMG and drag **S3 文件管理器** to **Applications**. The app uses an Apple Development signature and has no Apple notarization. If macOS blocks the first launch, check the prompt in **System Settings → Privacy & Security**.
- **Windows** — Run the installer. It selects the appropriate architecture automatically. SmartScreen may flag the unsigned installer. The Windows package was cross-built and still needs testing on Windows hardware.

## Connect your first bucket

1. Open **Connections** (连接设置). Enter the bucket name, region, Access Key ID and Secret Access Key.
2. Check the two optional URLs below. Click **Test connection** (测试连接), then **Save and open files** (保存并打开文件).
3. Filter the current folder by filename, search the bucket by key prefix or click an image name to preview it. Drag files into the upload area to track progress and retry individual failures. **Uploading to an existing key overwrites the object.**

| Optional field | When to use it | Example |
| --- | --- | --- |
| S3 Endpoint | Leave blank for AWS S3. For compatible storage, enter the provider's S3 API URL. | For Silo, use `https://s3.ravioncore.dev` with region `us-east-1`. Requests use path-style addressing. |
| Public base URL (访问域名) | Serve ordinary links through a custom domain or CDN. This setting leaves API requests unchanged. | `https://cdn.example.com` |

## Share files

| Goal | Action | Who can open the link |
| --- | --- | --- |
| Copy an ordinary link | Click the link icon on a file row or select multiple files to copy links in bulk. | The bucket or CDN controls access. The app uses the public base URL, custom endpoint or AWS object URL, in that order. |
| Share a private file temporarily | Choose **… → Copy temporary link** (复制临时链接) and select an expiry time. | Anyone with the link can read that file while the signature is valid. The app signs the link with the active S3 API endpoint. |

The default expiry is **15 minutes**. You can also choose 5 minutes, 1 hour, 24 hours or 7 days. Expired credentials or changes to storage policies may end access sooner. [AWS presigned URL guide][presigned]

## Connections and language

- **Switch buckets** with `⌘ K` or `Ctrl K`. Search by connection name, bucket or region. Each connection remembers the last folder you opened.
- **Change the language (0.3.1)** from the [globe menu](docs/images/language-en-0.3.1.png) at the bottom left of the sidebar. Choose **System default**, **简体中文** or **English**. You can also use the arrow keys, then press `Enter` to confirm or `Esc` to cancel. Changes apply immediately and persist across restarts. The default follows the system language, using Simplified Chinese for Chinese locales and English otherwise.
- **Sort connections (0.3.1)** under **Connections → Sort** when you have multiple connections. Drag rows, use the arrows or sort by name. **Save order** updates the quick switcher and keeps the active connection and any pending form edits.
- **View credentials (0.3.1)** with the eye next to each field. Saved values are read-only while visible. Hide a value to enter a replacement, or leave it blank to keep it. Switching connections or leaving the window hides both fields.

### Local configuration

| Platform | Connection file |
| --- | --- |
| macOS | `~/.s3-manager-config.json` |
| Windows | `%USERPROFILE%\.s3-manager-config.json` |

**This file stores access keys in plaintext.** Keep it private and out of version control. The language preference is stored separately on the device.

**Upgrading to 0.3.1** — Quit the app and keep your configuration file in place. If your home folder contains only the older `.aws-s3-manager-config.json`, back it up and copy it to `.s3-manager-config.json`. The app does not migrate the file automatically. If both files exist, keep the current one intact.

## Development

S3 Manager uses Electron, Vue 3, Vue I18n, Element Plus and AWS SDK v3. Install Node.js 22.12+ and npm. Develop on `0.x` and merge verified changes into `main`.

```bash
git clone https://github.com/kar1hsu/s3-manager.git
cd s3-manager
npm ci
npm run electron:serve
```

Use `npm run serve` for a browser preview. Test desktop configuration and network behavior in Electron. Keep the keys and placeholders in [English](src/locales/en-US.json) and [Simplified Chinese](src/locales/zh-CN.json) in sync. After changing the [icon master](assets/icons/app-icon-source.png), run `bash assets/icons/build-icons.sh` on macOS.

### Build and test

```bash
npm run lint -- --no-fix
npm test
npm run electron:build:current -- --dir
AWS_S3_SMOKE_DIST=dist_electron/bundled npm run test:ui
npm run test:main
npm run test:network
npm run test:endpoint
npm run test:artifact
```

The Electron tests cover switching languages and connections, persistence, uploads, downloads, sharing and credential masking. They use isolated test data by default. Set `AWS_S3_SMOKE_DIST` to target a specific bundle. The artifact scan defaults to macOS arm64. For other platforms, use `npm run test:artifact -- <build-directory-or-app.asar>`.

```bash
npm run electron:build:mac -- --arm64 --publish never
npm run electron:build:mac -- --x64 --publish never
npm run electron:build:win -- --x64 --arm64 --publish never
```

Packages go to `dist_electron/`. Mac builds use `/usr/bin/python3` from Xcode Command Line Tools. The Windows command produces a combined x64 and ARM64 NSIS installer.

Keep credentials, environment files and signed URLs out of logs and source control. Never pass keys through `VUE_APP_*` variables. The desktop app uses renderer sandboxing and context isolation. The preload exposes configuration access and a read-only system language. To support storage services without CORS, the app uses `webSecurity: false` and restricts navigation, pop-ups and local protocol access. See the [testing notes in Chinese](README.md#验证) for the optional live Silo test.

[release]: https://github.com/kar1hsu/s3-manager/releases/tag/v0.3.1
[mac-arm64]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.1/s3-manager-0.3.1-macos-arm64.dmg
[mac-x64]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.1/s3-manager-0.3.1-macos-x64.dmg
[win]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.1/s3-manager-0.3.1-windows-x64-arm64-setup.exe
[checksums]: https://github.com/kar1hsu/s3-manager/releases/download/v0.3.1/SHA256SUMS.txt
[presigned]: https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html
