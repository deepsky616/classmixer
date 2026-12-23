import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StudentCategory, type Student } from '../types';
import { buildResultCSV, clearLegacyCredentials, csvCell, studentCode, validateAssignment } from '../privacy';
import { StudentCard } from '../components/StudentCard';
import { ClassColumn } from '../components/ClassColumn';
import { ClassStatsPanel } from '../components/ClassStatsPanel';
import App from '../App';

const student: Student = {
  id: 'fixture-unique-id', name: '가상학생비밀', gender: 'F', level: 'C',
  category: StudentCategory.FamilyEnv, currentGrade: 3, currentClass: '17',
  currentNumber: 23, assignedClassId: 'class-1', separationGroup: 'PRIVATE_GROUP',
};
const classes = [{ id: 'class-1', name: '가반' }, { id: 'class-2', name: '나반' }];
afterEach(() => vi.unstubAllGlobals());

describe('credential migration', () => {
  it('deletes legacy keys in both stores without reading their values', () => {
    const getItem = vi.fn(() => { throw new Error('credential must not be read'); });
    const localRemove = vi.fn(), sessionRemove = vi.fn();
    vi.stubGlobal('window', { localStorage: { getItem, removeItem: localRemove }, sessionStorage: { getItem, removeItem: sessionRemove } });
    expect(clearLegacyCredentials()).toBe(true);
    expect(getItem).not.toHaveBeenCalled();
    expect(localRemove.mock.calls).toEqual([['gemini_api_key'], ['gemini_model']]);
    expect(sessionRemove.mock.calls).toEqual([['gemini_api_key'], ['gemini_model']]);
  });
  it('reports blocked storage while still attempting remaining deletions', () => {
    const remove = vi.fn();
    vi.stubGlobal('window', { get localStorage() { throw new Error('blocked'); }, sessionStorage: { removeItem: remove } });
    expect(clearLegacyCredentials()).toBe(false);
    expect(remove).toHaveBeenCalledTimes(2);
  });
});

describe('screen disclosure', () => {
  it('provides one Excel save control and one combined file import control', () => {
    const html = renderToStaticMarkup(<App />);
    expect(html.match(/저장·다운로드<\/button>/g)).toHaveLength(1);
    expect(html.match(/파일 불러오기<\/button>/g)).toHaveLength(1);
    expect(html).not.toContain('결과 다운로드');
    expect(html).not.toContain('작업 저장(.xlsx)');
    expect(html).not.toContain('작업 불러오기');
  });
  it('starts with privacy masking turned off as requested', () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toContain('개인정보 가림 꺼짐');
    expect(html).not.toContain('개인정보 가림 켜짐');
  });
  it('omits names, categories, origin numbers, hints and category styling in masked cards', () => {
    const html = renderToStaticMarkup(<StudentCard student={student} duplicateColorIndex={0} />);
    expect(html).toContain(studentCode(student));
    for (const forbidden of [student.name, '가정환경', '17-23', 'PRIVATE_GROUP', 'bg-lime', 'border-red', 'data-private-detail']) expect(html).not.toContain(forbidden);
  });
  it('omits detailed aggregates in masked columns', () => {
    const html = renderToStaticMarkup(<ClassColumn classroom={classes[0]} students={[student]} highlightDuplicates />);
    for (const forbidden of [student.name, '가정환경', '17-23', '이전 반별 현황', 'C그룹']) expect(html).not.toContain(forbidden);
    expect(html).toContain('재학생 1명');
  });
  it('renders details only when explicitly unmasked', () => {
    expect(renderToStaticMarkup(<StudentCard student={student} privacyMode={false} />)).toContain(student.name);
    const stats = renderToStaticMarkup(<ClassStatsPanel students={[student]} privacyMode={false} />);
    expect(stats).toContain('가정환경');
  });
  it('uses promotion order for visible roll numbers but keeps masked views in code order', () => {
    const roster = [
      { ...student, id: 'a', name: '가예시', additionalCategories: [StudentCategory.TransferOut] },
      { ...student, id: 'b', name: '하예시', currentNumber: 24 },
      { ...student, id: 'c', name: '나예시', currentNumber: 25, additionalCategories: [StudentCategory.Retention] },
    ];
    const column = (masked: boolean) => renderToStaticMarkup(
      <ClassColumn classroom={classes[0]} students={roster} highlightDuplicates privacyMode={masked} />,
    );
    expect(column(false)).toMatch(/1\. 하예시.*2\. 가예시.*나예시/s);
    expect(column(false)).not.toContain('. 나예시');
    expect(column(true)).toMatch(/학생-a.*학생-b/s);
    expect(buildResultCSV(roster, classes, 'internal')).toContain('"1","하예시"\r\n"4","가반","2","가예시"');
    expect(buildResultCSV(roster, classes, 'code')).toMatch(/학생-a.*학생-b/s);
    expect(buildResultCSV(roster, classes, 'internal')).not.toContain('나예시');
  });
});

describe('export minimization and safety', () => {
  it('code export contains no name, demographic, origin, group or category', () => {
    const csv = buildResultCSV([student], classes, 'code');
    expect(csv).toContain(studentCode(student));
    expect(csv).toContain('가반');
    for (const forbidden of [student.name, '性別', '性别', '성별', '가정환경', 'FAMILY_ENV', 'PRIVATE_GROUP', '17-23', '진급번호']) expect(csv).not.toContain(forbidden);
  });
  it('internal export includes only the promised fields', () => {
    const csv = buildResultCSV([student], classes, 'internal');
    expect(csv).toContain(student.name);
    expect(csv.split('\r\n')[0]).toContain('"진급학년","진급반","진급번호","이름"');
    for (const forbidden of ['성별', 'FAMILY_ENV', 'PRIVATE_GROUP', '17-23']) expect(csv).not.toContain(forbidden);
  });
  it.each(['=1+1', '+SUM(1)', '-1+2', '@SUM(1)', '  =1', '＝1', '\t=1'])('neutralizes formula-like output %j', value => {
    expect(csvCell(value).startsWith('"\'')).toBe(true);
  });
  it('quotes delimiters, quotes and newlines correctly', () => {
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
  });
});

describe('assignment validation', () => {
  it('rejects duplicate IDs, missing assignments and unknown classes without student data in messages', () => {
    const report = validateAssignment([student, { ...student, assignedClassId: 'unknown' }, { ...student, id: 'another', assignedClassId: null }], classes);
    expect(report.errors).toHaveLength(3);
    expect(JSON.stringify(report)).not.toContain(student.name);
  });
  it('reports infeasible name and separation constraints', () => {
    const report = validateAssignment([student, { ...student, id: 'second' }], classes);
    expect(report.warnings.some(w => w.includes('같은 이름'))).toBe(true);
    expect(report.warnings.some(w => w.includes('분리그룹'))).toBe(true);
  });
});

