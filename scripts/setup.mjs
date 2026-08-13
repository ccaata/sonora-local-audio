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
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`${command} s-a oprit cu codul ${code}.`)));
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
      if (attempt < attempts) console.warn('\nInstalarea npm a eșuat temporar. Reîncerc o dată…\n');
    }
  }
  throw lastError;
}

if (!isVersionSupported(currentNode, minimumNode)) {
  console.error(`\nSonora necesită Node.js 22.12 sau mai nou. Ai versiunea ${process.versions.node}.`);
  console.error('Descarcă versiunea LTS de la https://nodejs.org/ și rulează din nou scriptul.\n');
  process.exit(1);
}

console.log(`\nSonora setup — ${process.platform}/${process.arch}, Node ${process.versions.node}\n`);

try {
  if (!skipInstall) {
    const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    console.log('1/3 Instalez dependențele npm din lockfile…');
    await runWithRetry(npmCommand, ['ci', '--no-audit', '--no-fund']);
  } else {
    console.log('1/3 Dependențele npm au fost păstrate (--skip-install).');
  }

  const { installYtDlp, resolveFfmpeg, toolVersion } = await import('./runtime-tools.mjs');
  console.log('2/3 Pregătesc yt-dlp…');
  const ytDlpPath = await installYtDlp({ force: forceTools });

  console.log('3/3 Verific executabilele…');
  const ffmpegPath = await resolveFfmpeg();
  if (!ffmpegPath) throw new Error('FFmpeg nu a fost instalat de npm pentru această platformă. Setează FFMPEG_PATH către un binar compatibil.');
  const [ytDlpVersion, ffmpegVersion] = await Promise.all([
    toolVersion(ytDlpPath),
    toolVersion(ffmpegPath, ['-version']),
  ]);

  console.log(`\n✓ ${ytDlpVersion}`);
  console.log(`✓ ${ffmpegVersion}`);
  console.log('\nSetup terminat. Pornește aplicația cu: npm run dev\n');
} catch (error) {
  console.error(`\nSetup eșuat: ${error.message}\n`);
  process.exit(1);
}
