'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { generateKeyPairSync } = require('node:crypto');
const { scan, upsert, encrypt, derive } = require('@dotenvx/primitives');

const cli = process.env.ENVSEAL_TEST_CLI || path.resolve(__dirname, '../bin/unica-envseal.cjs');
const password = 'demo # $USER $(echo unwanted) = * " fin';
const pem = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' });

function fixture(t, envName = '.env') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unica-envseal-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, envName);
  const keys = file + '.keys';
  const manifest = path.join(dir, 'envseal.json');
  fs.writeFileSync(manifest, JSON.stringify({ secrets: ['DB_PASSWORD', 'JWT_PRIVATE_KEY'] }));
  fs.writeFileSync(file, "DB_PASSWORD='" + password + "'\nJWT_PRIVATE_KEY='" + pem + "'\nAPP_NAME=demo\n");
  function run(args, env = {}) {
    const result = spawnSync(cli, args, { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, ...env } });
    assert.ifError(result.error);
    return result;
  }
  return { dir, file, keys, manifest, run };
}

function success(result) {
  assert.equal(result.status, 0, result.stderr);
}
function failure(result, pattern) {
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, pattern);
  for (const value of [password, pem]) assert.ok(!(result.stdout + result.stderr).includes(value));
}

test('Mã hóa chọn lọc, thử lại, PHP và Node nhận nguyên văn PEM và mật khẩu', t => {
  const f = fixture(t, '.env.staging');
  const opts = ['-f', '.env.staging'];
  success(f.run(['encrypt', ...opts]));
  const sealed = fs.readFileSync(f.file, 'utf8');
  assert.match(sealed, /APP_NAME=demo/);
  for (const value of [password, pem]) assert.ok(!sealed.includes(value));
  assert.equal(fs.statSync(f.keys).mode & 0o777, 0o600);
  success(f.run(['encrypt', ...opts]));
  assert.equal(fs.readFileSync(f.file, 'utf8'), sealed);
  success(f.run(['check', ...opts]));
  const key = scan(fs.readFileSync(f.keys, 'utf8')).parsed.DOTENV_PRIVATE_KEY_STAGING[0];
  fs.renameSync(f.keys, f.keys + '.moved');
  const env = { DOTENV_PRIVATE_KEY_STAGING: key, DB_PASSWORD: 'old', EXPECTED_PEM: pem, EXPECTED_PASSWORD: password };
  const php = 'exit(getenv("DB_PASSWORD") === getenv("EXPECTED_PASSWORD") && getenv("JWT_PRIVATE_KEY") === getenv("EXPECTED_PEM") && openssl_pkey_get_private(getenv("JWT_PRIVATE_KEY")) && getenv("DOTENV_PRIVATE_KEY_STAGING") === false ? 0 : 1);';
  success(f.run(['run', ...opts, '--', 'php', '-r', php], env));
  const js = 'require("node:crypto").createPrivateKey(process.env.JWT_PRIVATE_KEY); process.exit(process.env.DB_PASSWORD === process.env.EXPECTED_PASSWORD && process.env.JWT_PRIVATE_KEY === process.env.EXPECTED_PEM && process.argv[1] === "with spaces" ? 0 : 1)';
  success(f.run(['run', ...opts, '--', 'node', '-e', js, 'with spaces'], env));
  assert.equal(f.run(['run', ...opts, '--', 'sh', '-c', 'exit 37'], env).status, 37);
});

test('Bản rõ, thiếu biến, trùng tên và private key nằm trong env đều bị từ chối', t => {
  const f = fixture(t);
  failure(f.run(['check']), /DB_PASSWORD/);
  failure(f.run(['run', '--', 'touch', 'started']), /DB_PASSWORD/);
  assert.ok(!fs.existsSync(path.join(f.dir, 'started')));
  const original = fs.readFileSync(f.file, 'utf8');
  for (const change of ['DB_PASSWORD=extra', 'DOTENV_PRIVATE_KEY=dummy']) {
    fs.writeFileSync(f.file, original + change + '\n');
    failure(f.run(['encrypt']), /DB_PASSWORD|khóa giải mã/);
    assert.equal(fs.readFileSync(f.file, 'utf8'), original + change + '\n');
    assert.ok(!fs.existsSync(f.keys));
  }
  fs.writeFileSync(f.file, 'OTHER=value\n');
  failure(f.run(['encrypt']), /DB_PASSWORD/);
});

test('Sai khóa, mất khóa, bản mã bị sửa và dự án độc lập', t => {
  const a = fixture(t);
  const b = fixture(t);
  success(a.run(['encrypt']));
  success(b.run(['encrypt']));
  failure(a.run(['check', '--keys-file', b.keys]), /không khớp/);
  failure(a.run(['check', '--keys-file', path.join(a.dir, 'missing')]), /Thiếu khóa/);
  const src = fs.readFileSync(a.file, 'utf8');
  fs.writeFileSync(a.file, upsert(src, 'DB_PASSWORD', 'encrypted:broken'));
  failure(a.run(['run', '--', 'touch', 'started']), /DB_PASSWORD/);
  assert.ok(!fs.existsSync(path.join(a.dir, 'started')));
});

test('Đọc ciphertext dotenvx và phục hồi từ bản sao mã hóa', t => {
  const f = fixture(t);
  success(f.run(['encrypt']));
  const priv = scan(fs.readFileSync(f.keys, 'utf8')).parsed.DOTENV_PRIVATE_KEY[0];
  const backup = path.join(f.dir, 'backup.env');
  const restoredKey = path.join(f.dir, 'restored.keys');
  fs.writeFileSync(backup, upsert(fs.readFileSync(f.file, 'utf8'), 'DB_PASSWORD', encrypt(derive(priv), 'new')));
  fs.copyFileSync(f.keys, restoredKey);
  fs.unlinkSync(f.file);
  fs.unlinkSync(f.keys);
  success(f.run(['run', '-f', backup, '--keys-file', restoredKey, '--', 'php', '-r', 'exit(getenv("DB_PASSWORD") === "new" ? 0 : 1);']));
});

test('Bảo toàn symlink deploy và từ chối hai thao tác mã hóa cùng ghi', t => {
  const f = fixture(t);
  fs.renameSync(f.file, f.file + '.shared');
  fs.symlinkSync(f.file + '.shared', f.file);
  fs.writeFileSync(f.file + '.shared.envseal.lock', '');
  failure(f.run(['encrypt']), /khóa ghi/);
  fs.unlinkSync(f.file + '.shared.envseal.lock');
  success(f.run(['encrypt']));
  assert.ok(fs.lstatSync(f.file).isSymbolicLink());
  success(f.run(['check']));
});

test('Từ chối tiền tố biến public của Next.js và Nuxt', t => {
  const f = fixture(t);
  for (const name of ['NEXT_PUBLIC_TOKEN', 'NUXT_PUBLIC_TOKEN']) {
    fs.writeFileSync(f.manifest, JSON.stringify({ secrets: [name] }));
    failure(f.run(['encrypt']), /public/);
  }
});

test('PEM thiếu dòng bị chặn trước khi tạo khóa; giữ nguyên CRLF bên trong PEM', t => {
  const f = fixture(t);
  fs.writeFileSync(f.file, 'DB_PASSWORD=demo\nJWT_PRIVATE_KEY=' + pem);
  failure(f.run(['encrypt']), /PEM/);
  assert.ok(!fs.existsSync(f.keys));
  const crlf = pem.replaceAll('\n', '\r\n');
  fs.writeFileSync(f.file, 'DB_PASSWORD=demo\r\nJWT_PRIVATE_KEY="' + crlf + '"\r\n');
  success(f.run(['encrypt']));
  success(f.run(['run', '--', 'node', '-e',
    'process.exit(process.env.JWT_PRIVATE_KEY === process.env.EXPECTED_PEM ? 0 : 1)'], { EXPECTED_PEM: crlf }));
});

test('Hai chiều với CLI dotenvx chính thức', { skip: !process.env.ENVSEAL_DOTENVX && 'Đặt ENVSEAL_DOTENVX để chạy.' }, t => {
  const f = fixture(t);
  const env = { PATH: process.env.PATH, HOME: f.dir, CI: '1' };
  const flags = ['--no-native', '--no-armor', '--no-1password', '--no-bitwarden', '-f', '.env', '-fk', '.env.keys'];
  const upstream = args => spawnSync(process.env.ENVSEAL_DOTENVX, args, { cwd: f.dir, encoding: 'utf8', env });
  success(f.run(['encrypt']));
  success(upstream(['run', ...flags, '--strict', '--', 'php', '-r', 'exit(openssl_pkey_get_private(getenv("JWT_PRIVATE_KEY")) ? 0 : 1);']));
  fs.writeFileSync(f.file, upsert(fs.readFileSync(f.file, 'utf8'), 'DB_PASSWORD', 'official-demo-value'));
  success(upstream(['encrypt', ...flags, '-k', 'DB_PASSWORD']));
  success(f.run(['run', '--', 'php', '-r', 'exit(getenv("DB_PASSWORD") === "official-demo-value" ? 0 : 1);']));
});

test('Laravel 13: config:cache thật, xoay secret và chặn đường dẫn bị bỏ sót',
  { skip: !process.env.ENVSEAL_LARAVEL_AUTOLOAD && 'Đặt ENVSEAL_LARAVEL_AUTOLOAD trỏ tới vendor/autoload.php của Laravel 13.' }, t => {
    const f = fixture(t);
    for (const sub of ['bootstrap/cache', 'config', 'storage/framework', 'vendor/composer']) {
      fs.mkdirSync(path.join(f.dir, sub), { recursive: true });
    }
    fs.writeFileSync(path.join(f.dir, 'composer.json'), '{"name":"unica/test-app"}');
    fs.writeFileSync(path.join(f.dir, 'bootstrap/providers.php'), '<?php return [];');
    fs.writeFileSync(path.join(f.dir, 'config/demo.php'),
      '<?php return ["password" => env("DB_PASSWORD"), "pem" => env("JWT_PRIVATE_KEY")];');
    fs.writeFileSync(f.manifest, JSON.stringify({ secrets: ['DB_PASSWORD', 'JWT_PRIVATE_KEY'],
      laravel: { DB_PASSWORD: ['demo.password', 'database.connections.mysql.password', 'database.connections.mariadb.password',
        'database.connections.pgsql.password', 'database.connections.sqlsrv.password'], JWT_PRIVATE_KEY: ['demo.pem'] } }));
    fs.writeFileSync(path.join(f.dir, 'bootstrap/app.php'), [
      '<?php', '$app = Illuminate\\Foundation\\Application::configure(basePath: dirname(__DIR__))->create();',
      'Unica\\EnvSeal\\Laravel\\EnvSeal::register($app);', 'return $app;',
    ].join('\n'));
    const entry = [
      '<?php', 'require getenv("TEST_AUTOLOAD");',
      'require getenv("TEST_ADAPTER")."/EnvSeal.php";', 'require getenv("TEST_ADAPTER")."/ProtectedConfigCacheCommand.php";',
      '$app = require __DIR__."/bootstrap/app.php";',
      '$kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);',
      'if ($argv[1] === "read") { $kernel->bootstrap(); exit(config("demo.password") === getenv("DB_PASSWORD") && config("demo.pem") === getenv("JWT_PRIVATE_KEY") ? 0 : 1); }',
      'exit($kernel->handle(new Symfony\\Component\\Console\\Input\\ArgvInput(), new Symfony\\Component\\Console\\Output\\ConsoleOutput()));',
    ].join('\n');
    fs.writeFileSync(path.join(f.dir, 'artisan'), entry);
    const env = { TEST_AUTOLOAD: process.env.ENVSEAL_LARAVEL_AUTOLOAD, TEST_ADAPTER: path.resolve(__dirname, '../laravel/src') };
    const artisan = command => f.run(['run', '--', 'php', 'artisan', command], env);
    success(f.run(['encrypt']));
    success(artisan('read'));
    const built = artisan('config:cache');
    assert.equal(built.status, 0, built.stdout + built.stderr);
    const cache = fs.readFileSync(path.join(f.dir, 'bootstrap/cache/config.php'), 'utf8');
    assert.ok(!cache.includes(password) && !cache.includes('BEGIN PRIVATE KEY'));
    fs.writeFileSync(f.file, upsert(fs.readFileSync(f.file, 'utf8'), 'DB_PASSWORD', 'rotated-123456'));
    success(f.run(['encrypt']));
    success(artisan('read'));
    fs.writeFileSync(path.join(f.dir, 'config/leak.php'), '<?php return ["copy" => env("DB_PASSWORD")];');
    const bad = artisan('config:cache');
    assert.notEqual(bad.status, 0);
    assert.ok(!fs.existsSync(path.join(f.dir, 'bootstrap/cache/config.php')));
    assert.ok(!(bad.stdout + bad.stderr).includes('rotated-123456'));
  });
