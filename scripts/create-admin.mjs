#!/usr/bin/env node
import fs from 'node:fs';
import crypto from 'node:crypto';
import process from 'node:process';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';

// Buat admin pertama (atau admin tambahan) langsung di MySQL dengan hash bcrypt.
// Default: must_change_password = 1 (pengguna wajib mengganti sandi saat login pertama).

const ROOT_ENV_URL = new URL('../.env', import.meta.url);
const fileEnv = fs.existsSync(ROOT_ENV_URL)
  ? dotenv.parse(fs.readFileSync(ROOT_ENV_URL, 'utf8'))
  : {};

function envValue(key, fallback = '') {
  const v = process.env[key] ?? fileEnv[key] ?? fallback;
  return String(v ?? '').trim();
}

function envRaw(key, fallback = '') {
  const v = process.env[key] ?? fileEnv[key] ?? fallback;
  return String(v ?? '');
}

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
      flags[arg.slice(2)] = argv[++i];
    } else {
      flags[arg.slice(2)] = true;
    }
  }
  return flags;
}

function generateStrongPassword(length = 16) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const pick = (set) => set[crypto.randomInt(set.length)];
  const out = [pick(upper), pick(lower), pick(digits)];
  while (out.length < length) out.push(pick(chars));
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join('');
}

function promptHidden(questionText) {
  return new Promise((resolve) => {
    output.write(questionText);
    const wasRaw = input.isRaw;
    if (input.setRawMode) input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');

    let value = '';
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          input.removeListener('data', onData);
          if (input.setRawMode) input.setRawMode(Boolean(wasRaw));
          output.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          output.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
        } else {
          value += ch;
        }
      }
    };
    input.on('data', onData);
  });
}

const args = parseArgs(process.argv.slice(2));

if (args.help) {
  console.log(`Pembuatan akun admin pertama/tambahan (bcrypt, tanpa seed plaintext).

Contoh non-interaktif (password dibuat acak otomatis):
  node scripts/create-admin.mjs --username admin.sekolah --email admin@sekolah.sch.id

Contoh dengan kata sandi pilihan:
  node scripts/create-admin.mjs --username admin.sekolah --password "KataSandiRahasia#88"

Contoh interaktif (menanyakan input di terminal):
  npm run create:admin

Opsional:
  --name "Nama Admin"           (minimal 2 karakter)
  --identifier "ADM-001"        (nomor ID staf/admin)
  --department "TU / Pusat"     (departemen/bidang)
  --no-force-change             (must_change_password = 0; default-nya 1 agar wajib ganti sandi)

Koneksi MySQL mengikuti environment panel hosting atau file .env:
  MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE`);
  process.exit(0);
}

const isTty = Boolean(input.isTTY && output.isTTY);
const rl = isTty ? readline.createInterface({ input, output }) : null;

const askOrDefault = async (label, current, fallback = '') => {
  if (current !== undefined && current !== true && String(current).trim() !== '') {
    return String(current).trim();
  }
  if (!rl) return String(fallback).trim();
  const suffix = fallback ? ` [${fallback}]` : '';
  const answer = (await rl.question(`${label}${suffix}: `)).trim();
  return answer || String(fallback).trim();
};

let cleanName;
let cleanUsername;
let cleanEmail;
let cleanIdentifier;
let cleanDept;
let plainPassword = args.password ?? (process.env.ADMIN_PASSWORD || undefined);
let generatedPassword = false;

try {
  cleanName = await askOrDefault(
    'Nama lengkap admin',
    args.name ?? (process.env.ADMIN_NAME || undefined),
    'Administrator Sekolah',
  );
  cleanUsername = (
    await askOrDefault(
      'Username admin (huruf kecil/angka/titik/_/-, min 3)',
      args.username ?? (process.env.ADMIN_USERNAME || undefined),
      '',
    )
  ).toLowerCase();
  cleanEmail = (
    await askOrDefault(
      'Email admin',
      args.email ?? (process.env.ADMIN_EMAIL || undefined),
      cleanUsername ? `${cleanUsername}@aura.local` : '',
    )
  ).toLowerCase();
  cleanIdentifier = await askOrDefault(
    'ID staf / identitas admin',
    args.identifier ?? (process.env.ADMIN_IDENTIFIER || undefined),
    `ADM-${crypto.randomInt(1000, 9999)}`,
  );
  cleanDept = await askOrDefault(
    'Departemen / bidang',
    args.department ?? (process.env.ADMIN_DEPARTMENT || undefined),
    'Pusat Teknologi & Integritas Ujian',
  );
} finally {
  rl?.close();
}

if (plainPassword === undefined && isTty) {
  const typed = await promptHidden('Kata sandi awal (Enter untuk buat acak otomatis): ');
  if (typed.length > 0) plainPassword = typed;
}

if (!plainPassword) {
  plainPassword = generateStrongPassword(16);
  generatedPassword = true;
}

const weakPasswords = new Set([
  'password123',
  'admin123',
  'admin1234',
  '12345678',
  'qwerty123',
  'password',
]);
const forceChange = !args['no-force-change'];

if (cleanName.length < 2) {
  console.error('GAGAL: Nama lengkap minimal 2 karakter.');
  process.exit(1);
}
if (!/^[a-z0-9._-]{3,80}$/.test(cleanUsername)) {
  console.error(
    'GAGAL: Username harus 3–80 karakter dan hanya berisi huruf kecil, angka, titik (.), garis bawah (_), atau tanda hubung (-).',
  );
  process.exit(1);
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
  console.error('GAGAL: Format email tidak valid.');
  process.exit(1);
}
if (!cleanIdentifier || !cleanDept) {
  console.error('GAGAL: Identifier dan departemen tidak boleh kosong.');
  process.exit(1);
}
if (plainPassword.length < 8 || plainPassword.length > 128) {
  console.error('GAGAL: Kata sandi harus terdiri dari 8 hingga 128 karakter.');
  process.exit(1);
}
if (weakPasswords.has(plainPassword.toLowerCase())) {
  console.error('GAGAL: Kata sandi terlalu umum/mudah ditebak. Pilih kombinasi yang lebih kuat.');
  process.exit(1);
}

const dbConfig = {
  host: envValue('MYSQL_HOST', '127.0.0.1'),
  port: Number(envValue('MYSQL_PORT', '3306')) || 3306,
  user: envValue('MYSQL_USER', 'root'),
  password: envRaw('MYSQL_PASSWORD', ''),
  database: envValue('MYSQL_DATABASE', 'aura_exam_browser'),
  connectTimeout: 10000,
};

let conn;
try {
  conn = await mysql.createConnection(dbConfig);
} catch (err) {
  console.error(
    `GAGAL terhubung ke MySQL ${dbConfig.host}:${dbConfig.port}/${dbConfig.database}: ${err instanceof Error ? err.message : err}`,
  );
  console.error('Pastikan database sudah dibuat di panel hosting/phpMyAdmin dan kredensial MYSQL_* sudah benar.');
  process.exit(1);
}

try {
  const [existing] = await conn.execute(
    'SELECT id, username, email FROM users WHERE LOWER(email) = ? OR LOWER(username) = ? LIMIT 1',
    [cleanEmail, cleanUsername],
  );
  if (existing.length > 0) {
    console.error(
      `GAGAL: Akun dengan username "${cleanUsername}" atau email "${cleanEmail}" sudah ada di database. Gunakan username/email lain atau reset lewat Panel Admin.`,
    );
    process.exitCode = 1;
  } else {
    const id = `usr-admin-${crypto.randomBytes(6).toString('hex')}`;
    const passwordHash = bcrypt.hashSync(plainPassword, 10);

    await conn.execute(
      `INSERT INTO users (id, name, username, email, password_hash, role, identifier, department_or_class, assigned_classes_json, additional_subjects_json, active, must_change_password)
       VALUES (?, ?, ?, ?, ?, 'admin', ?, ?, NULL, NULL, 1, ?)`,
      [
        id,
        cleanName,
        cleanUsername,
        cleanEmail,
        passwordHash,
        cleanIdentifier,
        cleanDept,
        forceChange ? 1 : 0,
      ],
    );

    try {
      await conn.execute(
        `INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, target, severity)
         VALUES (?, ?, ?, 'admin', 'BOOTSTRAP_ADMIN_CREATED', ?, 'warning')`,
        [
          `log-${crypto.randomBytes(8).toString('hex')}`,
          id,
          cleanName,
          `Pembuatan akun admin awal via script CLI (${cleanUsername})`,
        ],
      );
    } catch {
      // Audit log bersifat pelengkap; pembuatan akun sudah berhasil.
    }

    console.log('BERHASIL membuat akun admin di database:', dbConfig.database);
    console.log(`  ID             : ${id}`);
    console.log(`  Username       : ${cleanUsername}`);
    console.log(`  Email          : ${cleanEmail}`);
    console.log(`  Nama           : ${cleanName}`);
    console.log(`  Wajib ganti password saat login pertama: ${forceChange ? 'YA (must_change_password = 1)' : 'TIDAK (must_change_password = 0)'}`);
    if (generatedPassword) {
      console.log('\n============================================================');
      console.log('  KATA SANDI SEMENTARA (hanya ditampilkan sekali, simpan baik-baik):');
      console.log(`  ${plainPassword}`);
      console.log('============================================================\n');
    } else {
      console.log('  Kata sandi     : (memakai kata sandi yang Anda berikan, hash bcrypt tersimpan)\n');
    }
  }
} catch (err) {
  console.error('GAGAL menyimpan admin:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await conn.end().catch(() => {});
}
