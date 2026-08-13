import express from 'express';
import archiver from 'archiver';
import NodeID3 from 'node-id3';
import { spawn } from 'node:child_process';
import { mkdir, readdir, stat, rm } from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import process from 'node:process';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolveFfmpeg, resolveYtDlp } from '../scripts/runtime-tools.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const runtimeDir = path.join(rootDir, '.runtime');
const jobsDir = path.join(runtimeDir, 'jobs');
const app = express();
const jobs = new Map();
const PORT = Number(process.env.SONORA_PORT) || 8787;
const HOST = process.env.SONORA_HOST || '127.0.0.1';

app.disable('x-powered-by');
app.use(express.json({ limit: '24kb' }));

let toolsPromise;

function safeText(value, maxLength = 160) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLength);
}

function validateRequestUrl(rawUrl, mode) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Linkul nu este valid. Copiază URL-ul complet din YouTube.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const allowedHosts = new Set(['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);
  if (parsed.protocol !== 'https:' || !allowedHosts.has(hostname)) {
    throw new Error('Sunt acceptate doar linkuri HTTPS de pe YouTube sau YouTube Music.');
  }

  const isShort = hostname === 'youtu.be';
  const allowedVideoPath = isShort || parsed.pathname === '/watch' || parsed.pathname.startsWith('/shorts/') || parsed.pathname.startsWith('/live/');
  const isPlaylist = parsed.pathname === '/playlist' && parsed.searchParams.has('list');
  const watchPlaylist = (parsed.pathname === '/watch' || isShort) && parsed.searchParams.has('list');

  if (mode === 'single' && !allowedVideoPath) {
    throw new Error('Pentru o piesă folosește un link video, Shorts sau live, nu un canal.');
  }
  if (mode === 'playlist' && !isPlaylist && !watchPlaylist) {
    throw new Error('Pentru playlist/mix folosește un link care conține parametrul „list”.');
  }
  return parsed.toString();
}

async function ensureTools() {
  if (toolsPromise) return toolsPromise;
  toolsPromise = (async () => {
    await mkdir(runtimeDir, { recursive: true });
    await mkdir(jobsDir, { recursive: true });

    const [ytDlpPath, ffmpegPath] = await Promise.all([resolveYtDlp(), resolveFfmpeg()]);
    if (!ytDlpPath) throw new Error('yt-dlp nu este disponibil. Rulează „npm run setup”.');
    if (!ffmpegPath) throw new Error('FFmpeg nu este disponibil pentru această platformă. Rulează „npm run setup” sau setează FFMPEG_PATH.');
    return { ytDlpPath, ffmpegPath };
  })();
  return toolsPromise;
}

function runYtDlp(args, onLine) {
  return ensureTools().then(({ ytDlpPath }) => new Promise((resolve, reject) => {
    const child = spawn(ytDlpPath, args, { cwd: rootDir, env: { ...process.env, PYTHONUNBUFFERED: '1' } });
    let stdout = '';
    let stderr = '';
    const consume = (chunk, stream) => {
      const text = chunk.toString();
      if (stream === 'stdout') stdout += text;
      else stderr += text;
      text.split(/\r?\n/).filter(Boolean).forEach((line) => onLine?.(line, stream));
    };
    child.stdout.on('data', (chunk) => consume(chunk, 'stdout'));
    child.stderr.on('data', (chunk) => consume(chunk, 'stderr'));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) return resolve({ stdout, stderr });
      const usefulError = stderr.split(/\r?\n/).filter((line) => /ERROR:|Sign in|unavailable|Unsupported URL/i.test(line)).pop();
      reject(new Error(usefulError?.replace(/^.*ERROR:\s*/i, '') || 'yt-dlp nu a putut procesa acest link.')); 
    });
  }));
}

function normalizeEntry(entry) {
  return {
    id: entry.id || '',
    title: entry.track || entry.title || 'Fără titlu',
    artist: entry.artist || entry.creator || entry.uploader || entry.channel || '',
    channel: entry.channel || entry.uploader || '',
    thumbnail: entry.thumbnail || entry.thumbnails?.at(-1)?.url || '',
    duration: entry.duration || null,
  };
}

app.get('/api/health', async (_req, res) => {
  try {
    const tools = await ensureTools();
    res.json({ ok: true, ytDlp: Boolean(tools.ytDlpPath), ffmpeg: Boolean(tools.ffmpegPath) });
  } catch (error) {
    res.status(503).json({ ok: false, error: error.message });
  }
});

app.post('/api/inspect', async (req, res) => {
  try {
    const mode = req.body.mode === 'playlist' ? 'playlist' : 'single';
    const limit = Math.min(100, Math.max(1, Number(req.body.limit) || 25));
    const url = validateRequestUrl(req.body.url, mode);
    const { ffmpegPath } = await ensureTools();
    const args = [
      '--no-config', '--no-warnings', '--dump-single-json', '--ffmpeg-location', ffmpegPath,
      '--js-runtimes', 'node',
      ...(mode === 'single' ? ['--no-playlist'] : ['--yes-playlist', '--flat-playlist', '--playlist-end', String(limit)]),
      url,
    ];
    const { stdout } = await runYtDlp(args);
    const info = JSON.parse(stdout);
    const entries = Array.isArray(info.entries) ? info.entries.filter(Boolean).slice(0, limit).map(normalizeEntry) : [];
    if (mode === 'playlist' && entries.length === 0) {
      throw new Error('YouTube nu expune public acest mix. Încearcă un playlist public; mixurile personalizate care cer contul nu sunt accesate prin cookie-uri Safari.');
    }
    const normalized = normalizeEntry(info);
    res.json({
      type: mode,
      title: mode === 'playlist' ? (info.title || 'Playlist YouTube') : normalized.title,
      artist: mode === 'playlist' ? (info.uploader || info.channel || '') : normalized.artist,
      album: info.album || '',
      channel: normalized.channel,
      thumbnail: normalized.thumbnail || entries[0]?.thumbnail || '',
      count: mode === 'playlist' ? entries.length : 1,
      entries,
    });
  } catch (error) {
    console.error('[inspect]', error.message);
    res.status(400).json({ error: error.message });
  }
});

async function findFiles(dir, extension = '.mp3') {
  const results = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, item.name);
    if (item.isDirectory()) results.push(...await findFiles(fullPath, extension));
    else if (item.isFile() && item.name.toLowerCase().endsWith(extension)) results.push(fullPath);
  }
  return results;
}

async function restoreCompletedJobs() {
  let entries = [];
  try {
    entries = await readdir(jobsDir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || !/^[0-9a-f-]{36}$/i.test(entry.name)) continue;
    const id = entry.name;
    const jobDir = path.join(jobsDir, id);
    const zipPath = path.join(jobDir, 'Sonora-playlist.zip');
    try {
      const zipInfo = await stat(zipPath);
      if (zipInfo.isFile()) {
        jobs.set(id, {
          id,
          status: 'complete',
          progress: 100,
          message: 'Playlist pregătit',
          createdAt: zipInfo.mtimeMs,
          completedAt: zipInfo.mtimeMs,
          filePath: zipPath,
          fileName: 'Sonora-playlist.zip',
          kind: 'zip',
        });
        continue;
      }
    } catch {}

    const mp3Files = await findFiles(path.join(jobDir, 'media')).catch(() => []);
    if (mp3Files.length === 1) {
      const fileInfo = await stat(mp3Files[0]);
      jobs.set(id, {
        id,
        status: 'complete',
        progress: 100,
        message: 'Piesă pregătită',
        createdAt: fileInfo.mtimeMs,
        completedAt: fileInfo.mtimeMs,
        filePath: mp3Files[0],
        fileName: path.basename(mp3Files[0]),
        kind: 'mp3',
      });
    }
  }
}

function createZip(sourceFiles, outputPath, baseDir) {
  return new Promise((resolve, reject) => {
    const output = createWriteStream(outputPath);
    const archive = archiver('zip', { zlib: { level: 6 } });
    output.on('close', resolve);
    output.on('error', reject);
    archive.on('error', reject);
    archive.pipe(output);
    for (const file of sourceFiles) archive.file(file, { name: path.relative(baseDir, file) });
    archive.finalize();
  });
}

async function processJob(job, request) {
  const { ffmpegPath } = await ensureTools();
  const jobDir = path.join(jobsDir, job.id);
  const mediaDir = path.join(jobDir, 'media');
  await mkdir(mediaDir, { recursive: true });
  const isPlaylist = request.mode === 'playlist';
  const outputTemplate = isPlaylist
    ? path.join(mediaDir, '%(playlist_title|Playlist)s', '%(playlist_index)02d - %(artist,creator,uploader|Unknown artist)s - %(track,title)s.%(ext)s')
    : path.join(mediaDir, '%(artist,creator,uploader|Unknown artist)s - %(track,title)s.%(ext)s');

  const args = [
    '--no-config', '--newline', '--no-overwrites', '--ffmpeg-location', ffmpegPath,
    '--js-runtimes', 'node',
    '--extract-audio', '--audio-format', 'mp3', '--audio-quality', `${request.quality}K`,
    '--format', 'bestaudio/best', '--embed-thumbnail', '--convert-thumbnails', 'jpg', '--embed-metadata',
    '--no-write-playlist-metafiles', '--output', outputTemplate,
    ...(isPlaylist ? ['--yes-playlist', '--playlist-end', String(request.limit)] : ['--no-playlist']),
    request.url,
  ];

  job.status = 'downloading';
  job.message = 'Conectez sursa…';
  let currentItem = 1;
  let totalItems = isPlaylist ? request.limit : 1;

  await runYtDlp(args, (line) => {
    const itemMatch = line.match(/Downloading item (\d+) of (\d+)/i);
    if (itemMatch) {
      currentItem = Number(itemMatch[1]);
      totalItems = Number(itemMatch[2]);
      job.message = `Piesa ${currentItem} din ${totalItems}`;
    }
    const progressMatch = line.match(/\[download\]\s+([\d.]+)%/);
    if (progressMatch) {
      const itemProgress = Number(progressMatch[1]);
      job.progress = isPlaylist
        ? Math.min(90, ((currentItem - 1 + itemProgress / 100) / totalItems) * 90)
        : Math.min(90, itemProgress * .9);
      job.message = isPlaylist ? `Piesa ${currentItem} din ${totalItems}` : 'Descarc audio…';
    }
    if (/Embedding metadata|Embedding thumbnail|Post-process/i.test(line)) job.message = 'Scriu artwork-ul și tagurile…';
  });

  const mp3Files = await findFiles(mediaDir);
  if (!mp3Files.length) throw new Error('Nu a rezultat niciun fișier MP3. Este posibil ca materialul să fie indisponibil.');

  if (!isPlaylist && request.metadata) {
    const tags = {
      title: request.metadata.title,
      artist: request.metadata.artist,
      ...(request.metadata.album ? { album: request.metadata.album } : {}),
    };
    const updated = NodeID3.update(tags, mp3Files[0]);
    if (!updated) throw new Error('Fișierul a fost creat, dar tagurile personalizate nu au putut fi scrise.');
  }

  job.progress = 94;
  job.message = isPlaylist ? 'Împachetez playlistul…' : 'Finalizez fișierul…';
  if (mp3Files.length === 1 && !isPlaylist) {
    job.filePath = mp3Files[0];
    job.fileName = path.basename(mp3Files[0]);
    job.kind = 'mp3';
  } else {
    const zipPath = path.join(jobDir, 'Sonora-playlist.zip');
    await createZip(mp3Files, zipPath, mediaDir);
    job.filePath = zipPath;
    job.fileName = 'Sonora-playlist.zip';
    job.kind = 'zip';
  }
  job.progress = 100;
  job.message = `${mp3Files.length} ${mp3Files.length === 1 ? 'piesă pregătită' : 'piese pregătite'}`;
  job.status = 'complete';
  job.completedAt = Date.now();
}

app.post('/api/downloads', async (req, res) => {
  try {
    const mode = req.body.mode === 'playlist' ? 'playlist' : 'single';
    const request = {
      mode,
      url: validateRequestUrl(req.body.url, mode),
      limit: Math.min(100, Math.max(1, Number(req.body.limit) || 25)),
      quality: ['192', '256', '320'].includes(String(req.body.quality)) ? String(req.body.quality) : '320',
      metadata: mode === 'single' ? {
        title: safeText(req.body.metadata?.title),
        artist: safeText(req.body.metadata?.artist, 120),
        album: safeText(req.body.metadata?.album, 120),
      } : null,
    };
    if (mode === 'single' && (!request.metadata.title || !request.metadata.artist)) {
      return res.status(400).json({ error: 'Titlul și artistul sunt obligatorii.' });
    }
    const id = crypto.randomUUID();
    const job = { id, status: 'queued', progress: 0, message: 'Pornesc…', createdAt: Date.now(), kind: null };
    jobs.set(id, job);
    processJob(job, request).catch((error) => {
      console.error('[download]', error.message);
      job.status = 'error';
      job.error = error.message;
      job.message = 'Export oprit';
    });
    res.status(202).json({ id, status: job.status, progress: job.progress, message: job.message });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get('/api/downloads/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Descărcarea nu mai este disponibilă.' });
  res.json({ id: job.id, status: job.status, progress: job.progress, message: job.message, error: job.error, kind: job.kind });
});

app.get('/api/downloads/:id/file', async (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || job.status !== 'complete' || !job.filePath) return res.status(404).json({ error: 'Fișierul nu este gata.' });
  try {
    const resolvedFilePath = path.resolve(job.filePath);
    const resolvedJobDir = path.resolve(jobsDir, job.id);
    if (!resolvedFilePath.startsWith(`${resolvedJobDir}${path.sep}`)) {
      return res.status(400).json({ error: 'Calea fișierului nu este validă.' });
    }
    const fileInfo = await stat(resolvedFilePath);
    if (!fileInfo.isFile()) throw Object.assign(new Error('Nu este fișier.'), { code: 'ENOENT' });

    const fallbackName = job.kind === 'zip' ? 'Sonora-playlist.zip' : 'Sonora-audio.mp3';
    const encodedName = encodeURIComponent(job.fileName || fallbackName).replace(/['()]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
    res.set({
      'Content-Type': job.kind === 'zip' ? 'application/zip' : 'audio/mpeg',
      'Content-Length': String(fileInfo.size),
      'Content-Disposition': `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
      'Cache-Control': 'private, no-store',
    });
    await pipeline(createReadStream(resolvedFilePath), res);
  } catch (error) {
    if (error?.code === 'ECONNRESET' || res.destroyed) return;
    if (res.headersSent) return res.destroy(error);
    const statusCode = error?.code === 'ENOENT' ? 410 : 500;
    res.status(statusCode).json({ error: statusCode === 410 ? 'Fișierul a expirat. Pornește din nou exportul.' : 'Fișierul nu a putut fi trimis.' });
  }
});

setInterval(async () => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, job] of jobs) {
    if (job.createdAt < cutoff) {
      jobs.delete(id);
      try {
        const jobPath = path.join(jobsDir, id);
        await rm(jobPath, { recursive: true, force: true });
      } catch {}
    }
  }
}, 30 * 60 * 1000).unref();

app.listen(PORT, HOST, async () => {
  console.log(`[api] Sonora rulează pe http://${HOST}:${PORT}`);
  try {
    await ensureTools();
    await restoreCompletedJobs();
    console.log('[api] yt-dlp și ffmpeg sunt gata');
  } catch (error) {
    console.error('[api] Setup incomplet:', error.message);
  }
});
