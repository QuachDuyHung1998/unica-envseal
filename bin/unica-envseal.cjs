#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { UserError, openSecrets, privateNamePattern, readInput, sealFile } = require('../src/secrets.cjs');
const { version } = require('../package.json');

const usage = [
  'Unica EnvSeal ' + version,
  '  unica-envseal encrypt [tùy chọn]',
  '  unica-envseal check   [tùy chọn]',
  '  unica-envseal run     [tùy chọn] -- chương-trình [đối-số...]',
  '',
  '  -f, --file       File môi trường (mặc định .env)',
  '  --config         Danh sách secret (mặc định envseal.json)',
  '  --keys-file      File khóa riêng (mặc định <file-env>.keys)',
].join('\n');

function runProgram(args, secrets) {
  const env = { ...process.env, ...secrets };
  for (const key of Object.keys(env)) {
    if (privateNamePattern.test(key)) delete env[key];
  }
  const command = args[0];
  const candidates = command.includes('/') ? [command] :
    (env.PATH ?? '/usr/bin:/bin').split(path.delimiter).map(dir => path.join(dir, command));
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (!fs.statSync(candidate).isFile()) continue;
    } catch {
      continue;
    }
    // Thay tiến trình CLI để worker nhận trực tiếp signal và trả đúng exit code.
    process.execve(path.resolve(candidate), args, env);
  }
  throw new UserError('Không tìm thấy chương trình có thể thực thi: ' + command);
}

function main([command, ...args]) {
  if (!command || command === '--help' || command === '-h') return console.log(usage);
  if (command === '--version') return console.log(version);
  if (!['encrypt', 'check', 'run'].includes(command)) throw new UserError(usage);
  const separator = args.indexOf('--');
  const child = separator < 0 ? [] : args.slice(separator + 1);
  if ((command === 'run' && !child.length) || (command !== 'run' && separator >= 0)) {
    throw new UserError(usage);
  }
  let values;
  try {
    ({ values } = parseArgs({
      args: separator < 0 ? args : args.slice(0, separator),
      options: {
        file: { type: 'string', short: 'f', default: '.env' },
        config: { type: 'string', default: 'envseal.json' },
        'keys-file': { type: 'string' },
      },
    }));
  } catch {
    throw new UserError(usage);
  }
  const options = { ...values, keysFile: values['keys-file'] ?? values.file + '.keys' };
  if (command === 'encrypt') {
    sealFile(options);
    return console.log('Đã mã hóa các secret trong ' + options.file + '.');
  }
  const secrets = openSecrets(readInput(options), options.keysFile);
  if (command === 'run') return runProgram(child, secrets);
  console.log('OK: ' + Object.keys(secrets).length + ' secret đã mã hóa và giải mã được.');
}

try {
  main(process.argv.slice(2));
} catch (error) {
  // Lỗi của thư viện có thể chứa giá trị đầu vào, chỉ in chẩn đoán do CLI kiểm soát.
  const message = error instanceof UserError ? error.message : 'Thao tác thất bại (' + (error.code ?? 'INVALID_INPUT') + ').';
  console.error('unica-envseal: ' + message);
  process.exitCode = 1;
}
