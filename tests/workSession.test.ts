import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import readWorkbook from 'read-excel-file/node';
import { StudentCategory, type Student } from '../types';
import { autoAssignStudents, generateClassrooms, generateMockStudents } from '../utils';
import { buildWorkSessionWorkbook, parseWorkSession, sessionSheets, type WorkSession } from '../workSession';
import { parseAppFile, inspectWorkbookArchive } from '../rosterFile';

const student = (index: number): Student => ({ id: 'saved-' + index, name: index === 0 ? '가상 & <학생> "가"' : '가상학생' + index,
  currentGrade: 3, currentClass: '1', currentNumber: index + 1, gender: index % 2 ? 'F' : 'M',
  level: 'B', category: StudentCategory.Normal, assignedClassId: null });
const session = (): WorkSession => ({ students: [
  { ...student(0), assignedClassId: 'class-5', placementLocked: true, separationGroup: 'PAIR_1' },
  { ...student(1), assignedClassId: 'class-2', placementLocked: false, category: StudentCategory.SpecialEd },
  { ...student(2), category: StudentCategory.TransferOut },
], classCount: 5, reduction: 4, highlightDuplicates: false, privacyMode: false });
const asFile = (bytes: Uint8Array) => new File([new Uint8Array(bytes).buffer], '반편성_저장.xlsx');
const normalize = (value: WorkSession) => ({ ...value, students: value.students.map(s => ({ ...s, placementLocked: !!s.placementLocked })) });

function legacyWorkbook(original: WorkSession, version: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10) {
  const zip = unzipSync(buildWorkSessionWorkbook(original));
  const edit = (path: string, pattern: RegExp, replacement: string) => {
    zip[path] = strToU8(strFromU8(zip[path]).replace(pattern, replacement));
  };
  // The lookup was introduced in version 4 and the results in version 2.
  for (const id of version === 1 ? [1, 2] : version >= 4 ? [] : [2]) {
    delete zip[`xl/worksheets/sheet${id}.xml`];
    edit('xl/workbook.xml', new RegExp(`<sheet [^>]*r:id="rId${id}"[^>]*/>`), '');
    edit('xl/_rels/workbook.xml.rels', new RegExp(`<Relationship Id="rId${id}"[^>]*/>`), '');
    edit('[Content_Types].xml', new RegExp(`<Override PartName="/xl/worksheets/sheet${id}.xml"[^>]*/>`), '');
  }
  if (version < 4) edit('xl/worksheets/sheet3.xml', /\/학생선수\)/, ')');
  edit('xl/worksheets/sheet5.xml', /<c r="B3"><v>11<\/v><\/c>/, `<c r="B3"><v>${version}</v></c>`);
  if (version === 10) return asFile(zipSync(zip));
  const writeRows = (sheet: number, rows: (string | number)[][]) => {
    const data = rows.map((row, r) => `<row r="${r + 1}">` + row.map((value, c) => {
      const text = String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `<c r="${'ABCDEFGH'[c]}${r + 1}" t="inlineStr"><is><t>${text}</t></is></c>`;
    }).join('') + '</row>').join('');
    edit(`xl/worksheets/sheet${sheet}.xml`, /<sheetData>.*<\/sheetData>/, `<sheetData>${data}</sheetData>`);
  };
  const [first, second, third] = original.students;
  if (version >= 7) {
    const gender = (value: string) => version >= 8 ? [value] : [];
    const label = (value: string) => version === 9 ? value : value + '반';
    writeRows(1, [
      ['진급학년', '진급반', '진급번호', '이름', ...gender('성별'), '현재학년', '현재학급-번호', '우선배치고정'],
      [4, label('나'), 1, second.name, ...gender('여'), 3, '1-2', ''],
      [4, label('마'), 1, first.name, ...gender('남'), 3, '1-1', '고정'],
      [4, '미배정', '', third.name, ...gender('남'), 3, '1-3', ''],
    ]);
    writeRows(2, [
      ['현재 학년', '현재 학급', '현재 번호', '이름', ...gender('성별'), '진급반', '진급번호', '비고'],
      [3, 1, 1, first.name, ...gender('남'), label('마'), 1, ''],
      [3, 1, 2, second.name, ...gender('여'), label('나'), 1, '도움'],
      [3, 1, 3, third.name, ...gender('남'), '미배정', '', '전출'],
    ]);
    return asFile(zipSync(zip));
  }
  if (version >= 5) {
    const origin = version === 5 ? '가' : '1';
    writeRows(1, [
      ['진급학년', '진급반', '이름', '현재학년', '현재학급-번호', '우선배치고정'],
      [4, '나-1', second.name, 3, origin + '-2', ''],
      [4, '마-1', first.name, 3, origin + '-1', '고정'],
      [4, '미배정', third.name, 3, origin + '-3', ''],
    ]);
  } else if (version >= 2) {
    const off = version === 2 ? '꺼짐' : '';
    writeRows(1, [
      ['진급학년', '진급반', '진급번호', '이름', '현재학년', '현재학급', '현재번호', '우선배치고정'],
      [4, '나반', 1, second.name, 3, '1', 2, off],
      [4, '마반', 1, first.name, 3, '1', 1, version === 2 ? '켜짐' : '고정'],
      [4, '미배정', '', third.name, 3, '1', 3, off],
    ]);
  }
  if (version >= 4) {
    writeRows(2, [
      ['현재 학년', '현재 학급', '현재 번호', '이름', '진급반', '비고'],
      [3, 1, 1, first.name, version === 4 ? '마반 1번' : '마-1', ''],
      [3, 1, 2, second.name, version === 4 ? '나반 1번' : '나-1', '도움'],
      [3, 1, 3, third.name, '미배정', '전출'],
    ]);
  }
  return asFile(zipSync(zip));
}

describe('Excel work session round trip', () => {
  it('restores roster, IDs, assigned and unassigned students, explicit pins and all settings', async () => {
    const original = session();
    const bytes = buildWorkSessionWorkbook(original);
    expect(inspectWorkbookArchive(new Uint8Array(bytes).buffer).hasFormulas).toBe(false);
    const parsed = await parseAppFile(asFile(bytes));
    expect(parsed.kind).toBe('session');
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(normalize(parsed.session)).toEqual(normalize(original));
    expect(parsed.session.students[1].placementLocked).toBe(false);
    expect(parsed.session.students[2].assignedClassId).toBeNull();
    // Subsequent automatic assignment still preserves only the explicit pin.
    // A sparse draft can be restored, but must not be certified when five
    // classes cannot hold one weight-5 support student within the integer quota.
    expect(() => autoAssignStudents(parsed.session.students, generateClassrooms(5), 4)).toThrow('0순위');
    expect(parsed.session.students[0].assignedClassId).toBe('class-5');
    expect(parsed.session.students[1].placementLocked).toBe(false);
  });
  it('preserves every category and both display settings without external links or formulas', async () => {
    const original = session();
    original.privacyMode = true;
    original.highlightDuplicates = true;
    original.students = Object.values(StudentCategory).map((category, i) => ({ ...student(i), category }));
    const bytes = buildWorkSessionWorkbook(original);
    const parsed = await parseAppFile(asFile(bytes));
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(normalize(parsed.session)).toEqual(normalize(original));
    const zip = unzipSync(bytes);
    expect(Object.keys(zip).some(name => /external|vba|macro/i.test(name))).toBe(false);
    expect(strFromU8(zip['xl/_rels/workbook.xml.rels'])).not.toContain('TargetMode="External"');
    expect(strFromU8(zip['xl/worksheets/sheet2.xml'])).toContain('&amp;');
    const sheets = await readWorkbook(Buffer.from(bytes));
    expect(sheets.map(sheet => sheet.sheet)).toEqual(['편성결과', '진급반 조회', '학생명단', '배정상태', '작업설정']);
    expect(sheets[2].data[1][3]).toBe(original.students[0].name);
  });
  it('stores and restores all remarks in the same roster cell', async () => {
    const original = session();
    original.students[0].category = StudentCategory.Twin;
    original.students[0].additionalCategories = [StudentCategory.LearningDiff, StudentCategory.SpecialEd, StudentCategory.Athlete];
    const bytes = buildWorkSessionWorkbook(original);
    const sheets = await readWorkbook(Buffer.from(bytes));
    expect(sheets.find(sheet => sheet.sheet === '학생명단')?.data[1][6]).toBe('쌍둥이, 학습, 도움, 학생선수');
    expect(sheets[0].data[2].slice(7)).toEqual(['쌍둥이, 학습, 도움, 학생선수', '고정']);
    const parsed = await parseAppFile(asFile(bytes));
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(normalize(parsed.session)).toEqual(normalize(original));
  });
  it('includes readable class results, current origins, numbering and pin status in the same workbook', async () => {
    const original = session();
    const sheets = await readWorkbook(Buffer.from(buildWorkSessionWorkbook(original)));
    expect(sheets[0].data).toEqual([
      ['진급학년', '진급반', '진급번호', '이름', '성별', '현재학년', '현재학급-번호', '비고', '우선배치고정'],
      [4, '나', 1, original.students[1].name, '여', 3, '1-2', '도움', null],
      [4, '마', 1, original.students[0].name, '남', 3, '1-1', null, '고정'],
      [4, '미배정', null, original.students[2].name, '남', 3, '1-3', '전출', null],
    ]);
  });
  it('numbers transfers, deferrals and exemptions last within each class, including secondary remarks', async () => {
    const original: WorkSession = { ...session(), classCount: 2, students: [
      { ...student(0), name: '나예시', assignedClassId: 'class-1', category: StudentCategory.Twin,
        additionalCategories: [StudentCategory.TransferOut], placementLocked: true },
      { ...student(1), name: '가예시', assignedClassId: 'class-1', category: StudentCategory.Deferral },
      { ...student(2), name: '하예시', assignedClassId: 'class-1' },
      { ...student(3), name: '다예시', assignedClassId: 'class-1', category: StudentCategory.Retention },
      { ...student(4), name: '가예시', assignedClassId: 'class-2', category: StudentCategory.Exemption,
        additionalCategories: [StudentCategory.Deferral] },
      { ...student(5), name: '하예시', assignedClassId: 'class-2', category: StudentCategory.Athlete },
    ] };
    const sheets = await readWorkbook(Buffer.from(buildWorkSessionWorkbook(original)));
    expect(sheets[0].data.slice(1).map(row => [row[1], row[2], row[6], row[7], row[8]])).toEqual([
      ['가', 1, '1-3', null, null],
      ['가', 2, '1-2', '유예', null], ['가', 3, '1-1', '쌍둥이, 전출', '고정'],
      ['나', 1, '1-6', '학생선수', null], ['나', 2, '1-5', '면제, 유예', null],
    ]);
    expect(sheets[1].data.slice(1).map(row => [row[2], row[5], row[6]])).toEqual([
      [1, '가', 3], [2, '가', 2], [3, '가', 1], [4, null, null], [5, '나', 2], [6, '나', 1],
    ]);
    expect(normalize(parseWorkSession(sheets))).toEqual(normalize(original));
    sheets[0].data[3][7] = '쌍둥이';
    expect(() => parseWorkSession(sheets)).toThrow('편성결과와 복원 정보');
  });
  it('omits retained students even when pinned, unassigned or also flagged for a late number', async () => {
    const original: WorkSession = { ...session(), students: [
      { ...student(0), assignedClassId: 'class-1', placementLocked: true, category: StudentCategory.TransferOut,
        additionalCategories: [StudentCategory.Retention] },
      { ...student(1), category: StudentCategory.Retention },
    ] };
    const bytes = buildWorkSessionWorkbook(original);
    const sheets = await readWorkbook(Buffer.from(bytes));
    expect(sheets[0].data).toHaveLength(1);
    expect(sheets[1].data.slice(1).map(row => row.slice(5))).toEqual([[null, null, '전출, 유급'], [null, null, '유급']]);
    expect(sheets[2].data).toHaveLength(3);
    const restored = await parseAppFile(asFile(bytes));
    if (restored.kind !== 'session') throw new Error('not a session');
    expect(normalize(restored.session)).toEqual(normalize(original));
  });
  it('restores a v10 file with a numbered retained student and closes the gap on save', async () => {
    const sheets = await readWorkbook(Buffer.from(await legacyWorkbook(session(), 10).arrayBuffer()));
    // Class 나 previously included a retained student ahead of an outgoing transfer.
    sheets[2].data[2][6] = sheets[0].data[1][7] = sheets[1].data[2][7] = '유급';
    sheets[3].data[3][4] = '2';
    sheets[0].data[3][1] = sheets[1].data[3][5] = '나';
    sheets[0].data[3][2] = sheets[1].data[3][6] = 2;
    const restored = parseWorkSession(sheets);
    const saved = await readWorkbook(Buffer.from(buildWorkSessionWorkbook(restored)));
    expect(saved[0].data.slice(1).map(row => [row[1], row[2], row[6]])).toEqual([['나', 1, '1-3'], ['마', 1, '1-1']]);
    expect(saved[1].data[2].slice(5)).toEqual([null, null, '유급']);
    expect(saved[1].data[3].slice(5)).toEqual(['나', 1, '전출']);
    expect(normalize(parseWorkSession(saved))).toEqual(normalize(restored));
  });
  it('validates legacy alphabetical numbers and renumbers on save without changing placements', async () => {
    const original = session();
    original.students[1].name = '하예시';
    original.students[2].name = '가예시';
    const sheets = await readWorkbook(Buffer.from(await legacyWorkbook(original, 9).arrayBuffer()));
    // In v9 the transferring student came first alphabetically in class 나.
    sheets[3].data[3][4] = '2';
    sheets[0].data[3][1] = sheets[1].data[3][5] = '나';
    sheets[0].data[3][2] = sheets[1].data[3][6] = 1;
    sheets[0].data[1][2] = sheets[1].data[2][6] = 2;
    const restored = parseWorkSession(sheets);
    const saved = await readWorkbook(Buffer.from(buildWorkSessionWorkbook(restored)));
    expect(saved[0].data.slice(1, 3).map(row => row.slice(1, 4))).toEqual([['나', 1, '하예시'], ['나', 2, '가예시']]);
    expect(saved[1].data[3].slice(5)).toEqual(['나', 2, '전출']);
    expect(saved[3].data).toEqual(sheets[3].data);
    expect(normalize(parseWorkSession(saved))).toEqual(normalize(restored));
  });
  it('keeps current positions as text and promotion numbers numeric for double-digit classes', async () => {
    const original = { ...session(), classCount: 11, students: Array.from({ length: 12 }, (_, i) => ({
      ...student(i), currentClass: '11', currentNumber: i + 1, assignedClassId: 'class-11',
    })) };
    const bytes = buildWorkSessionWorkbook(original);
    const sheets = await readWorkbook(Buffer.from(bytes));
    expect(sheets[0].data[12].slice(1, 3)).toEqual(['11', 12]);
    expect(sheets[0].data.slice(1).map(row => row[6])).toContain('11-3');
    expect(sheets[1].data[3].slice(0, 3)).toEqual([3, 11, 3]);
    expect(sheets[1].data.slice(1).map(row => row.slice(5, 7))).toContainEqual(['11', 12]);
    expect(normalize(parseWorkSession(sheets))).toEqual(normalize(original));
    sheets[0].data[1][6] = '2-5';
    expect(() => parseWorkSession(sheets)).toThrow('편성결과와 복원 정보');
  });
  it('looks up the same class number by numeric current grade, class and number, even for namesakes', async () => {
    const original: WorkSession = { ...session(), students: [
      { ...student(0), name: '박예시', currentClass: '10', assignedClassId: 'class-1', placementLocked: true },
      { ...student(1), name: '김예시', currentClass: '2', currentNumber: 10, assignedClassId: 'class-1' },
      { ...student(2), name: '김예시', currentClass: '2', currentNumber: 2, assignedClassId: 'class-1',
        category: StudentCategory.Twin, additionalCategories: [StudentCategory.Athlete] },
      { ...student(3), currentGrade: 2, currentClass: '10', assignedClassId: 'class-2' },
      { ...student(4), currentGrade: 4, category: StudentCategory.TransferOut },
    ] };
    const bytes = buildWorkSessionWorkbook(original);
    const sheets = await readWorkbook(Buffer.from(bytes));
    expect(sheets[0].data.slice(1).map(row => [row[6], row[4], row[1], row[2]])).toEqual([
      ['2-10', '여', '가', 1], ['2-2', '남', '가', 2], ['10-1', '남', '가', 3],
      ['10-4', '여', '나', 1], ['1-5', '남', '미배정', null],
    ]);
    expect(sheets[1].data).toEqual([
      ['현재 학년', '현재 학급', '현재 번호', '이름', '성별', '진급반', '진급번호', '비고'],
      [2, 10, 4, '가상학생3', '여', '나', 1, null],
      [3, 2, 2, '김예시', '남', '가', 2, '쌍둥이, 학생선수'],
      [3, 2, 10, '김예시', '여', '가', 1, null],
      [3, 10, 1, '박예시', '남', '가', 3, null],
      [4, 1, 5, '가상학생4', '남', '미배정', null, '전출'],
    ]);
    const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet2.xml']);
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain('<autoFilter ref="A1:H6"/>');
    const parsed = await parseAppFile(asFile(bytes));
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(normalize(parsed.session)).toEqual(normalize(original));
  });
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const)('restores version %i files and upgrades both views on save', async version => {
    const original = session();
    const parsed = await parseAppFile(legacyWorkbook(original, version));
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(normalize(parsed.session)).toEqual(normalize(original));
    const saved = buildWorkSessionWorkbook(parsed.session);
    const sheets = await readWorkbook(Buffer.from(saved));
    expect(sheets[0].data[1].slice(1, 3)).toEqual(['나', 1]);
    expect(sheets[0].data[1].slice(3)).toEqual([original.students[1].name, '여', 3, '1-2', '도움', null]);
    expect(sheets[1].data[2].slice(3)).toEqual([original.students[1].name, '여', '나', 1, '도움']);
    expect(sheets[4].data[2][1]).toBe(11);
    const reopened = await parseAppFile(asFile(saved));
    if (reopened.kind !== 'session') throw new Error('not a session');
    expect(normalize(reopened.session)).toEqual(normalize(original));
  });
  it.each([3, 4, 5, 6, 7, 8, 9, 10] as const)('rejects altered promotion numbers in version %i before upgrading', async version => {
    const file = legacyWorkbook(session(), version);
    const sheets = await readWorkbook(Buffer.from(await file.arrayBuffer()));
    if (version === 3) sheets[0].data[1][2] = 99;
    else if (version >= 7) sheets[1].data[1][version >= 8 ? 6 : 5] = 99;
    else sheets[1].data[1][4] = version === 4 ? '마반 99번' : '마-99';
    expect(() => parseWorkSession(sheets)).toThrow('복원 정보가 다릅니다');
  });
  it('keeps restoration data in a hidden sheet while retaining every student in the visible results', async () => {
    const original = session();
    const bytes = buildWorkSessionWorkbook(original);
    const zip = unzipSync(bytes);
    const workbook = strFromU8(zip['xl/workbook.xml']);
    expect(workbook).toMatch(/<sheet name="배정상태"[^>]*state="hidden"/);
    expect(workbook).not.toMatch(/<sheet name="편성결과"[^>]*state="hidden"/);
    const sheets = await readWorkbook(Buffer.from(bytes));
    expect(sheets[0].data.slice(1)).toHaveLength(3);
    expect(sheets[0].data.slice(1).filter(row => row[8] === '고정')).toHaveLength(1);
    expect(sheets[0].data.slice(1).filter(row => row[8] === null)).toHaveLength(2);
    expect(normalize(parseWorkSession(sheets))).toEqual(normalize(original));
  });
  it('accepts reordering the lookup rows but detects a changed placement or a missing sheet', async () => {
    const original = session();
    const sheets = await readWorkbook(Buffer.from(buildWorkSessionWorkbook(original)));
    const lookup = sheets[1].data;
    [lookup[1], lookup[2]] = [lookup[2], lookup[1]];
    expect(normalize(parseWorkSession(sheets))).toEqual(normalize(original));
    lookup[1][6] = 99;
    expect(() => parseWorkSession(sheets)).toThrow('진급반 조회와 복원 정보');
    sheets.splice(1, 1);
    expect(() => parseWorkSession(sheets)).toThrow('작업 파일의 구성');
  });
  it.each([0, 1])('rejects a gender mismatch with the roster in view %i', async index => {
    const sheets = await readWorkbook(Buffer.from(buildWorkSessionWorkbook(session())));
    const view = sheets[index];
    view.data[1][4] = view.data[1][4] === '여' ? '남' : '여';
    expect(() => parseWorkSession(sheets)).toThrow(view.sheet + '와 복원 정보가 다릅니다');
  });
  it('rejects inconsistent result and restoration sheets instead of silently ignoring edits', async () => {
    const sheets = await readWorkbook(Buffer.from(buildWorkSessionWorkbook(session())));
    sheets[0].data[1][1] = '가';
    expect(() => parseWorkSession(sheets)).toThrow('편성결과와 복원 정보');
  });
  it('can save and resume a completely unassigned draft', async () => {
    const draft = { ...session(), students: [student(0), student(1)] };
    const parsed = await parseAppFile(asFile(buildWorkSessionWorkbook(draft)));
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(parsed.session.students.every(s => s.assignedClassId === null && !s.placementLocked)).toBe(true);
  });
  it('can save sample data without duplicate grade/class/number positions', async () => {
    const samples = generateMockStudents(100);
    expect(new Set(samples.map(s => `${s.currentGrade}:${s.currentClass}:${s.currentNumber}`)).size).toBe(100);
    const parsed = await parseAppFile(asFile(buildWorkSessionWorkbook({ ...session(), students: samples })));
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(parsed.session.students.map(s => s.id)).toEqual(samples.map(s => s.id));
  });
  it('supports the 3,000-student limit through the actual file reader', async () => {
    const students = Array.from({ length: 3000 }, (_, i) => ({ ...student(i), currentClass: String(Math.floor(i / 999) + 1), currentNumber: i % 999 + 1 }));
    const parsed = await parseAppFile(asFile(buildWorkSessionWorkbook({ ...session(), students })));
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(parsed.session.students).toHaveLength(3000);
    expect(parsed.session.students[2999].id).toBe('saved-2999');
  });
});

describe('work session validation', () => {
  it.each([
    ['missing settings', (s: ReturnType<typeof sessionSheets>) => { s.pop(); }],
    ['unsupported version', (s: ReturnType<typeof sessionSheets>) => { s[2].data[2][1] = 99; }],
    ['unknown setting', (s: ReturnType<typeof sessionSheets>) => { s[2].data.push(['외부주소', 'example']); }],
    ['invalid class count', (s: ReturnType<typeof sessionSheets>) => { s[2].data[3][1] = 31; }],
    ['invalid reduction', (s: ReturnType<typeof sessionSheets>) => { s[2].data[4][1] = -1; }],
    ['invalid toggle', (s: ReturnType<typeof sessionSheets>) => { s[2].data[5][1] = 'yes'; }],
    ['missing student state', (s: ReturnType<typeof sessionSheets>) => { s[1].data.pop(); }],
    ['duplicate ID', (s: ReturnType<typeof sessionSheets>) => { s[1].data[2][3] = s[1].data[1][3]; }],
    ['unsafe ID', (s: ReturnType<typeof sessionSheets>) => { s[1].data[1][3] = '<script>'; }],
    ['duplicate origin', (s: ReturnType<typeof sessionSheets>) => { s[0].data[2][2] = 1; }],
    ['mismatched position', (s: ReturnType<typeof sessionSheets>) => { s[1].data[2][2] = 99; }],
    ['invalid assigned class', (s: ReturnType<typeof sessionSheets>) => { s[1].data[2][4] = 6; }],
    ['locked but unassigned', (s: ReturnType<typeof sessionSheets>) => { s[1].data[1][4] = ''; }],
    ['invalid separation group', (s: ReturnType<typeof sessionSheets>) => { s[1].data[1][6] = '=1+1'; }],
    ['formula-like name', (s: ReturnType<typeof sessionSheets>) => { s[0].data[1][3] = '=1+1'; }],
    ['unexpected student data column', (s: ReturnType<typeof sessionSheets>) => { s[0].data[1][7] = 'private'; }],
  ])('rejects %s without mutating the source session', (_, mutate) => {
    const original = session();
    const before = structuredClone(original);
    const sheets = sessionSheets(original);
    mutate(sheets);
    expect(() => parseWorkSession(sheets)).toThrow();
    expect(original).toEqual(before);
  });
  it('rejects formulas even when their cached values look valid', async () => {
    const zip = unzipSync(buildWorkSessionWorkbook(session()));
    zip['xl/worksheets/sheet2.xml'] = strToU8(strFromU8(zip['xl/worksheets/sheet2.xml']).replace('<c r="A2"><v>3</v></c>', '<c r="A2"><f>1+2</f><v>3</v></c>'));
    await expect(parseAppFile(asFile(zipSync(zip)))).rejects.toThrow('수식');
  });
  it('does not generate an unrestorable file for invalid state', () => {
    expect(() => buildWorkSessionWorkbook({ ...session(), students: [] })).toThrow();
    expect(() => buildWorkSessionWorkbook({ ...session(), classCount: 2 })).toThrow();
  });
});
