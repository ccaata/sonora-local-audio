import ffmpegStatic from 'ffmpeg-static';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const scriptsDir = path.dirname(fileURLToPath(import.meta.url));

export const rootDir = path.resolve(scriptsDir, '..');
export const runtimeDir = path.join(rootDir, '.runtime');
export const toolsDir = path.join(runtimeDir, 'tools');

function isMuslLinux() {
  if (process.platform !== 'linux') return false;
  try {
    return !process.report?.getReport?.().header?.glibcVersionRuntime;
  } catch {
    return false;
  }
}

export function ytDlpAsset() {
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  if (process.platform === 'win32') {
    if (process.arch === 'arm64') return 'yt-dlp_arm64.exe';
    if (process.arch === 'x64') return 'yt-dlp.exe';
    if (process.arch === 'ia32') return 'yt-dlp_x86.exe';
  }
  if (process.platform === 'linux') {
    const musl = isMuslLinux();
    if (process.arch === 'arm64') return musl ? 'yt-dlp_musllinux_aarch64' : 'yt-dlp_linux_aarch64';
    if (process.arch === 'x64') return musl ? 'yt-dlp_musllinux' : 'yt-dlp_linux';
  }
  throw new Error(`Unsupported automatic yt-dlp platform: ${process.platform}/${process.arch}. Set YT_DLP_PATH manually.`);
}

export function bundledYtDlpPath() {
  return path.join(toolsDir, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
}

export async function commandExists(command) {
  try {
    const lookupCommand = process.platform === 'win32' ? 'where.exe' : 'which';
    const { stdout } = await execFileAsync(lookupCommand, [command], { windowsHide: true });
    return stdout.split(/\r?\n/).find(Boolean)?.trim() || '';
  } catch {
    return '';
  }
}

async function sha256(filePath) {
  const buffer = await readFile(filePath);
  return createHash('sha256').update(buffer).digest('hex');
}

async function fetchBuffer(url) {
  const response = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Sonora-Local-Audio-Setup/1.0' },
  });
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status} (${url})`);
  return Buffer.from(await response.arrayBuffer());
}

export async function installYtDlp({ force = false, log = console.log } = {}) {
  await mkdir(toolsDir, { recursive: true });
  const destination = bundledYtDlpPath();
  if (!force) {
    try {
      const info = await stat(destination);
      if (info.isFile() && info.size > 0) return destination;
    } catch {}
  }

  const asset = ytDlpAsset();
  const releaseBase = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
  const temporaryPath = `${destination}.download`;
  log(`Downloading ${asset} from the official yt-dlp release…`);

  try {
    const [binary, checksums] = await Promise.all([
      fetchBuffer(`${releaseBase}/${asset}`),
      fetchBuffer(`${releaseBase}/SHA2-256SUMS`),
    ]);
    await writeFile(temporaryPath, binary, { mode: 0o755 });
    const checksumLine = checksums.toString('utf8').split(/\r?\n/).find((line) => line.trim().endsWith(asset));
    const expectedChecksum = checksumLine?.trim().split(/\s+/)[0]?.toLowerCase();
    const actualChecksum = await sha256(temporaryPath);
    if (!expectedChecksum || !/^[a-f0-9]{64}$/.test(expectedChecksum) || actualChecksum !== expectedChecksum) {
      throw new Error(`Invalid SHA-256 checksum for ${asset}. The file will not be used.`);
    }
    await rename(temporaryPath, destination);
    if (process.platform !== 'win32') await chmod(destination, 0o755);
    log('yt-dlp installed and SHA-256 verified.');
    return destination;
  } catch (error) {
    await unlink(temporaryPath).catch(() => {});
    throw error;
  }
}

export async function resolveYtDlp({ allowDownload = true } = {}) {
  if (process.env.YT_DLP_PATH) return path.resolve(process.env.YT_DLP_PATH);
  const bundled = bundledYtDlpPath();
  try {
    const info = await stat(bundled);
    if (info.isFile()) return bundled;
  } catch {}
  const systemBinary = await commandExists('yt-dlp');
  if (systemBinary) return systemBinary;
  if (!allowDownload) return '';
  return installYtDlp();
}

export async function resolveFfmpeg() {
  if (process.env.FFMPEG_PATH) return path.resolve(process.env.FFMPEG_PATH);
  if (ffmpegStatic) {
    try {
      const info = await stat(ffmpegStatic);
      if (info.isFile()) return ffmpegStatic;
    } catch {}
  }
  return commandExists('ffmpeg');
}

export async function toolVersion(binaryPath, args = ['--version']) {
  if (!binaryPath) return '';
  const { stdout, stderr } = await execFileAsync(binaryPath, args, {
    timeout: 20_000,
    windowsHide: true,
    maxBuffer: 2 * 1024 * 1024,
  });
  return `${stdout}\n${stderr}`.split(/\r?\n/).find(Boolean)?.trim() || '';
}
