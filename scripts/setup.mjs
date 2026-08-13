import { spawn } from 'node:child_process';
import process from 'node:process';

const minimumNode = [22, 12, 0];
const currentNode = process.versions.node.split('.').map(Number);
const skipInstall = process.argv.includes('--skip-install');
const forceTools = process.argv.includes('--force-tools');

function isVersionSupported(current, minimum) {
  for (let index = 0; index < minimum.length; index += 1) {
    if ((current[index] || 0) > minimum[index]) return true;
    if ((current[index] || 0) < minimum[index]) return false;
  }
  return true;
}

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: new URL('..', import.meta.url),
      env: process.env,
      stdio: 'inherit',
      shell: false,
      windowsHide: true,
    });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}.`)));
  });
}

async function runWithRetry(command, args, attempts = 2) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await run(command, args);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) console.warn('\nnpm installation failed temporarily. Retrying once…\n');
    }
  }
  throw lastError;
}

if (!isVersionSupported(currentNode, minimumNode)) {
  console.error(`\nSonora requires Node.js 22.12 or newer. Detected ${process.versions.node}.`);
  console.error('Download the current LTS release from https://nodejs.org/ and run this script again.\n');
  process.exit(1);
}

console.log(`\nSonora setup — ${process.platform}/${process.arch}, Node ${process.versions.node}\n`);

try {
  if (!skipInstall) {
    const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    console.log('1/3 Installing npm dependencies from the lockfile…');
    await runWithRetry(npmCommand, ['ci', '--no-audit', '--no-fund']);
  } else {
    console.log('1/3 Keeping existing npm dependencies (--skip-install).');
  }

  const { installYtDlp, resolveFfmpeg, toolVersion } = await import('./runtime-tools.mjs');
  console.log('2/3 Preparing yt-dlp…');
  const ytDlpPath = await installYtDlp({ force: forceTools });

  console.log('3/3 Verifying runtime tools…');
  const ffmpegPath = await resolveFfmpeg();
  if (!ffmpegPath) throw new Error('npm did not provide FFmpeg for this platform. Set FFMPEG_PATH to a compatible binary.');
  const [ytDlpVersion, ffmpegVersion] = await Promise.all([
    toolVersion(ytDlpPath),
    toolVersion(ffmpegPath, ['-version']),
  ]);

  console.log(`\n✓ ${ytDlpVersion}`);
  console.log(`✓ ${ffmpegVersion}`);
  console.log('\nSetup complete. Start the app with: npm run dev\n');
} catch (error) {
  console.error(`\nSetup failed: ${error.message}\n`);
  process.exit(1);
}
