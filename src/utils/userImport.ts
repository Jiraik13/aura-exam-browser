import { UserAccount, UserRole } from '../types';

export type UserImportMode = 'siswa' | 'guru' | 'mixed';

export interface EditableImportRow {
  localId: string;
  role: UserRole;
  name: string;
  email: string;
  identifier: string;
  departmentOrClass: string;
  password: string;
}

export interface ValidatedImportRow extends EditableImportRow {
  rowNumber: number;
  status: 'valid' | 'duplicate' | 'error';
  errorMessage?: string;
}

export interface TableTemplateSpec {
  filenameXls: string;
  headers: string[];
  headerKeys: Array<'role' | 'name' | 'email' | 'identifier' | 'departmentOrClass' | 'password'>;
}

export const USER_TABLE_TEMPLATES: Record<UserImportMode, TableTemplateSpec> = {
  siswa: {
    filenameXls: 'template_import_siswa.xls',
    headers: ['Nama Lengkap', 'Email Login', 'NISN', 'Kelas', 'Kata Sandi'],
    headerKeys: ['name', 'email', 'identifier', 'departmentOrClass', 'password'],
  },
  guru: {
    filenameXls: 'template_import_guru.xls',
    headers: ['Nama Lengkap', 'Email Login', 'NIP', 'Mata Pelajaran', 'Kata Sandi'],
    headerKeys: ['name', 'email', 'identifier', 'departmentOrClass', 'password'],
  },
  mixed: {
    filenameXls: 'template_import_siswa_dan_guru.xls',
    headers: ['Peran', 'Nama Lengkap', 'Email Login', 'NISN / NIP', 'Kelas / Mapel', 'Kata Sandi'],
    headerKeys: ['role', 'name', 'email', 'identifier', 'departmentOrClass', 'password'],
  },
};

export function buildTabSeparatedTable(mode: UserImportMode): string {
  return USER_TABLE_TEMPLATES[mode].headers.join('\t');
}

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildExcelHtmlTable(mode: UserImportMode): string {
  const spec = USER_TABLE_TEMPLATES[mode];
  const headerCells = spec.headers
    .map(
      (h) =>
        `<th style="background:#0f172a;color:#ffffff;font-weight:bold;padding:8px;border:1px solid #cbd5e1;text-align:left;">${escapeHtml(h)}</th>`,
    )
    .join('');

  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="UTF-8" /></head>
<body>
  <table border="1" cellspacing="0" cellpadding="4" style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11pt;">
    <thead><tr>${headerCells}</tr></thead>
    <tbody></tbody>
  </table>
</body>
</html>`;
}

function normalizeHeaderName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^\ufeff/, '')
    .replace(/[\s/-]+/g, '_');
}

function parseRoleValue(raw: string | undefined, fallback: UserRole): UserRole | null {
  const cleaned = (raw ?? '').trim().toLowerCase();
  if (!cleaned) return fallback;
  if (['siswa', 'murid', 'peserta', 'student'].includes(cleaned)) return 'siswa';
  if (['guru', 'pengajar', 'pengawas', 'teacher'].includes(cleaned)) return 'guru';
  if (['admin', 'administrator'].includes(cleaned)) return 'admin';
  return null;
}

const HEADER_ALIASES: Record<string, 'role' | 'name' | 'email' | 'identifier' | 'dept' | 'password'> = {
  role: 'role',
  peran: 'role',
  tipe: 'role',
  status_akun: 'role',
  name: 'name',
  nama: 'name',
  nama_lengkap: 'name',
  email: 'email',
  email_login: 'email',
  identifier: 'identifier',
  nisn: 'identifier',
  nip: 'identifier',
  nisn_nip: 'identifier',
  nisn___nip: 'identifier',
  no_induk: 'identifier',
  kode: 'identifier',
  department: 'dept',
  department_or_class: 'dept',
  kelas: 'dept',
  mapel: 'dept',
  mata_pelajaran: 'dept',
  kelas_mapel: 'dept',
  kelas___mapel: 'dept',
  unit: 'dept',
  password: 'password',
  sandi: 'password',
  kata_sandi: 'password',
};

function parseHtmlTableMatrix(htmlText: string): string[][] | null {
  if (!/<table[\s>]/i.test(htmlText) || typeof DOMParser === 'undefined') return null;
  try {
    const doc = new DOMParser().parseFromString(htmlText, 'text/html');
    const trList = Array.from(doc.querySelectorAll('table tr'));
    if (trList.length === 0) return null;
    const matrix: string[][] = [];
    for (const tr of trList) {
      const cells = Array.from(tr.querySelectorAll('th, td')).map((cell) =>
        (cell.textContent ?? '').replace(/\u00a0/g, ' ').trim(),
      );
      if (cells.some((c) => c.length > 0)) {
        matrix.push(cells);
      }
    }
    return matrix.length > 0 ? matrix : null;
  } catch {
    return null;
  }
}

function splitTableLine(line: string, delimiter: '\t' | '|' | ';'): string[] {
  if (delimiter === '|') {
    const trimmed = line.replace(/^\|/, '').replace(/\|$/, '');
    return trimmed.split('|').map((c) => c.trim());
  }
  return line.split(delimiter).map((c) => c.trim());
}

function isMarkdownDividerRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

export function parseTableInputToEditableRows(
  rawText: string,
  mode: UserImportMode,
): { rows: EditableImportRow[]; error?: string } {
  const cleanedText = rawText.replace(/^\ufeff/, '');
  if (!cleanedText.trim()) return { rows: [] };

  if (cleanedText.startsWith('PK\x03\x04')) {
    return {
      rows: [],
      error:
        'File .xlsx biner tidak bisa dibaca langsung. Salin sel tabel dari Excel lalu tempel di kolom tabel, atau gunakan file Template .XLS / .TSV.',
    };
  }

  let matrix: string[][] | null = parseHtmlTableMatrix(cleanedText);

  if (!matrix) {
    const rawLines = cleanedText
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));

    if (rawLines.length === 0) return { rows: [] };

    const firstLine = rawLines[0];
    let delimiter: '\t' | '|' | ';' = '\t';
    if (firstLine.includes('\t')) delimiter = '\t';
    else if (firstLine.includes('|')) delimiter = '|';
    else if (firstLine.includes(';')) delimiter = ';';

    matrix = rawLines
      .map((line) => splitTableLine(line, delimiter))
      .filter((cells) => cells.some((c) => c.length > 0) && !isMarkdownDividerRow(cells));
  }

  if (!matrix || matrix.length === 0) return { rows: [] };

  const mappedHeaders = matrix[0].map((cell) => HEADER_ALIASES[normalizeHeaderName(cell)] ?? null);
  const hasHeaderRow = mappedHeaders.filter(Boolean).length >= 2;
  const startIndex = hasHeaderRow ? 1 : 0;
  const defaultRole: UserRole = mode === 'guru' ? 'guru' : 'siswa';
  const stamp = Date.now();
  const rows: EditableImportRow[] = [];

  for (let i = startIndex; i < matrix.length; i++) {
    const cells = matrix[i];
    if (cells.every((c) => !c)) continue;

    let rawRole: string | undefined;
    let name = '';
    let email = '';
    let identifier = '';
    let dept = '';
    let password = '';

    if (hasHeaderRow) {
      mappedHeaders.forEach((field, colIdx) => {
        const val = (cells[colIdx] ?? '').trim();
        if (!field) return;
        if (field === 'role') rawRole = val;
        else if (field === 'name') name = val;
        else if (field === 'email') email = val;
        else if (field === 'identifier') identifier = val;
        else if (field === 'dept') dept = val;
        else if (field === 'password') password = val;
      });
    } else {
      const firstLower = (cells[0] ?? '').toLowerCase();
      const firstIsRole =
        mode === 'mixed' ||
        (cells.length >= 4 &&
          ['siswa', 'guru', 'murid', 'peserta', 'student', 'teacher', 'pengajar'].includes(
            firstLower,
          ));

      if (firstIsRole) {
        [rawRole, name, email, identifier, dept, password] = [
          cells[0] ?? '',
          cells[1] ?? '',
          cells[2] ?? '',
          cells[3] ?? '',
          cells[4] ?? '',
          cells[5] ?? '',
        ];
      } else {
        [name, email, identifier, dept, password] = [
          cells[0] ?? '',
          cells[1] ?? '',
          cells[2] ?? '',
          cells[3] ?? '',
          cells[4] ?? '',
        ];
      }
    }

    const resolvedRole = parseRoleValue(rawRole, defaultRole) ?? defaultRole;
    rows.push({
      localId: `imp-${stamp}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      role: resolvedRole === 'admin' ? defaultRole : resolvedRole,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      identifier: identifier.trim(),
      departmentOrClass: dept.trim(),
      password: password.trim(),
    });
  }

  return { rows };
}

export function validateUserImportRows(
  rows: EditableImportRow[],
  existingUsers: UserAccount[],
): ValidatedImportRow[] {
  const existingEmails = new Set(existingUsers.map((u) => u.email.trim().toLowerCase()));
  const seenEmails = new Set<string>();

  return rows.map((row, idx) => {
    const rowNumber = idx + 1;
    const cleanedName = row.name.trim();
    const normalizedEmail = row.email.trim().toLowerCase();
    const cleanIdentifier = row.identifier.trim();
    const cleanDept = row.departmentOrClass.trim();
    const cleanPassword = row.password.trim();

    const base = {
      ...row,
      rowNumber,
      name: cleanedName,
      email: normalizedEmail,
      identifier: cleanIdentifier,
      departmentOrClass: cleanDept,
      password: cleanPassword,
    };

    if (!cleanedName) {
      return { ...base, status: 'error', errorMessage: 'Nama lengkap wajib diisi.' };
    }

    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return { ...base, status: 'error', errorMessage: 'Email login tidak valid.' };
    }

    if (!cleanIdentifier) {
      return {
        ...base,
        status: 'error',
        errorMessage: row.role === 'siswa' ? 'NISN wajib diisi.' : 'NIP / Nomor identitas wajib diisi.',
      };
    }

    if (!cleanDept) {
      return {
        ...base,
        status: 'error',
        errorMessage: row.role === 'siswa' ? 'Kelas wajib diisi.' : 'Mata pelajaran / unit wajib diisi.',
      };
    }

    if (existingEmails.has(normalizedEmail) || seenEmails.has(normalizedEmail)) {
      return {
        ...base,
        status: 'duplicate',
        errorMessage: existingEmails.has(normalizedEmail)
          ? 'Email sudah terdaftar.'
          : 'Email ganda di tabel.',
      };
    }

    seenEmails.add(normalizedEmail);
    return { ...base, status: 'valid' };
  });
}
