import { describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES, parseCSV, parseCSVRows, parseStudentCSV } from '../csv';
import { StudentCategory } from '../types';

const header = '현학년,현학급-현번호,이름,성별(남/여),그룹(A/B/C),비고,분리그룹\r\n';
describe('CSV import', () => {
  it('handles BOM, CRLF, escaped quotes and a comma in a quoted name', () => {
    const data = parseStudentCSV('\uFEFF' + header + '3,1-1,"가상,학생 ""가""",여,B,도움반,T1\r\n');
    expect(data[0]).toMatchObject({ name: '가상,학생 "가"', gender: 'F', category: StudentCategory.SpecialEd, separationGroup: 'T1' });
  });
  it('accepts the original six-column template', () => {
    expect(parseStudentCSV('현학년,현학급-현번호,이름,성별,그룹,비고\n3,1-1,가상학생,남,A,')[0].name).toBe('가상학생');
  });
  it('gives each import new random identifiers', () => {
    const text = header + '3,1-1,가상학생,남,A,,';
    expect(parseStudentCSV(text)[0].id).not.toBe(parseStudentCSV(text)[0].id);
  });
  it.each([
    '3,1-1,=SUM(1),남,A,,',
    '3,1-1,가상학생,알수없음,A,,',
    '3,1-1,가상학생,남,Z,,',
    '3,1-1,가상학생,남,A,개인상담 내용,',
    '3,1-1,,남,A,,',
    '3,1-1,가상학생,남,A,,실명이포함된그룹',
    '3,1-1,가상학생,남,A,',
    '3,1-1,"닫히지않은이름,남,A,,',
  ])('rejects malformed or excessive information without echoing the input', row => {
    expect(() => parseStudentCSV(header + row)).toThrow();
    try { parseStudentCSV(header + row); } catch (e) { expect((e as Error).message).not.toContain('개인상담 내용'); }
  });
  it('rejects duplicate original positions including leading-zero variants', () => {
    expect(() => parseStudentCSV(header + '3,1-1,가상가,남,A,,\n3,01-01,가상나,여,B,,')).toThrow('중복');
  });
  it('does not silently skip bad rows', () => {
    expect(() => parseStudentCSV(header + '3,1-1,가상가,남,A,,\n잘못된행')).toThrow('학생 2행');
  });
  it('parses quoted newlines but rejects controls inside identifier fields', () => {
    expect(parseCSVRows('"가\n나",다')).toEqual([['가\n나', '다']]);
    expect(() => parseStudentCSV(header + '3,1-1,"가\n나",남,A,,')).toThrow('문자');
  });
  it('limits file size before reading', async () => {
    const tooLarge = { size: MAX_FILE_BYTES + 1, text: () => { throw new Error('must not read'); } } as unknown as File;
    await expect(parseCSV(tooLarge)).rejects.toThrow('2MB');
  });
  it('rejects more than 3,000 students', () => {
    expect(() => parseStudentCSV(header + Array.from({ length: 3001 }, (_, i) => `3,1-${i + 1},가상${i},남,A,,`).join('\n'))).toThrow('3,000');
  });
});

