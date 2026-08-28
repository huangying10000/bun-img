import { join, resolve, dirname, extname, basename } from "path";
import { existsSync, mkdirSync, writeFileSync, readdirSync, statSync } from "fs";
import { spawn, exec } from "child_process";
import { promisify } from "util";
import htmlContent from "./index.html" with { type: "text" };
import cssContent from "./styles.css" with { type: "text" };
import jsContent from "./jszip.min.js" with { type: "text" };

const execAsync = promisify(exec);

// Helper function to show OS native folder selection dialog
async function selectDirectory(): Promise<string | null> {
  if (process.platform === "darwin") {
    try {
      const { stdout } = await execAsync(
        `osascript -e 'POSIX path of (choose folder with prompt "请选择保存图片的本地目录")'`
      );
      return stdout.trim();
    } catch (err: any) {
      if (err.message && err.message.includes("-128")) {
        console.log("用户取消了目录选择");
      } else {
        console.error("macOS 目录选择出错:", err);
      }
      return null;
    }
  } else if (process.platform === "win32") {
    try {
      const psCommand = `powershell -Command "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description = '请选择保存图片的本地目录'; if ($f.ShowDialog() -eq 'OK') { $f.SelectedPath }"`;
      const { stdout } = await execAsync(psCommand);
      return stdout.trim();
    } catch (err) {
      console.error("Windows 目录选择出错:", err);
      return null;
    }
  } else {
    try {
      const { stdout } = await execAsync(`zenity --file-selection --directory --title="请选择保存图片的本地目录"`);
      return stdout.trim();
    } catch (err) {
      try {
        const { stdout } = await execAsync(`kdialog --getexistingdirectory`);
        return stdout.trim();
      } catch (e) {
        console.error("Linux 目录选择出错 (未找到 zenity 或 kdialog):", err);
        return null;
      }
    }
  }
}

// Parse Command Line Arguments
function parseArgs() {
  const args = process.argv.slice(2);
  const options = {
    format: "webp" as "webp" | "jpeg" | "png" | "avif" | "heic",
    quality: 80,
    outDir: null as string | null,
    width: null as number | null,
    height: null as number | null,
    keepAspect: true,
    files: [] as string[],
    help: false,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg === "-f" || arg === "--format") {
      const val = args[++i];
      if (val === "webp" || val === "jpeg" || val === "jpg" || val === "png" || val === "avif" || val === "heic") {
        options.format = val === "jpg" ? "jpeg" : val;
      } else {
        console.error(`Error: Unsupported format "${val}". Supported formats: webp, jpeg, png, avif, heic`);
        process.exit(1);
      }
    } else if (arg === "-q" || arg === "--quality") {
      const val = parseInt(args[++i] || "");
      if (isNaN(val) || val < 1 || val > 100) {
        console.error(`Error: Quality must be a number between 1 and 100.`);
        process.exit(1);
      }
      options.quality = val;
    } else if (arg === "-o" || arg === "--out-dir") {
      options.outDir = args[++i] || "";
    } else if (arg === "-w" || arg === "--width") {
      const val = parseInt(args[++i] || "");
      if (isNaN(val) || val <= 0) {
        console.error(`Error: Width must be a positive integer.`);
        process.exit(1);
      }
      options.width = val;
    } else if (arg === "--height") {
      const val = parseInt(args[++i] || "");
      if (isNaN(val) || val <= 0) {
        console.error(`Error: Height must be a positive integer.`);
        process.exit(1);
      }
      options.height = val;
    } else if (arg === "--no-aspect") {
      options.keepAspect = false;
    } else {
      // Positional file or folder path
      options.files.push(arg);
    }
  }

  return options;
}

// Print Help Text
function printHelp() {
  console.log(`
Bun 图片转换与压缩工具 (Bun Image Processor)
===========================================
用法:
  bun-img [选项] <文件/目录...>

选项:
  -f, --format <format>    输出格式 (webp, jpeg, png, avif, heic)。默认: webp
  -q, --quality <quality>  压缩质量 (1-100)。默认: 80
  -o, --out-dir <dir>      输出目录。默认: 当前目录下创建 ./converted 文件夹
  -w, --width <pixels>     调整后的宽度 (仅当原图尺寸超出时生效)
  --height <pixels>        调整后的高度 (仅当原图尺寸超出时生效)
  --no-aspect              禁用保持宽高比 (默认启用)
  -h, --help               显示帮助信息

说明:
  如果不传递任何文件或目录参数，将自动启动 Web GUI 本地服务器并打开浏览器。
  支持传递单个或多个文件，以及文件夹目录 (将扫描目录下的所有图片进行批量转换)。
`);
}

// Recursively collect image files from arguments
function collectImageFiles(paths: string[]): string[] {
  const imageExts = new Set([".png", ".jpg", ".jpeg", ".webp", ".bmp", ".avif", ".heic", ".tiff"]);
  const files: string[] = [];

  function scan(p: string) {
    const resolvedPath = resolve(p);
    if (!existsSync(resolvedPath)) {
      console.error(`Warning: 路径不存在: ${p}`);
      return;
    }

    const stat = statSync(resolvedPath);
    if (stat.isDirectory()) {
      const entries = readdirSync(resolvedPath);
      for (const entry of entries) {
        scan(join(resolvedPath, entry));
      }
    } else if (stat.isFile()) {
      const ext = extname(resolvedPath).toLowerCase();
      if (imageExts.has(ext)) {
        files.push(resolvedPath);
      }
    }
  }

  for (const p of paths) {
    scan(p);
  }

  return files;
}

// Process a single image using Bun.Image
async function processImage(
  inputPath: string,
  outDir: string,
  options: {
    format: "webp" | "jpeg" | "png" | "avif" | "heic";
    quality: number;
    width: number | null;
    height: number | null;
    keepAspect: boolean;
  }
) {
  const filename = basename(inputPath);
  const ext = extname(filename);
  const nameWithoutExt = filename.substring(0, filename.length - ext.length);
  const outFilename = `${nameWithoutExt}.${options.format}`;
  const outputPath = join(outDir, outFilename);

  try {
    const originalSize = statSync(inputPath).size;
    let img = Bun.file(inputPath).image();

    // Resize if width/height specified and image size exceeds target
    if (options.width !== null || options.height !== null) {
      const meta = await img.metadata();
      const exceedsWidth = options.width !== null && meta.width > options.width;
      const exceedsHeight = options.height !== null && meta.height > options.height;

      if (exceedsWidth || exceedsHeight) {
        img = img.resize(options.width ?? undefined, options.height ?? undefined, {
          fit: options.keepAspect ? "inside" : "fill"
        });
      }
    }

    // Chain format output
    let formattedImg;
    const formatOpts = { quality: options.quality };
    if (options.format === "webp") {
      formattedImg = img.webp(formatOpts);
    } else if (options.format === "jpeg") {
      formattedImg = img.jpeg(formatOpts);
    } else if (options.format === "png") {
      formattedImg = img.png(formatOpts);
    } else if (options.format === "avif") {
      formattedImg = img.avif(formatOpts);
    } else if (options.format === "heic") {
      formattedImg = img.heic(formatOpts);
    } else {
      throw new Error(`不支持的格式: ${options.format}`);
    }

    // Write file natively
    await formattedImg.write(outputPath);

    const newSize = statSync(outputPath).size;
    const diff = originalSize - newSize;
    let savings = "";
    if (diff > 0) {
      savings = `-${Math.round((diff / originalSize) * 100)}%`;
    } else if (diff < 0) {
      savings = `+${Math.round((Math.abs(diff) / originalSize) * 100)}%`;
    } else {
      savings = "0%";
    }

    return {
      success: true,
      inputPath,
      outputPath,
      originalSize,
      newSize,
      savings,
    };
  } catch (err: any) {
    return {
      success: false,
      inputPath,
      error: err.message || err,
    };
  }
}

// CLI Execution Mode
async function runCLI(options: ReturnType<typeof parseArgs>) {
  if (options.help) {
    printHelp();
    process.exit(0);
  }

  if (options.files.length === 0) {
    console.error("Error: 未指定任何输入图片或目录。");
    printHelp();
    process.exit(1);
  }

  const imageFiles = collectImageFiles(options.files);
  if (imageFiles.length === 0) {
    console.error("Error: 在指定路径中未找到任何支持的图片格式 (PNG, JPG, JPEG, WebP, AVIF, HEIC, BMP, TIFF)。");
    process.exit(1);
  }

  // Set output folder
  const outDir = resolve(options.outDir || join(process.cwd(), "converted"));
  if (!existsSync(outDir)) {
    mkdirSync(outDir, { recursive: true });
  }

  console.log(`🚀 开始转换处理 ${imageFiles.length} 个图片...`);
  console.log(`📂 输出目录: ${outDir}`);
  console.log(`⚙️  设置: 格式=${options.format}, 质量=${options.quality}%, 尺寸=${options.width ?? '自动'}x${options.height ?? '自动'}\n`);

  let successCount = 0;
  let failCount = 0;
  let totalOrigSize = 0;
  let totalNewSize = 0;

  const startTime = Date.now();

  for (const file of imageFiles) {
    const relPath = basename(file);
    process.stdout.write(`⏳ 正在处理: ${relPath}... `);

    const result = await processImage(file, outDir, {
      format: options.format,
      quality: options.quality,
      width: options.width,
      height: options.height,
      keepAspect: options.keepAspect,
    });

    if (result.success && result.originalSize !== undefined && result.newSize !== undefined && result.savings !== undefined) {
      successCount++;
      totalOrigSize += result.originalSize;
      totalNewSize += result.newSize;

      const origSizeKb = (result.originalSize / 1024).toFixed(1);
      const newSizeKb = (result.newSize / 1024).toFixed(1);
      console.log(`✅ 成功 (${origSizeKb}KB -> ${newSizeKb}KB, ${result.savings})`);
    } else {
      failCount++;
      console.log(`❌ 失败 (${result.error})`);
    }
  }

  const duration = ((Date.now() - startTime) / 1000).toFixed(2);
  const totalSavedBytes = totalOrigSize - totalNewSize;
  const totalSavedKb = (totalSavedBytes / 1024).toFixed(1);
  let overallSavings = "0%";
  if (totalOrigSize > 0) {
    if (totalSavedBytes > 0) {
      overallSavings = `-${Math.round((totalSavedBytes / totalOrigSize) * 100)}%`;
    } else if (totalSavedBytes < 0) {
      overallSavings = `+${Math.round((Math.abs(totalSavedBytes) / totalOrigSize) * 100)}%`;
    }
  }

  console.log("\n===========================================");
  console.log(`🏁 转换任务完成! 用时: ${duration} 秒`);
  console.log(`📊 统计: 成功 ${successCount} 个, 失败 ${failCount} 个`);
  if (successCount > 0) {
    console.log(`📉 空间节省: ${totalSavedKb} KB (整体体积变化: ${overallSavings})`);
  }
  console.log("===========================================");
}

// Native command to open a browser window
function openBrowser(url: string) {
  let command = "";
  let args: string[] = [];

  if (process.platform === "darwin") {
    command = "open";
    args = [url];
  } else if (process.platform === "win32") {
    command = "cmd";
    args = ["/c", "start", url];
  } else {
    command = "xdg-open";
    args = [url];
  }

  try {
    spawn(command, args, { detached: true, stdio: "ignore" }).unref();
  } catch (err) {
    console.error("无法自动打开浏览器窗口，请手动访问:", url);
  }
}

// Web GUI Server Mode
function runWebGUI() {
  const preferredPort = process.env.PORT ? parseInt(process.env.PORT) : 3000;
  const html = htmlContent.replace("</head>", `<style>${cssContent}</style> <script>${jsContent}</script></head>`);

  let server: any;

  // Define HTTP handler
  const requestHandler = async (req: Request) => {
    const url = new URL(req.url);

    // Serve GUI HTML
    if (url.pathname === "/" || url.pathname === "/index.html") {
      return new Response(html, {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }


    // Serve initial config
    if (url.pathname === "/api/config") {
      const defaultOutDir = join(process.cwd(), "converted");
      return new Response(JSON.stringify({
        defaultOutDir
      }), {
        headers: { "Content-Type": "application/json" }
      });
    }

    // Select local directory API (triggers native OS folder selection)
    if (url.pathname === "/api/select-dir" && req.method === "POST") {
      try {
        const selectedDir = await selectDirectory();
        if (selectedDir) {
          return new Response(JSON.stringify({
            success: true,
            selectedDir
          }), {
            headers: { "Content-Type": "application/json" }
          });
        } else {
          return new Response(JSON.stringify({
            success: false,
            error: "User canceled or dialog failed"
          }), {
            headers: { "Content-Type": "application/json" }
          });
        }
      } catch (err: any) {
        console.error("API Select Dir Error:", err);
        return new Response(err.message || "选择目录出错", { status: 500 });
      }
    }

    // Convert file API
    if (url.pathname === "/api/convert" && req.method === "POST") {
      try {
        const format = (url.searchParams.get("format") || "webp") as "webp" | "jpeg" | "png" | "avif" | "heic";
        const quality = parseInt(url.searchParams.get("quality") || "80");
        const width = url.searchParams.get("width") ? parseInt(url.searchParams.get("width")!) : null;
        const height = url.searchParams.get("height") ? parseInt(url.searchParams.get("height")!) : null;
        const keepAspect = url.searchParams.get("keepAspect") !== "false";
        const saveDir = url.searchParams.get("saveDir");
        const fileName = url.searchParams.get("fileName");

        const arrayBuffer = await req.arrayBuffer();
        const buffer = new Uint8Array(arrayBuffer);

        let img = new Bun.Image(buffer);
        if (width !== null || height !== null) {
          const meta = await img.metadata();
          const exceedsWidth = width !== null && meta.width > width;
          const exceedsHeight = height !== null && meta.height > height;

          if (exceedsWidth || exceedsHeight) {
            img = img.resize(width ?? undefined, height ?? undefined, {
              fit: keepAspect ? "inside" : "fill"
            });
          }
        }

        let formattedImg;
        const formatOpts = { quality };
        if (format === "webp") {
          formattedImg = img.webp(formatOpts);
        } else if (format === "jpeg") {
          formattedImg = img.jpeg(formatOpts);
        } else if (format === "png") {
          formattedImg = img.png(formatOpts);
        } else if (format === "avif") {
          formattedImg = img.avif(formatOpts);
        } else if (format === "heic") {
          formattedImg = img.heic(formatOpts);
        } else {
          return new Response("不支持的格式", { status: 400 });
        }

        // Write directly to local disk if save directory is provided
        if (saveDir && fileName) {
          const resolvedSaveDir = resolve(saveDir);
          if (!existsSync(resolvedSaveDir)) {
            mkdirSync(resolvedSaveDir, { recursive: true });
          }
          const outputPath = join(resolvedSaveDir, fileName);
          await formattedImg.write(outputPath);
          const size = statSync(outputPath).size;

          return new Response(JSON.stringify({
            success: true,
            size,
            path: outputPath
          }), {
            headers: { "Content-Type": "application/json" }
          });
        }

        // Otherwise return file bytes back to browser
        const bytes = await formattedImg.bytes();
        let mime = "image/webp";
        if (format === "jpeg") mime = "image/jpeg";
        if (format === "png") mime = "image/png";
        if (format === "avif") mime = "image/avif";
        if (format === "heic") mime = "image/heic";

        return new Response(bytes, {
          headers: { "Content-Type": mime }
        });
      } catch (err: any) {
        console.error("API Convert Error:", err);
        return new Response(err.message || "处理图片出错", { status: 500 });
      }
    }

    // Save local files API (writes multiple browser blobs to folder)
    if (url.pathname === "/api/save-local" && req.method === "POST") {
      try {
        const formData = await req.formData();
        const saveDir = formData.get("saveDir") as string;
        const files = formData.getAll("files") as File[];

        if (!saveDir) {
          return new Response("缺少 saveDir 参数", { status: 400 });
        }

        const resolvedSaveDir = resolve(saveDir);
        if (!existsSync(resolvedSaveDir)) {
          mkdirSync(resolvedSaveDir, { recursive: true });
        }

        let savedCount = 0;
        for (const file of files) {
          const fileBuffer = await file.arrayBuffer();
          const outputPath = join(resolvedSaveDir, file.name);
          writeFileSync(outputPath, Buffer.from(fileBuffer));
          savedCount++;
        }

        return new Response(JSON.stringify({
          success: true,
          savedCount,
          saveDir: resolvedSaveDir
        }), {
          headers: { "Content-Type": "application/json" }
        });
      } catch (err: any) {
        console.error("API Save Local Error:", err);
        return new Response(err.message || "保存本地文件出错", { status: 500 });
      }
    }

    return new Response("Not Found", { status: 404 });
  };

  // Attempt to start server. Try preferredPort first, fallback to 0 (random open port) if EADDRINUSE
  try {
    server = Bun.serve({
      port: preferredPort,
      idleTimeout: 0, // Disable idle timeout so waiting for OS dialog popups doesn't close the connection
      fetch: requestHandler,
    });
  } catch (err) {
    console.warn(`⚠️  端口 ${preferredPort} 已被占用，正在自动切换至空闲端口...`);
    server = Bun.serve({
      port: 0,
      idleTimeout: 0, // Disable idle timeout so waiting for OS dialog popups doesn't close the connection
      fetch: requestHandler
    });
  }

  const url = `http://localhost:${server.port}`;
  console.log("\n===========================================");
  console.log(`🖥️  Bun Image Processor Web GUI 已启动!`);
  console.log(`🌐 正在运行在: ${url}`);
  console.log("===========================================");
  console.log("提示: 按 Ctrl+C 可以退出服务器...\n");

  // Launch native browser
  openBrowser(url);
}

// Main Entrance
async function main() {
  const options = parseArgs();

  // If user passes files or -h / --help, use CLI mode
  if (options.files.length > 0 || options.help) {
    await runCLI(options);
  } else {
    // Default mode: launch Web GUI
    runWebGUI();
  }
}

main().catch(err => {
  console.error("Unhandled exception:", err);
  process.exit(1);
});
