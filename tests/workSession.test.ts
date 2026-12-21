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
    expect(sheets.map(sheet => sheet.sheet)).toEqual(['편성결과', '학생명단', '배정상태', '작업설정']);
    expect(sheets[1].data[1][3]).toBe(original.students[0].name);
  });
  it('stores and restores all remarks in the same roster cell', async () => {
    const original = session();
    original.students[0].category = StudentCategory.Twin;
    original.students[0].additionalCategories = [StudentCategory.LearningDiff, StudentCategory.SpecialEd, StudentCategory.Athlete];
    const bytes = buildWorkSessionWorkbook(original);
    const sheets = await readWorkbook(Buffer.from(bytes));
    expect(sheets.find(sheet => sheet.sheet === '학생명단')?.data[1][6]).toBe('쌍둥이, 학습, 도움, 학생선수');
    const parsed = await parseAppFile(asFile(bytes));
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(normalize(parsed.session)).toEqual(normalize(original));
  });
  it('includes readable class results, current origins, numbering and pin status in the same workbook', async () => {
    const original = session();
    const sheets = await readWorkbook(Buffer.from(buildWorkSessionWorkbook(original)));
    expect(sheets[0].data).toEqual([
      ['진급학년', '진급반', '진급번호', '이름', '현재학년', '현재학급', '현재번호', '우선배치고정'],
      [4, '나반', 1, original.students[1].name, 3, '1', 2, null],
      [4, '마반', 1, original.students[0].name, 3, '1', 1, '고정'],
      [4, '미배정', null, original.students[2].name, 3, '1', 3, null],
    ]);
  });
  it('continues to import earlier three-sheet work files', async () => {
    const original = session();
    const zip = unzipSync(buildWorkSessionWorkbook(original));
    zip['xl/worksheets/sheet2.xml'] = strToU8(strFromU8(zip['xl/worksheets/sheet2.xml']).replace('/학생선수)', ')'));
    delete zip['xl/worksheets/sheet1.xml'];
    zip['xl/workbook.xml'] = strToU8(strFromU8(zip['xl/workbook.xml']).replace(/<sheet name="편성결과"[^>]*\/>/, ''));
    zip['xl/_rels/workbook.xml.rels'] = strToU8(strFromU8(zip['xl/_rels/workbook.xml.rels']).replace(/<Relationship Id="rId1"[^>]*\/>/, ''));
    zip['[Content_Types].xml'] = strToU8(strFromU8(zip['[Content_Types].xml']).replace(/<Override PartName="\/xl\/worksheets\/sheet1.xml"[^>]*\/>/, ''));
    zip['xl/worksheets/sheet4.xml'] = strToU8(strFromU8(zip['xl/worksheets/sheet4.xml']).replace('<c r="B3"><v>3</v></c>', '<c r="B3"><v>1</v></c>'));
    const parsed = await parseAppFile(asFile(zipSync(zip)));
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(normalize(parsed.session)).toEqual(normalize(original));
  });
  it('restores an earlier four-sheet file with the original remark header', async () => {
    const original = session();
    const zip = unzipSync(buildWorkSessionWorkbook(original));
    zip['xl/worksheets/sheet2.xml'] = strToU8(strFromU8(zip['xl/worksheets/sheet2.xml']).replace('/학생선수)', ')'));
    const parsed = await parseAppFile(asFile(zipSync(zip)));
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(normalize(parsed.session)).toEqual(normalize(original));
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
    expect(sheets[0].data.slice(1).filter(row => row[7] === '고정')).toHaveLength(1);
    expect(sheets[0].data.slice(1).filter(row => row[7] === null)).toHaveLength(2);
    expect(normalize(parseWorkSession(sheets))).toEqual(normalize(original));
  });
  it('continues to restore earlier result files with on/off pin labels', async () => {
    const original = session();
    const zip = unzipSync(buildWorkSessionWorkbook(original));
    zip['xl/worksheets/sheet4.xml'] = strToU8(strFromU8(zip['xl/worksheets/sheet4.xml']).replace('<c r="B3"><v>3</v></c>', '<c r="B3"><v>2</v></c>'));
    zip['xl/worksheets/sheet1.xml'] = strToU8(strFromU8(zip['xl/worksheets/sheet1.xml']).replace(/(<c r="H(\d+)"[^>]*><is><t[^>]*>)([^<]*)(<\/t><\/is><\/c>)/g,
      (full, before, row, value, after) => Number(row) === 1 ? full : before + (value === '고정' ? '켜짐' : '꺼짐') + after));
    const parsed = await parseAppFile(asFile(zipSync(zip)));
    if (parsed.kind !== 'session') throw new Error('not a session');
    expect(normalize(parsed.session)).toEqual(normalize(original));
  });
  it('rejects inconsistent result and restoration sheets instead of silently ignoring edits', async () => {
    const sheets = await readWorkbook(Buffer.from(buildWorkSessionWorkbook(session())));
    sheets[0].data[1][1] = '가반';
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
