import { unzipSync, strFromU8 } from 'fflate';
import { MAX_FILE_BYTES, MAX_STUDENTS, parseCSV, parseStudentCSV } from './csv';
import type { Student } from './types';
import { isWorkSession, parseWorkSession, type WorkSession, type WorkbookSheet } from './workSession';

const MAX_EXPANDED_BYTES = 16 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 256;
const invalidWorkbook = () => new Error('엑셀 파일을 읽지 못했습니다. .xlsx 형식의 명단인지 확인하세요.');

// Bound both compressed and expanded data before the parser allocates sheet arrays.
export function inspectWorkbookArchive(buffer: ArrayBuffer): { hasFormulas: boolean } {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > MAX_FILE_BYTES) throw new Error('명단 파일은 2MB 이하여야 합니다.');
  if (bytes.length < 22) throw invalidWorkbook();
  const view = new DataView(buffer);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === bytes.length) { end = i; break; }
  }
  if (end < 0 || view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0) throw invalidWorkbook();
  const count = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true);
  let offset = view.getUint32(end + 16, true);
  if (!count || count > MAX_ZIP_ENTRIES || view.getUint16(end + 8, true) !== count ||
      offset + centralSize > end) throw invalidWorkbook();
  const centralEnd = offset + centralSize;
  const centralStart = offset;
  let total = 0;
  const seen = new Set<string>();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > centralEnd || view.getUint32(offset, true) !== 0x02014b50) throw invalidWorkbook();
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compressed = view.getUint32(offset + 20, true);
    const expanded = view.getUint32(offset + 24, true);
    const nameSize = view.getUint16(offset + 28, true);
    const extraSize = view.getUint16(offset + 30, true);
    const commentSize = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    if ((flags & 1) || ![0, 8].includes(method) || compressed === 0xffffffff ||
        expanded === 0xffffffff || localOffset + 30 > bytes.length ||
        offset + 46 + nameSize + extraSize + commentSize > centralEnd) throw invalidWorkbook();
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw invalidWorkbook();
    const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    if (dataStart + compressed > centralStart || view.getUint16(localOffset + 8, true) !== method) throw invalidWorkbook();
    const name = strFromU8(bytes.subarray(offset + 46, offset + 46 + nameSize));
    if (seen.has(name)) throw invalidWorkbook();
    seen.add(name);
    total += expanded;
    if (total > MAX_EXPANDED_BYTES) throw new Error('엑셀 내부 데이터가 너무 큽니다. 명단만 남겨 다시 저장하세요.');
    offset += 46 + nameSize + extraSize + commentSize;
  }
  if (offset !== centralEnd || !seen.has('xl/workbook.xml')) throw invalidWorkbook();
  let sheets: Record<string, Uint8Array>;
  try {
    sheets = unzipSync(bytes, { filter: entry => /^xl\/worksheets\/[^/]+\.xml$/.test(entry.name) });
  } catch { throw invalidWorkbook(); }
  let hasFormulas = false;
  for (const content of Object.values(sheets)) {
    const xml = strFromU8(content);
    hasFormulas ||= /<(?:\w+:)?f\b/.test(xml);
    // Formatting-only cells may otherwise force allocation of enormous sparse ranges.
    const checkReference = (reference: string) => {
      const match = /^([A-Z]+)([0-9]+)$/i.exec(reference);
      if (!match) throw invalidWorkbook();
      let column = 0;
      for (const character of match[1].toUpperCase()) column = column * 26 + character.charCodeAt(0) - 64;
      if (Number(match[2]) < 1 || Number(match[2]) > MAX_STUDENTS + 1 || column > 9) {
        throw new Error('엑셀 명단 범위가 너무 큽니다. 3,000명 이내의 명단 열만 남겨 저장하세요.');
      }
    };
    for (const match of xml.matchAll(/<(?:\w+:)?c\b[^>]*\br=["']([^"']+)["']/g)) checkReference(match[1]);
    for (const match of xml.matchAll(/<(?:\w+:)?dimension\b[^>]*\bref=["']([^"']+)["']/g)) {
      for (const reference of match[1].split(':')) checkReference(reference);
    }
  }
  return { hasFormulas };
}

export function parseWorkbookRows(rows: unknown[][]): Student[] {
  const nonempty = rows.filter(row => row.some(value => value !== null && value !== undefined && String(value).trim() !== ''));
  if (nonempty.length > MAX_STUDENTS + 1) throw new Error('학생은 최대 3,000명까지 불러올 수 있습니다.');
  if (!nonempty.length) throw new Error('엑셀에 학생 명단이 없습니다.');
  const header = nonempty[0];
  let width = header.length;
  while (width && (header[width - 1] === null || header[width - 1] === undefined || String(header[width - 1]).trim() === '')) width--;
  const csv = nonempty.map(row => {
    let last = row.length;
    while (last && (row[last - 1] === null || row[last - 1] === undefined || String(row[last - 1]).trim() === '')) last--;
    return Array.from({ length: Math.max(width, last) }, (_, i) => {
      const value = row[i];
      if (value instanceof Date || (value !== null && value !== undefined && !['string', 'number', 'boolean'].includes(typeof value))) {
        throw new Error('명단에는 날짜·개체 대신 숫자와 문자를 입력하세요.');
      }
      return '"' + String(value ?? '').replace(/"/g, '""') + '"';
    }).join(',');
  }).join('\n');
  return parseStudentCSV(csv);
}

export type AppFile = { kind: 'roster'; students: Student[] } | { kind: 'session'; session: WorkSession };

export async function parseAppFile(file: File): Promise<AppFile> {
  if (file.size > MAX_FILE_BYTES) throw new Error('명단 파일은 2MB 이하여야 합니다.');
  if (/\.csv$/i.test(file.name)) return { kind: 'roster', students: await parseCSV(file) };
  if (!/\.xlsx$/i.test(file.name)) throw new Error('엑셀(.xlsx) 또는 CSV 명단을 선택하세요.');
  const buffer = await file.arrayBuffer();
  const inspection = inspectWorkbookArchive(buffer);
  let sheets: WorkbookSheet[];
  try {
    // Bundled browser parser: never fetches or uploads a student file.
    const { default: readWorkbook } = await import('read-excel-file/universal');
    sheets = await readWorkbook(buffer, { trim: false, parseNumber: value => value });
  } catch { throw invalidWorkbook(); }
  if (isWorkSession(sheets)) {
    if (inspection.hasFormulas) throw new Error('작업 파일에는 수식을 사용할 수 없습니다. 작업 저장으로 받은 파일을 선택하세요.');
    return { kind: 'session', session: parseWorkSession(sheets) };
  }
  if (!sheets.length) throw invalidWorkbook();
  return { kind: 'roster', students: parseWorkbookRows(sheets[0].data) };
}

export async function parseRosterFile(file: File): Promise<Student[]> {
  const parsed = await parseAppFile(file);
  if (parsed.kind === 'session') throw new Error('저장한 엑셀 파일은 파일 불러오기로 선택하세요.');
  return parsed.students;
}

