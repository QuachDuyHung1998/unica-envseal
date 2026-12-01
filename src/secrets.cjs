'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { scan, upsert, encrypt, decrypt, encrypted, derive, keypair } = require('@dotenvx/primitives');

class UserError extends Error {}

const namePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
const privateNamePattern = /^DOTENV_PRIVATE_KEY(?:_|$)/;
const publicNamePattern = /^DOTENV_PUBLIC_KEY(?:_|$)/;

function readManifest(file) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new UserError('Không đọc được cấu hình JSON: ' + file);
  }
  const names = config?.secrets;
  if (!Array.isArray(names) || !names.length || new Set(names).size !== names.length) {
    throw new UserError('secrets phải là danh sách tên biến duy nhất, có ít nhất một mục.');
  }
  for (const name of names) {
    if (typeof name !== 'string' || !namePattern.test(name) ||
        /^(DOTENV_(PUBLIC|PRIVATE)_KEY($|_)|UNICA_ENVSEAL_|NEXT_PUBLIC_|NUXT_PUBLIC_)/.test(name)) {
      throw new UserError('Danh sách secrets có tên biến không hợp lệ hoặc thuộc vùng public.');
    }
  }
  return names;
}

function readInput(options) {
  const names = readManifest(options.config);
  const file = fs.realpathSync(options.file);
  const source = fs.readFileSync(file, 'utf8');
  const { parsed } = scan(source, { convertWindowsNewlines: false });
  if (Object.keys(parsed).some(name => privateNamePattern.test(name))) {
    throw new UserError('File env chứa khóa giải mã dotenvx. Hãy lưu khóa trong kho riêng.');
  }
  const values = new Map();
  for (const name of names) {
    const entries = Object.hasOwn(parsed, name) ? parsed[name] : [];
    if (entries.length !== 1 || entries[0] === '') {
      throw new UserError(name + ': cần đúng một giá trị khác rỗng trong file env.');
    }
    const header = entries[0].match(/-----BEGIN ((?:[A-Z0-9]+ )*PRIVATE KEY)-----/);
    if (header && !entries[0].includes('-----END ' + header[1] + '-----')) {
      throw new UserError(name + ': PEM chưa đủ dòng. Đặt toàn bộ PEM trong một cặp dấu nháy.');
    }
    values.set(name, entries[0]);
  }
  const publicNames = Object.keys(parsed).filter(name => publicNamePattern.test(name));
  if (publicNames.length > 1 || (publicNames.length && parsed[publicNames[0]].length !== 1)) {
    throw new UserError('File env có nhiều khai báo khóa công khai.');
  }
  const suffix = path.basename(options.file).replace(/^\.env(?:\.|$)/, '').replace(/[^A-Za-z0-9_]/g, '_').toUpperCase();
  const publicName = publicNames[0] ?? ('DOTENV_PUBLIC_KEY' + (suffix ? '_' + suffix : ''));
  const publicKey = publicNames.length ? parsed[publicName][0] : null;
  if (publicNames.length && !/^0[23][0-9a-f]{64}$/i.test(publicKey)) {
    throw new UserError(publicName + ': khóa công khai không hợp lệ.');
  }
  return { file, source, values, publicName, publicKey, privateName: publicName.replace('PUBLIC', 'PRIVATE') };
}

function privateKeyFor(input, keyFile) {
  let value = process.env[input.privateName];
  if (value === undefined) {
    let source;
    try {
      source = fs.readFileSync(keyFile, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    }
    const entries = scan(source).parsed[input.privateName];
    if (entries?.length !== 1) throw new UserError('File khóa cần một mục ' + input.privateName + '.');
    value = entries[0];
  }
  try {
    if (!/^[0-9a-f]{64}$/i.test(value)) throw new Error();
    const publicKey = derive(value);
    if (input.publicKey && publicKey !== input.publicKey.toLowerCase()) throw new Error();
  } catch {
    throw new UserError(input.privateName + ': khóa giải mã không hợp lệ hoặc không khớp.');
  }
  return value;
}

function openSecrets(input, keyFile) {
  const secrets = Object.create(null);
  for (const [name, value] of input.values) {
    if (!encrypted(value)) throw new UserError(name + ': giá trị trong file chưa được mã hóa.');
  }
  if (!input.publicKey) throw new UserError('File env thiếu khóa công khai của dotenvx.');
  const key = privateKeyFor(input, keyFile);
  if (!key) throw new UserError('Thiếu khóa giải mã ' + input.privateName + '.');
  for (const [name, value] of input.values) {
    try {
      const plain = decrypt(key, value);
      if (!plain || plain.includes('\0')) throw new Error();
      secrets[name] = plain;
    } catch {
      throw new UserError(name + ': không thể giải mã thành giá trị môi trường hợp lệ.');
    }
  }
  return secrets;
}

function sealFile(options) {
  const destination = fs.realpathSync(options.file);
  const lock = destination + '.envseal.lock';
  let handle;
  try {
    handle = fs.openSync(lock, 'wx', 0o600);
  } catch (error) {
    if (error.code === 'EEXIST') throw new UserError('Có khóa ghi đang tồn tại: ' + lock);
    throw error;
  }
  try {
    const input = readInput(options);
    if (input.file !== destination) throw new UserError('Đích của file env đã đổi, hãy chạy lại.');
    let pub = input.publicKey;
    const existingKey = privateKeyFor(input, options.keysFile);
    if (!pub) {
      if ([...input.values.values()].some(encrypted)) throw new UserError('Bản mã cũ thiếu khóa công khai.');
      if (existingKey) {
        pub = derive(existingKey);
      } else {
        const pair = keypair();
        // Ghi độc quyền để lần thử lại có thể dùng khóa cũ nếu ghi file env thất bại.
        fs.writeFileSync(options.keysFile, input.privateName + '=' + pair.privateKey + '\n',
          { flag: 'wx', mode: 0o600, flush: true });
        pub = pair.publicKey;
      }
    }
    let output = input.source;
    if (!input.publicKey) output = upsert(output, input.publicName, pub);
    for (const [name, value] of input.values) {
      if (!encrypted(value)) {
        if (value.includes('\0')) throw new UserError(name + ': giá trị chứa byte NUL.');
        output = upsert(output, name, encrypt(pub, value));
      }
    }
    if (output === input.source) return;
    const temp = destination + '.envseal-tmp-' + randomUUID();
    try {
      const mode = fs.statSync(destination).mode & 0o777;
      fs.writeFileSync(temp, output, { flag: 'wx', mode: 0o600, flush: true });
      fs.chmodSync(temp, mode);
      if (fs.readFileSync(destination, 'utf8') !== input.source) {
        throw new UserError('File env đã thay đổi trong lúc mã hóa. Hãy chạy lại.');
      }
      fs.renameSync(temp, destination);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  } finally {
    fs.closeSync(handle);
    fs.unlinkSync(lock);
  }
}

module.exports = { UserError, openSecrets, privateNamePattern, readInput, sealFile };
