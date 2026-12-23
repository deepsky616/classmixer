import { strToU8, zipSync } from 'fflate';
import { LEGACY_STUDENT_CSV_HEADER, MAX_FILE_BYTES, MAX_STUDENTS, STUDENT_CSV_HEADER, parseStudentCSV } from './csv';
import { StudentCategory, type Student } from './types';
import { KOREAN_CLASS_LABELS } from './constants';
import { comparePromotionOrder, compareStudentNames, isRetainedStudent, studentCategories } from './assignmentPolicy';

export interface WorkSession {
  students: Student[];
  classCount: number;
  reduction: number;
  highlightDuplicates: boolean;
  privacyMode: boolean;
}
export interface WorkbookSheet { sheet: string; data: unknown[][] }
export const SESSION_SHEETS = ['학생명단', '배정상태', '작업설정'];
const STATE_HEADER = ['학년', '학급', '번호', '학생코드', '진급반', '우선배치고정', '분리그룹'];
const SETTING_NAMES = ['파일형식', '버전', '진급반수', '지원감축', '동명이인강조', '개인정보가림'];
const WORKBOOK_VERSION = '11';
const LOOKUP_SHEET = '진급반 조회';
const hasLookup = (version: string) => Number(version) >= 4;
const genderLabel = (student: Student) => student.gender === 'M' ? '남' : '여';
const FORMAT = 'ClassMixer 작업저장';
const categoryNames: Record<StudentCategory, string> = {
  NORMAL: '', TWIN: '쌍둥이', LEARNING_DIFF: '학습', SPECIAL_ED: '도움', TRANSFER_OUT: '전출',
  DEFERRAL: '유예', EXEMPTION: '면제', RETENTION: '유급', FAMILY_ENV: '가정', PEER_REL: '관계', ADAPTABILITY: '적응',
  ATHLETE: '학생선수',
};
const remarks = (student: Student) => studentCategories(student).map(category => categoryNames[category]).filter(Boolean).join(', ');
const fail = (message = '작업 파일의 구성이나 데이터가 올바르지 않습니다. 작업 저장으로 받은 파일을 선택하세요.'): never => { throw new Error(message); };
const cell = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (!['string', 'number', 'boolean'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value))) return fail();
  return String(value).trim();
};
const csvRow = (row: unknown[]) => row.map(value => '"' + cell(value).replace(/"/g, '""') + '"').join(',');
const rowsOf = (data: unknown[][], width: number) => data.filter(row => row.some(value => cell(value) !== '')).map(row => {
  if (row.slice(width).some(value => cell(value) !== '')) return fail();
  return Array.from({ length: width }, (_, i) => cell(row[i]));
});
const same = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i]);
const integer = (value: string, min: number, max: number) => {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) return fail('작업 파일의 반 수·감축값 또는 배정반을 확인하세요.');
  return Number(value);
};
const toggle = (value: string): boolean => value === '켜짐' ? true : value === '꺼짐' ? false : fail('작업 파일의 가림·강조·고정 설정을 확인하세요.');

export function isWorkSession(sheets: WorkbookSheet[]): boolean {
  return sheets.some(({ sheet }) => sheet === '배정상태' || sheet === '작업설정');
}

export function parseWorkSession(sheets: WorkbookSheet[]): WorkSession {
  const views = sheets.slice(0, -SESSION_SHEETS.length);
  const core = sheets.slice(-SESSION_SHEETS.length);
  if (!same(core.map(({ sheet }) => sheet), SESSION_SHEETS)) return fail();
  const settings = rowsOf(core[2].data, 2);
  if (settings.length !== SETTING_NAMES.length + 1 || !same(settings[0], ['항목', '값']) ||
      !same(settings.slice(1).map(row => row[0]), SETTING_NAMES) || settings[1][1] !== FORMAT) return fail();
  const version = settings[2][1];
  if (!['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', WORKBOOK_VERSION].includes(version)) return fail('지원하지 않는 작업 파일 버전입니다. 파일을 만든 앱 버전을 확인하세요.');
  const expectedNames = version === '1' ? [] : hasLookup(version) ? ['편성결과', LOOKUP_SHEET] : ['편성결과'];
  if (!same(views.map(({ sheet }) => sheet), expectedNames)) return fail();
  const classCount = integer(settings[3][1], 2, 30);
  const reduction = integer(settings[4][1], 0, 10);
  const highlightDuplicates = toggle(settings[5][1]);
  const privacyMode = toggle(settings[6][1]);
  const roster = rowsOf(core[0].data, 7);
  if (!roster.length || !(same(roster[0], STUDENT_CSV_HEADER) || same(roster[0], LEGACY_STUDENT_CSV_HEADER))) return fail();
  const students = parseStudentCSV(roster.map(csvRow).join('\r\n'));
  const states = rowsOf(core[1].data, 7);
  if (!states.length || !same(states[0], STATE_HEADER) || states.length !== students.length + 1) return fail('명단과 배정상태의 학생 수가 다릅니다.');
  const byPosition = new Map(students.map(student => [`${student.currentGrade}:${student.currentClass}:${student.currentNumber}`, student]));
  const ids = new Set<string>();
  const positions = new Set<string>();
  for (const row of states.slice(1)) {
    const key = `${integer(row[0], 1, 12)}:${integer(row[1], 1, 99)}:${integer(row[2], 1, 999)}`;
    const student = byPosition.get(key);
    if (!student || positions.has(key) || !/^[A-Za-z0-9_-]{1,80}$/.test(row[3]) || ids.has(row[3])) return fail('학생코드 또는 학년·학급·번호가 중복되거나 명단과 다릅니다.');
    const assignedClassId = row[4] === '' ? null : 'class-' + integer(row[4], 1, classCount);
    const placementLocked = toggle(row[5]);
    if (placementLocked && !assignedClassId) return fail('우선 배치 고정 학생의 진급반이 비어 있습니다.');
    if (row[6] && !/^[A-Za-z0-9_-]{1,32}$/.test(row[6])) return fail('작업 파일의 분리그룹 코드를 확인하세요.');
    Object.assign(student, { id: row[3], assignedClassId, placementLocked });
    if (row[6]) student.separationGroup = row[6];
    ids.add(row[3]); positions.add(key);
  }
  const session = { students, classCount, reduction, highlightDuplicates, privacyMode };
  if (views.length) {
    const expectedViews = assignmentSheets(session, version);
    for (const [index, view] of views.entries()) {
      const expectedData = expectedViews[index].data;
      const width = expectedData[0].length;
      const actual = rowsOf(view.data, width);
      const expected = rowsOf(expectedData, width);
      if (!same(actual[0] ?? [], expected[0]) || !same(actual.slice(1).map(csvRow).sort(), expected.slice(1).map(csvRow).sort())) {
        return fail(`${view.sheet}와 복원 정보가 다릅니다. 웹앱에서 수정한 뒤 다시 저장하세요.`);
      }
    }
  }
  return session;
}

const classLabel = (classNumber: number) => KOREAN_CLASS_LABELS[classNumber - 1] ?? String(classNumber);

function assignmentSheets(session: WorkSession, version = WORKBOOK_VERSION): WorkbookSheet[] {
  // Recreate old layouts only to validate an import. New downloads always use the current layout.
  const compact = version === '5' || version === '6';
  const separateOrigin = ['2', '3', '4'].includes(version);
  const includeLookup = hasLookup(version);
  const includeGender = Number(version) >= 8;
  const classSuffix = Number(version) < 9 ? '반' : '';
  const includeResultRemarks = Number(version) >= 10;
  const excludeRetained = Number(version) >= 11;
  const studentColumns = includeGender ? ['이름', '성별'] : ['이름'];
  const promotionColumns = compact ? ['진급반'] : ['진급반', '진급번호'];
  const originColumns = separateOrigin ? ['현재학급', '현재번호'] : ['현재학급-번호'];
  const results: unknown[][] = [['진급학년', ...promotionColumns, ...studentColumns, '현재학년', ...originColumns,
    ...(includeResultRemarks ? ['비고'] : []), '우선배치고정']];
  const lookupHeader = ['현재 학년', '현재 학급', '현재 번호', ...studentColumns, ...(version === '4' ? ['진급반'] : promotionColumns), '비고'];
  const lookup: [number, number, number, ...(number | string)[]][] = [];
  for (let classNumber = 1; classNumber <= session.classCount + 1; classNumber++) {
    const classId = classNumber <= session.classCount ? 'class-' + classNumber : null;
    const label = classId ? classLabel(classNumber) + classSuffix : '미배정';
    // Versions 1–9 must be checked against their original alphabetical numbering.
    const order = classId && Number(version) >= 10 ? comparePromotionOrder : compareStudentNames;
    const members = session.students.filter(s => s.assignedClassId === classId).sort(order);
    let nextNumber = 1;
    members.forEach(s => {
      const studentCells = includeGender ? [s.name, genderLabel(s)] : [s.name];
      const remark = remarks(s);
      // Keep the original record in the lookup and restoration sheets, without a promotion.
      if (excludeRetained && isRetainedStudent(s)) {
        lookup.push([s.currentGrade, Number(s.currentClass), s.currentNumber, ...studentCells, '', '', remark]);
        return;
      }
      const number = classId ? nextNumber++ : '';
      const pin = version === '2' ? (s.placementLocked ? '켜짐' : '꺼짐') : (s.placementLocked ? '고정' : '');
      const currentClass = version === '5' ? classLabel(Number(s.currentClass)) : s.currentClass;
      const origin = separateOrigin ? [s.currentClass, s.currentNumber] : [`${currentClass}-${s.currentNumber}`];
      const promotion = compact ? [classId ? `${classLabel(classNumber)}-${number}` : label] : [label, number];
      results.push([s.currentGrade + 1, ...promotion, ...studentCells, s.currentGrade, ...origin,
        ...(includeResultRemarks ? [remark] : []), pin]);
      if (includeLookup) {
        const lookupPromotion = version === '4' ? [classId ? `${label} ${number}번` : label] : promotion;
        lookup.push([s.currentGrade, Number(s.currentClass), s.currentNumber, ...studentCells, ...lookupPromotion, remark]);
      }
    });
  }
  if (!includeLookup) return [{ sheet: '편성결과', data: results }];
  lookup.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return [
    { sheet: '편성결과', data: results },
    { sheet: LOOKUP_SHEET, data: [lookupHeader, ...lookup] },
  ];
}

export function sessionSheets(session: WorkSession): WorkbookSheet[] {
  if (!session.students.length || session.students.length > MAX_STUDENTS) return fail('저장할 학생 명단이 없거나 3,000명을 초과했습니다.');
  const onOff = (value: boolean) => value ? '켜짐' : '꺼짐';
  const sheets: WorkbookSheet[] = [
    { sheet: '학생명단', data: [STUDENT_CSV_HEADER, ...session.students.map(s => [
      s.currentGrade, s.currentClass, s.currentNumber, s.name, genderLabel(s), s.level,
      remarks(s),
    ])] },
    { sheet: '배정상태', data: [STATE_HEADER, ...session.students.map(s => [s.currentGrade, s.currentClass, s.currentNumber, s.id, s.assignedClassId === null ? '' : /^class-(\d+)$/.exec(s.assignedClassId)?.[1] ?? fail(), onOff(!!s.placementLocked), s.separationGroup ?? ''])] },
    { sheet: '작업설정', data: [['항목', '값'], ['파일형식', FORMAT], ['버전', 1], ['진급반수', session.classCount], ['지원감축', session.reduction], ['동명이인강조', onOff(session.highlightDuplicates)], ['개인정보가림', onOff(session.privacyMode)]] },
  ];
  // Never offer a download that cannot be restored by the same schema.
  parseWorkSession(sheets);
  return sheets;
}

// A local OOXML writer for the two result views and three restoration sheets. Strings are always
// inline text, never formulas, links, macros, external relationships, or HTML.
export function buildWorkSessionWorkbook(session: WorkSession): Uint8Array {
  const core = sessionSheets(session);
  core[2].data[2][1] = Number(WORKBOOK_VERSION);
  const sheets = [...assignmentSheets(session), ...core];
  parseWorkSession(sheets);
  const xml = (value: unknown) => {
    const text = String(value);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/u.test(text)) return fail('엑셀에 저장할 수 없는 문자가 있습니다. 명단을 확인하세요.');
    return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
  };
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const files: Record<string, Uint8Array> = {};
  const put = (path: string, content: string) => { files[path] = strToU8(declaration + content); };
  put('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>');
  put('_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relns}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  put('xl/workbook.xml', `<workbook xmlns="${ns}" xmlns:r="${relns}"><sheets>` + sheets.map((s, i) => `<sheet name="${xml(s.sheet)}" sheetId="${i + 1}" r:id="rId${i + 1}"${s.sheet === '배정상태' ? ' state="hidden"' : ''}/>`).join('') + '</sheets></workbook>');
  put('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${relns}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + '</Relationships>');
  const widths = [
    [12, 14, 14, 20, 12, 12, 18, 44, 18],
    [16, 16, 16, 20, 14, 14, 16, 44],
    [8, 8, 8, 18, 16, 16, 66],
    [8, 8, 8, 40, 12, 18, 18],
    [22, 30],
  ];
  sheets.forEach((s, i) => {
    const rows = s.data.map((row, r) => `<row r="${r + 1}">` + row.map((value, c) => {
      const ref = String.fromCharCode(65 + c) + (r + 1);
      return typeof value === 'number' ? `<c r="${ref}"><v>${value}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(value ?? '')}</t></is></c>`;
    }).join('') + '</row>').join('');
    const columns = widths[i].map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('');
    const frozenHeader = s.sheet === LOOKUP_SHEET
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
    const filter = s.sheet === LOOKUP_SHEET ? `<autoFilter ref="A1:${String.fromCharCode(64 + s.data[0].length)}${s.data.length}"/>` : '';
    put(`xl/worksheets/sheet${i + 1}.xml`, `<worksheet xmlns="${ns}">${frozenHeader}<cols>${columns}</cols><sheetData>${rows}</sheetData>${filter}</worksheet>`);
  });
  const bytes = zipSync(files, { level: 6 });
  if (bytes.byteLength > MAX_FILE_BYTES) return fail('저장 파일이 2MB를 초과했습니다. 명단 크기를 확인하세요.');
  return bytes;
}
