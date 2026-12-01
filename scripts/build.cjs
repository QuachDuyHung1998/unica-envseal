'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const esbuild = require('esbuild');

if (!['darwin', 'linux'].includes(process.platform)) throw Error('Build trên macOS hoặc Linux.');
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || !['linux-x64', 'linux-arm64'].includes(args[0]))) {
  throw Error('Dùng npm run build hoặc npm run build -- linux-x64 /path/to/bin/node.');
}
const target = args[0] || process.platform + '-' + process.arch;
const executable = args[1] ? path.resolve(args[1]) : process.execPath;
const dist = path.join(root, 'dist');
const output = path.join(dist, target);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'envseal-build-'));
try {
  fs.mkdirSync(output, { recursive: true });
  const main = path.join(work, 'main.cjs');
  esbuild.buildSync({
    entryPoints: [path.join(root, 'bin/unica-envseal.cjs')], bundle: true,
    platform: 'node', format: 'cjs', outfile: main,
  });
  const config = path.join(work, 'sea.json');
  const binary = path.join(output, 'unica-envseal');
  fs.writeFileSync(config, JSON.stringify({
    main, executable, output: binary, useSnapshot: false, useCodeCache: false, disableExperimentalSEAWarning: true,
  }));
  execFileSync(process.execPath, ['--build-sea', config], { stdio: 'inherit' });
  if (target.startsWith('darwin-')) {
    execFileSync('codesign', ['--force', '--sign', '-', binary], { stdio: 'inherit' });
  }
  const pkg = path.resolve(path.dirname(require.resolve('@dotenvx/primitives')), '..');
  fs.copyFileSync(path.join(pkg, 'LICENSE'), path.join(output, 'LICENSE-dotenvx'));
  fs.copyFileSync(path.join(pkg, 'README.md'), path.join(output, 'NOTICE-dotenvx.md'));
  const nodeLicense = process.env.NODE_LICENSE_FILE || path.resolve(path.dirname(executable), '../LICENSE');
  fs.copyFileSync(nodeLicense, path.join(output, 'LICENSE-node'));
  const archive = 'unica-envseal-' + require('../package.json').version + '-' + target + '.tar.gz';
  // USTAR không lưu xattr; tắt AppleDouble để macOS không thêm các file ._ vào gói.
  execFileSync('tar', [
    '--format=ustar', '-czf', path.join(dist, archive), '-C', output,
    'unica-envseal', 'LICENSE-dotenvx', 'NOTICE-dotenvx.md', 'LICENSE-node',
  ], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
  const hash = require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(dist, archive))).digest('hex');
  fs.writeFileSync(path.join(dist, archive + '.sha256'), hash + '  ' + archive + '\n');
  console.log(archive);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
