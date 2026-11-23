import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseStudentCSV, STUDENT_CSV_HEADER } from '../csv';
import { autoAssignStudents, generateClassrooms } from '../utils';
import { StudentCategory, type Student } from '../types';
import { applyAssignmentResult, prepareAssignmentTask } from '../assignmentProtocol';
import { lockedPlacementError, moveStudentManually, resetUnlockedPlacements, setPriorityPlacement } from '../placements';
import { validateAssignment } from '../privacy';
import { PriorityPlacementDialog } from '../components/PriorityPlacementDialog';

const header = [...STUDENT_CSV_HEADER, '분리그룹', '우선배치반'].join(',') + '\n';
const classrooms = generateClassrooms(4);
const roster = (size = 80): Student[] => Array.from({ length: size }, (_, i) => ({
  id: 'id-' + i, name: '가상학생' + i, gender: i % 2 ? 'F' : 'M', level: (['A', 'B', 'C'] as const)[i % 3],
  category: StudentCategory.Normal, currentGrade: 3, currentClass: String(i % 4 + 1),
  currentNumber: Math.floor(i / 4) + 1, assignedClassId: null,
}));

describe('separate grade / class / number CSV', () => {
  it('publishes the requested column order', () => {
    expect(STUDENT_CSV_HEADER.slice(0, 4)).toEqual(['학년', '학급', '번호', '이름']);
  });
  it('imports the new format including optional fixed placement', () => {
    const [student] = parseStudentCSV(header + '3,02,015,가상학생,남,A,,T1,나반');
    expect(student).toMatchObject({ currentGrade: 3, currentClass: '2', currentNumber: 15, assignedClassId: 'class-2', placementLocked: true });
  });
  it('accepts a six-column format without optional information', () => {
    const [student] = parseStudentCSV('학년,학급,번호,이름,성별,그룹\n3,1,2,가상학생,여,B');
    expect(student).toMatchObject({ currentGrade: 3, currentClass: '1', currentNumber: 2, assignedClassId: null });
    expect(student.placementLocked).toBeUndefined();
  });
  it('accepts 현학년 / 현학급 / 현번호 labels', () => {
    expect(parseStudentCSV('현학년,현학급,현번호,이름,성별,그룹\n3,1,2,가상학생,여,B')).toHaveLength(1);
  });
  it.each(['1', '01', '1반', '가', '가반', '30반'])('accepts priority class %s', priority => {
    const [student] = parseStudentCSV(header + '3,1,2,가상학생,여,B,,,' + priority);
    expect(student.placementLocked).toBe(true);
    expect(student.assignedClassId).toBe(priority === '30반' ? 'class-30' : 'class-1');
  });
  it('supports priority placement in a legacy combined format too', () => {
    const [student] = parseStudentCSV('현학년,현학급-현번호,이름,성별,그룹,비고,분리그룹,우선배치반\n3,1-2,가상학생,여,B,,,2');
    expect(student).toMatchObject({ assignedClassId: 'class-2', placementLocked: true, currentNumber: 2 });
  });
  it.each([
    '3,0,1,가상학생,남,A,,,',
    '3,100,1,가상학생,남,A,,,',
    '3,1,0,가상학생,남,A,,,',
    '3,1,1-2,가상학생,남,A,,,',
    '3,1,1,가상학생,남,A,,,31',
    '3,1,1,가상학생,남,A,,,=1',
  ])('rejects invalid split values or destination without accepting a partial roster', row => {
    expect(() => parseStudentCSV(header + row)).toThrow();
  });
  it('detects duplicates after normalizing separate numeric columns', () => {
    expect(() => parseStudentCSV(header + '3,1,1,가상가,남,A,,,\n3,01,001,가상나,여,B,,,')).toThrow('중복');
  });
});

describe('fixed placements', () => {
  it('keeps manual moves unlocked and requires explicit settings to fix a placement', () => {
    const placed = moveStudentManually(roster(3), 'id-0', 'class-2', classrooms);
    expect(placed[0]).toMatchObject({ assignedClassId: 'class-2', placementLocked: false });
    expect(moveStudentManually(placed, 'id-0', 'class-3', classrooms)[0]).toMatchObject({ assignedClassId: 'class-3', placementLocked: false });
    const fixed = setPriorityPlacement(placed, 'id-0', 'class-2', classrooms);
    expect(moveStudentManually(fixed, 'id-0', 'class-3', classrooms)[0].assignedClassId).toBe('class-2');
    const unlocked = setPriorityPlacement(fixed, 'id-0', null, classrooms);
    expect(moveStudentManually(unlocked, 'id-0', null, classrooms)[0]).toMatchObject({ assignedClassId: null, placementLocked: false });
  });
  it('preserves all fixed students and balances remaining students around their load', () => {
    const students = roster();
    for (let i = 0; i < 8; i++) { students[i].assignedClassId = 'class-1'; students[i].placementLocked = true; }
    students[0].category = StudentCategory.SpecialEd;
    const snapshot = JSON.stringify(students);
    const assigned = autoAssignStudents(students, classrooms, 2);
    expect(JSON.stringify(students)).toBe(snapshot);
    for (let i = 0; i < 8; i++) expect(assigned[i]).toMatchObject({ assignedClassId: 'class-1', placementLocked: true });
    const loads = classrooms.map(cls => {
      const members = assigned.filter(s => s.assignedClassId === cls.id);
      return members.length + 2 * members.filter(s => s.category === StudentCategory.SpecialEd).length;
    });
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(2);
    expect(validateAssignment(assigned, classrooms).errors).toEqual([]);
    const second = autoAssignStudents(assigned, classrooms, 2);
    expect(second.slice(0, 8).map(s => s.assignedClassId)).toEqual(Array(8).fill('class-1'));
  });
  it('never changes fixed students even when all students are fixed or conditions conflict', () => {
    const students = roster(6).map(s => ({ ...s, assignedClassId: 'class-1', placementLocked: true, separationGroup: 'T1' }));
    const assigned = autoAssignStudents(students, classrooms);
    expect(assigned).toEqual(students);
    expect(validateAssignment(assigned, classrooms).warnings.some(w => w.includes('우선 배치끼리'))).toBe(true);
  });
  it('preserves excessive fixed load and warns instead of silently overriding it', () => {
    const students = roster(40).map((s, i) => i < 30 ? { ...s, assignedClassId: 'class-1', placementLocked: true } : s);
    const assigned = autoAssignStudents(students, classrooms);
    expect(assigned.filter(s => s.placementLocked && s.assignedClassId === 'class-1')).toHaveLength(30);
    expect(validateAssignment(assigned, classrooms).warnings.some(w => w.includes('인원 차이'))).toBe(true);
  });
  it('refuses fixed destinations that are missing rather than clearing them', () => {
    const invalid = [{ ...roster(1)[0], placementLocked: true, assignedClassId: 'class-5' }];
    expect(lockedPlacementError(invalid, classrooms)).not.toBeNull();
    expect(() => autoAssignStudents(invalid, classrooms)).toThrow();
    expect(() => autoAssignStudents(invalid, [])).toThrow();
    expect(lockedPlacementError([{ ...invalid[0], assignedClassId: null }], classrooms)).not.toBeNull();
  });
  it('keeps fixed destinations through the identifier-minimized worker protocol', () => {
    const students = roster(12).map((s, i) => i < 2 ? { ...s, assignedClassId: 'class-3', placementLocked: true } : s);
    const task = prepareAssignmentTask(students, classrooms, 2);
    expect(task.students[0]).toMatchObject({ placementLocked: true, assignedClassId: 'class-3' });
    expect(task.students[2].assignedClassId).toBeNull();
    const calculated = autoAssignStudents(task.students, task.classrooms, task.reduction);
    const result = applyAssignmentResult(students, classrooms, { assignments: calculated.map(s => ({ studentId: s.id, assignedClassId: s.assignedClassId })) })!;
    expect(result.slice(0, 2).map(s => s.assignedClassId)).toEqual(['class-3', 'class-3']);
    const forged = { assignments: result.map(s => ({ studentId: s.id, assignedClassId: s.id === students[0].id ? 'class-1' : s.assignedClassId })) };
    expect(applyAssignmentResult(students, classrooms, forged)).toBeNull();
  });
  it('preserves fixed assignments when class configuration resets others', () => {
    let students = setPriorityPlacement(roster(3), 'id-0', 'class-2', classrooms);
    students[1].assignedClassId = 'class-1';
    students = resetUnlockedPlacements(students);
    expect(students[0]).toMatchObject({ assignedClassId: 'class-2', placementLocked: true });
    expect(students[1].assignedClassId).toBeNull();
    const unlocked = setPriorityPlacement(students, 'id-0', null, classrooms);
    expect(unlocked[0]).toMatchObject({ assignedClassId: 'class-2', placementLocked: false });
    expect(resetUnlockedPlacements(unlocked)[0].assignedClassId).toBeNull();
    expect(() => setPriorityPlacement(students, 'id-0', 'unknown', classrooms)).toThrow();
  });
});

describe('priority screen privacy', () => {
  it('omits real names and original roster details while masking', () => {
    const student = { ...roster(1)[0], name: '가상개인정보', currentClass: '17', currentNumber: 83, separationGroup: 'PRIVATE_GROUP' };
    const html = renderToStaticMarkup(<PriorityPlacementDialog students={[student]} classrooms={classrooms} privacyMode onClose={() => {}} onReveal={() => {}} onPlace={() => {}} onClearLocks={() => {}} />);
    for (const field of [student.name, 'PRIVATE_GROUP', '>17<', '>83<']) expect(html).not.toContain(field);
    expect(html).toContain('이름으로 찾기');
  });
  it('shows grade, class and number as separate fields after explicit reveal', () => {
    const student = { ...roster(1)[0], name: '가상개인정보', currentClass: '17', currentNumber: 83 };
    const html = renderToStaticMarkup(<PriorityPlacementDialog students={[student]} classrooms={classrooms} privacyMode={false} onClose={() => {}} onReveal={() => {}} onPlace={() => {}} onClearLocks={() => {}} />);
    expect(html).toContain(student.name);
    expect(html).toMatch(/>학년</);
    expect(html).toMatch(/>학급</);
    expect(html).toMatch(/>번호</);
    expect(html).toContain('>17<');
    expect(html).toContain('>83<');
  });
});

