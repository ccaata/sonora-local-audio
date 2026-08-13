import process from 'node:process';
import { resolveFfmpeg, resolveYtDlp, toolVersion } from './runtime-tools.mjs';

let failed = false;

async function check(label, resolvePath, versionArgs) {
  try {
    const binaryPath = await resolvePath();
    if (!binaryPath) throw new Error('not found');
    const version = await toolVersion(binaryPath, versionArgs);
    console.log(`✓ ${label}: ${version}`);
    console.log(`  ${binaryPath}`);
  } catch (error) {
    failed = true;
    console.error(`✗ ${label}: ${error.message}`);
  }
}

console.log(`Node.js: ${process.versions.node} (${process.platform}/${process.arch})`);
await check('yt-dlp', () => resolveYtDlp({ allowDownload: false }), ['--version']);
await check('FFmpeg', resolveFfmpeg, ['-version']);

if (failed) {
  console.error('\nRun npm run setup to repair the installation.');
  process.exit(1);
}

console.log('\nEverything is ready.');
