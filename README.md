# Bun Image Processor (图片格式转换与压缩软件)

这是一个使用 Bun 开发的高性能、跨平台的图片格式转换与压缩工具。它支持**双模运行**：
1. **Web GUI 模式**（不加任何参数运行时）：启动本地 Web 服务器并自动在浏览器中打开一个高颜值的极简暗黑风格界面，支持拖拽、批量转换、实时预览压缩率、直接保存到本地磁盘或打包下载 ZIP。
2. **CLI 命令行模式**（传递文件或目录参数时）：直接在终端执行高效的批处理，完美整合到自动化脚本中。

## 功能特性

- **高性能原生内核**：基于 Bun 內置的 `Bun.Image` 原生多线程硬件加速解码与编码（取代传统 Sharp/Squoosh，无需繁重的 node_modules 依赖）。
- **主流格式支持**：支持 PNG, JPEG, WebP, AVIF, HEIC, GIF, BMP, TIFF 的相互转换。
- **自定义压缩率**：支持 1-100% 压缩质量调节。
- **智能调整尺寸 (Resize)**：支持指定像素宽度/高度，可自主选择是否保持原始宽高比。
- **直接保存本地磁盘**：作为本地运行的 Web GUI，网页端可以直接控制服务端将转换好的文件批量写入你指定的任何本地路径（如 `./converted`），无需浏览器频繁弹窗确认。
- **离线 ZIP 打包**：前端集成 JSZip 库，在不开启“保存到本地目录”时，也可打包成 ZIP 文件一键下载。
- **单文件无依赖打包**：可以将所有 JS/TS 逻辑、HTML 模板和 CSS 样式全部打包进一个独立的二进制可执行文件中，目标机器不需要安装 Node.js 或 Bun 即可双击运行。

---

## 快速开始

### 1. 安装依赖

本工程已完成开发，可直接使用。你可以使用 Bun 启动开发服务器：

```bash
bun install
```

### 2. 启动开发模式

在开发环境下运行（不传参数默认启动 Web GUI 并自动打开默认浏览器）：

```bash
bun run dev
```

如果你想测试 CLI 模式的图片转换：

```bash
bun run dev -f webp -q 80 ./input-image.png -o ./output-dir
```

---

## 打包单文件可执行二进制 (Single-file executable)

### 编译当前平台的可执行文件

直接运行以下命令，会在根目录生成一个名为 `bun-img` 的单文件可执行二进制文件：

```bash
bun run build
```

在 macOS / Linux 上运行生成的二进制：

```bash
# 启动 Web GUI 模式
./bun-img

# 运行 CLI 模式，将当前目录下的所有图片转换为 WebP 格式，质量为 75
./bun-img -f webp -q 75 .
```

### 跨平台编译 (Cross-Compilation)

本工程配置了支持同时生成 macOS (Apple Silicon & Intel), Linux (x64) 以及 Windows (x64) 二进制的脚本：

```bash
bun run build:all
```

执行后将在 `dist/` 文件夹下生成以下平台对应的独立执行程序：
- `dist/bun-img-macos-arm64` (Apple Silicon 芯片 macOS 机器)
- `dist/bun-img-macos-x64` (Intel 芯片 macOS 机器)
- `dist/bun-img-linux-x64` (Linux 服务器/桌面机器)
- `dist/bun-img-windows-x64.exe` (Windows 机器)

---

## 命令行参数 (CLI) 详解

```bash
bun-img [选项] <文件或目录路径...>
```

### 可用选项：

| 参数 | 缩写 | 描述 | 默认值 |
| :--- | :--- | :--- | :--- |
| `--format` | `-f` | 输出图片格式 (`webp`, `jpeg`, `png`, `avif`, `heic`) | `webp` |
| `--quality` | `-q` | 压缩率 / 质量 (`1`-`100`) | `80` |
| `--out-dir` | `-o` | 转换后图片的输出目录 | 当前目录下的 `./converted` |
| `--width` | `-w` | 调整图片宽度 (像素) | 保持原图宽度 |
| `--height` | - | 调整图片高度 (像素) | 保持原图高度 |
| `--no-aspect`| - | 禁用保持宽高比，强制拉伸图片填充宽高 | 保持宽高比 |
| `--help` | `-h` | 显示帮助菜单并退出 | - |

### 示例用法：

1. **基本转换：**
   ```bash
   ./bun-img my-photo.png
   # 在当前目录下生成 converted/my-photo.webp
   ```

2. **批量转换整个目录的图片：**
   ```bash
   ./bun-img -f avif -q 60 /Users/username/Pictures/
   # 递归扫描该目录下所有图片，转换成 avif 格式，并将体积大幅度压缩（质量为 60%）
   ```

3. **转换并调整大小：**
   ```bash
   ./bun-img -f jpeg -q 90 -w 1280 ./raw-images -o ./web-optimized
   # 将 ./raw-images 中所有图片宽度缩放至 1280px (保持宽高比)，压缩质量为 90%，并保存到 ./web-optimized
   ```
