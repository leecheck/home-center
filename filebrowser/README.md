# 家庭网盘 · File Browser 定制版

基于 [File Browser v2.63.23](https://github.com/filebrowser/filebrowser/tree/e8a388f840173580116f2743813d03b22286e44e)（`e8a388f`）。归档时的家庭版为 `2.63.23-home.20261017`，面向家用 OpenWrt x86-64 小主机，使用 Go 后端和 Vue 前端。

## 照片上传和下载

- **批量上传**　先进入目标文件夹。手机点右上角 **⋮ → 批量上传 → 选择照片（可多选）**，电脑点顶部上传图标。选好后自动上传，遇到同名文件可确认处理方式。上传过程中保持页面打开。
- **其他文件**　使用 **选择文件（可多选）**。浏览器支持目录选择时，还会显示 **选择文件夹**。
- **逐张下载**　多选照片后点 **下载 → 逐张下载原图**。如果浏览器限制连续下载，可允许该站点下载多个文件，或逐个点 **单独下载**。队列的“已提交”表示请求已交给浏览器，保存结果请看下载记录。
- **混合选择**　逐张下载只处理选中的图片。要同时带上文件夹或其他文件，展开 **下载为压缩包**，选择 ZIP 等格式。

## 本地构建与测试

在本目录打开 PowerShell，使用 Node.js 24、pnpm 10.33.4 和 Go 1.25 或以上版本。依赖版本见 [package.json](frontend/package.json) 和 [go.mod](go.mod)。

先安装锁定的前端依赖，运行上传、重名处理和原图下载测试，再执行类型检查和生产构建。

```powershell
pnpm --dir frontend install --frozen-lockfile
pnpm --dir frontend exec vitest run src/utils/__tests__/upload.test.ts src/views/files/__tests__/upload-conflict-resolution.test.ts src/utils/__tests__/individual-download.test.ts
pnpm --dir frontend run build
```

[Go 嵌入声明](frontend/assets.go) 会把 `frontend/dist` 编进可执行文件。每次改动前端都要先完成上面的生产构建，再重新编译 Go 程序。

### Windows 本机试用

在独立目录中试传几张测试照片。首次创建数据库时，管理员 `admin` 的随机密码会显示在终端。用浏览器打开 [本机网盘](http://127.0.0.1:8080/)，按 Ctrl+C 停止服务。

```powershell
New-Item -ItemType Directory -Force -Path ./.local/files | Out-Null
go run -buildvcs=false . -a 127.0.0.1 -p 8080 -r ./.local/files -d ./.local/filebrowser.db --disablePreviewResize
```

开发前端时，可在另一个终端从本目录执行 `pnpm --dir frontend run dev`，打开 Vite 输出的地址。[开发代理](frontend/vite.config.ts) 将 API 请求转发到本机 8080 端口。

### 构建 OpenWrt x86-64 程序

在独立 PowerShell 窗口中执行以下命令。示例使用本地构建标识，正式发布时将它换成新版本号和对应的源码修订号。

```powershell
$env:GOOS = 'linux'
$env:GOARCH = 'amd64'
$env:CGO_ENABLED = '0'
$versionPkg = 'github.com/filebrowser/filebrowser/v2/version'
$flags = "-s -w -X $versionPkg.Version=2.63.23-home.local -X $versionPkg.CommitSHA=local"
go build -mod=readonly -buildvcs=false -ldflags $flags -o ./build/filebrowser .
```

产物为 `build/filebrowser`。在 OpenWrt 上更新前，先核对 `/etc/init.d/filebrowser` 指向的程序、数据库和共享目录，备份原程序和数据库。归档时的服务使用 8081 端口。仓库中的 [compose.yaml](compose.yaml) 引用上游镜像，直接启动它不会加载本目录的定制代码。

## 维护入口

| 功能 | 相关源码 |
| --- | --- |
| 目录工具栏与选中项 | [FileListing.vue](frontend/src/views/files/FileListing.vue) |
| 上传选择、进度、重名检查 | [Upload.vue](frontend/src/components/prompts/Upload.vue)、[UploadFiles.vue](frontend/src/components/prompts/UploadFiles.vue)、[upload.ts](frontend/src/utils/upload.ts) |
| 原图下载、停止及重试 | [Download.vue](frontend/src/components/prompts/Download.vue)、[individual-download.ts](frontend/src/utils/individual-download.ts) |
| 中文提示 | [zh-cn.json](frontend/src/i18n/zh-cn.json) |
| 原图预览 | [启动参数](cmd/root.go)、[预览处理](http/preview.go) |

`--disablePreviewResize` 让大图预览直接返回原文件，列表缩略图另行控制。排查目录加载慢时，也可核对启动参数 `--disableImageResolutionCalc` 和 `--disableTypeDetectionByHeader`。

本地运行数据放在 `.local/`，编译产物放在 `build/`。提交时保留 `go.sum`、`frontend/pnpm-lock.yaml`、`frontend/dist/.gitkeep` 和 `img/testdata/` 中的测试样本。

---

## 上游项目说明

> [!WARNING]
> 
> **File Browser is archived on 2026-09-01**. The last planned release has already shipped. There will be no further releases, bug fixes, or security fixes.   

<p align="center">
  <img src="./branding/banner.png" width="550"/>
</p>

File Browser provides a file managing interface within a specified directory and it can be used to upload, delete, preview and edit your files. It is a **create-your-own-cloud**-kind of software where you can just install it on your server, direct it to a path and access your files through a nice web interface.

**Background:** [Update On File Browser](https://hacdias.com/2026/03/11/filebrowser/), March 2026.

## Security

Published advisories are listed under [security advisories](https://github.com/filebrowser/filebrowser/security/advisories), and reporting instructions are in [SECURITY.md](SECURITY.md). This project has known security issue classes that remain unaddressed and will not be fixed:

- **Command execution, runner, and hooks** (opt-in, disabled by default, [#5199](https://github.com/filebrowser/filebrowser/issues/5199))
- **Session and JWT handling** ([#5216](https://github.com/filebrowser/filebrowser/issues/5216))

If you keep running File Browser, treat it as unmaintained software:

- **Do not expose it directly to the internet.** Put it behind a reverse proxy that terminates TLS and performs its own authentication.
- **Keep the command runner disabled.** It is off by default, so leave it off. See [#5199](https://github.com/filebrowser/filebrowser/issues/5199) and [`docs/command-execution.md`](docs/command-execution.md).
- **Run it unprivileged, inside a container**, with only the directory you intend to serve mounted into it.

## Documentation

Documentation on how to install, configure, and build this project lives in [`docs`](docs) in this repository.

[CONTRIBUTING.md](CONTRIBUTING.md) documents how to build and develop the project, which remains useful to anyone forking it.

## License

[Apache License 2.0](LICENSE) © File Browser Contributors
