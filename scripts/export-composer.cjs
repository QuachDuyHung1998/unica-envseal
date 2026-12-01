'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { version } = require('../package.json');

const root = path.resolve(__dirname, '..');
const destination = process.argv[2];
if (process.argv.length !== 3 || !destination) throw Error('Dùng: node scripts/export-composer.cjs <thư-mục-mới>');
const release = path.resolve(destination);
const files = [
  'composer.json', 'laravel/bin/unica-envseal', 'laravel/src/EnvSeal.php',
  'laravel/src/ProtectedConfigCacheCommand.php', 'examples/envseal.laravel.json',
];
const launcher = fs.readFileSync(path.join(root, 'laravel/bin/unica-envseal'), 'utf8');
if (!launcher.split('\n').includes('version=' + version)) throw Error('Cần cập nhật phiên bản trong launcher Composer.');
for (const platform of ['linux-x64', 'linux-arm64', 'darwin-arm64']) {
  const name = 'dist/unica-envseal-' + version + '-' + platform + '.tar.gz';
  const archive = path.join(root, name);
  const checksum = createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
  const expected = fs.readFileSync(archive + '.sha256', 'utf8').trim();
  if (expected !== checksum + '  ' + path.basename(name)) throw Error('Checksum sai: ' + name);
  files.push(name, name + '.sha256');
}

fs.mkdirSync(release);
for (const name of files) {
  const out = path.join(release, name);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(path.join(root, name), out);
}
fs.copyFileSync(path.join(root, 'docs/laravel.md'), path.join(release, 'README.md'));
