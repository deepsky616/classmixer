import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate';
import { readSheet } from 'read-excel-file/node';
import { inspectWorkbookArchive, parseRosterFile, parseWorkbookRows } from '../rosterFile';
import { STUDENT_CSV_HEADER, MAX_FILE_BYTES } from '../csv';
import { StudentCategory } from '../types';

const asset = readFileSync(new URL('../public/templates/반편성_양식.xlsx', import.meta.url));
const asArrayBuffer = (bytes: Uint8Array) => new Uint8Array(bytes).buffer;
const file = () => new File([asArrayBuffer(asset)], '반편성_양식.xlsx');

describe('readable Excel download template', () => {
  it('contains only the seven requested fields, with no separation or priority columns', async () => {
    const rows = await readSheet(asset, 1);
    expect(rows[0]).toEqual(['학년', '학급', '번호', '이름', '성별(남/여)', '그룹(A/B/C)', '비고(전출/유예/면제/유급/도움/학습/쌍둥이/가정/관계/적응/학생선수)']);
    expect(rows[0]).toEqual(STUDENT_CSV_HEADER);
    expect(rows[0]).not.toContain('분리그룹');
    expect(rows[0]).not.toContain('우선배치반');
  });
  it('preserves the example rows and gives the expanded remark header enough space', async () => {
    const zip = unzipSync(asset);
    const xml = strFromU8(zip['xl/worksheets/sheet1.xml']);
    const columns = [...xml.matchAll(/<(?:\w+:)?col\b([^>]+)\/?\s*>/g)].map(match => Number(/\bwidth="([^"]+)"/.exec(match[1])?.[1]));
    expect(columns).toHaveLength(7);
    expect(columns.every(width => width >= 8)).toBe(true);
    expect(columns[6]).toBeGreaterThanOrEqual(66);
    expect(xml).not.toContain('state="frozen"');
    const workbook = strFromU8(zip['xl/workbook.xml']);
    expect([...workbook.matchAll(/<(?:\w+:)?sheet\b/g)]).toHaveLength(1);
    const rows = await readSheet(asset, 1);
    expect(rows.slice(1)).toEqual([
      [3, 1, 1, '예시학생가', '남', 'A', null],
      [3, 1, 2, '예시학생나', '여', 'B', null],
    ]);
  });
  it('round-trips the actual downloadable workbook through the browser import path', async () => {
    const parsed = await parseRosterFile(file());
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({ currentGrade: 3, currentClass: '1', currentNumber: 1, name: '예시학생가', assignedClassId: null });
    expect(parsed.every(student => !student.placementLocked && !student.separationGroup)).toBe(true);
  });
  it('imports an athlete alongside another code from the downloadable Excel template', async () => {
    const zip = unzipSync(asset);
    const path = 'xl/worksheets/sheet1.xml';
    zip[path] = strToU8(strFromU8(zip[path]).replace('<x:c r="G2" t="str" />',
      '<x:c r="G2" t="str"><x:v>쌍둥이, 학습부진, 학생선수</x:v></x:c>'));
    const [student] = await parseRosterFile(new File([asArrayBuffer(zipSync(zip))], '반편성_양식.xlsx'));
    expect(student).toMatchObject({ category: StudentCategory.Twin, additionalCategories: [StudentCategory.LearningDiff, StudentCategory.Athlete] });
  });
});

describe('spreadsheet import', () => {
  it('keeps CSV support and blank optional columns', async () => {
    const source = STUDENT_CSV_HEADER.join(',') + '\n3,1,1,가상학생,남,A,';
    const csv = new File([source], 'test.csv', { type: 'text/csv' });
    expect(await parseRosterFile(csv)).toHaveLength(1);
  });
  it('pads missing empty trailing cells and ignores formatted empty rows', () => {
    const students = parseWorkbookRows([STUDENT_CSV_HEADER, [3, 1, 1, '가상학생', '남', 'A'], [null, null, null]]);
    expect(students).toHaveLength(1);
    expect(students[0].name).toBe('가상학생');
  });
  it('deduplicates aliases and accepts slashes, middle dots and line breaks between categories', () => {
    const [student] = parseWorkbookRows([STUDENT_CSV_HEADER, [3, 1, 1, '가상학생', '남', 'A', '학습 / 학습부진 · 도움반\n관계']]);
    expect(student).toMatchObject({ category: StudentCategory.LearningDiff, additionalCategories: [StudentCategory.SpecialEd, StudentCategory.PeerRel] });
  });
  it('rejects an unknown code even alongside a supported category', () => {
    expect(() => parseWorkbookRows([STUDENT_CSV_HEADER, [3, 1, 1, '가상학생', '남', 'A', '쌍둥이, 예시 상세 기록']])).toThrow('비고는 양식에 있는 분류만');
  });
  it('does not silently ignore unexpected content columns', () => {
    expect(() => parseWorkbookRows([STUDENT_CSV_HEADER, [3, 1, 1, '가상학생', '남', 'A', '', '개인정보']])).toThrow('열 수');
  });
  it('uses the same validation for dangerous names and duplicates', () => {
    expect(() => parseWorkbookRows([STUDENT_CSV_HEADER, [3, 1, 1, '=1+1', '남', 'A']])).toThrow('문자');
    expect(() => parseWorkbookRows([STUDENT_CSV_HEADER, [3, 1, 1, '가상가', '남', 'A'], [3, '01', '001', '가상나', '여', 'B']])).toThrow('중복');
  });
  it('rejects dates and unsupported workbook types', async () => {
    expect(() => parseWorkbookRows([STUDENT_CSV_HEADER, [new Date(), 1, 1, '가상가', '남', 'A']])).toThrow('숫자와 문자');
    await expect(parseRosterFile(new File(['test'], 'test.xls'))).rejects.toThrow('.xlsx');
  });
  it('rejects oversized input before reading it', async () => {
    const oversized = { name: 'test.xlsx', size: MAX_FILE_BYTES + 1, arrayBuffer: () => { throw new Error('must not read'); } } as unknown as File;
    await expect(parseRosterFile(oversized)).rejects.toThrow('2MB');
  });
  it('rejects malformed and encrypted archives', async () => {
    await expect(parseRosterFile(new File(['not a workbook'], 'test.xlsx'))).rejects.toThrow('엑셀');
    const malformed = asArrayBuffer(asset);
    const view = new DataView(malformed);
    let central = 0;
    for (; central < view.byteLength - 4; central++) if (view.getUint32(central, true) === 0x02014b50) break;
    view.setUint16(central + 8, view.getUint16(central + 8, true) | 1, true);
    expect(() => inspectWorkbookArchive(malformed)).toThrow('엑셀');
  });
  it('rejects inflated sizes before decompression', () => {
    const oversized = asArrayBuffer(asset);
    const view = new DataView(oversized);
    let central = 0;
    for (; central < view.byteLength - 4; central++) if (view.getUint32(central, true) === 0x02014b50) break;
    view.setUint32(central + 24, 17 * 1024 * 1024, true);
    expect(() => inspectWorkbookArchive(oversized)).toThrow('너무 큽니다');
  });
  it.each(['A1048576', 'XFD1'])('rejects huge sparse worksheet ranges %s before parsing', reference => {
    const zip = zipSync({
      'xl/workbook.xml': strToU8('<workbook/>'),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="' + reference + '"><v>1</v></c></row></sheetData></worksheet>'),
    });
    expect(() => inspectWorkbookArchive(asArrayBuffer(zip))).toThrow('범위');
  });
  it('rejects enormous dimension metadata even if the only populated cell is small', () => {
    const zip = zipSync({
      'xl/workbook.xml': strToU8('<workbook/>'),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet><dimension ref="A1:XFD1048576"/><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>'),
    });
    expect(() => inspectWorkbookArchive(asArrayBuffer(zip))).toThrow('범위');
  });
});

