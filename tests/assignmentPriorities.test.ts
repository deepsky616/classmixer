import { describe, expect, it } from 'vitest';
import { autoAssignStudents, generateClassrooms } from '../utils';
import { StudentCategory, type Student } from '../types';
import { prepareAssignmentTask } from '../assignmentProtocol';
import { validateAssignment } from '../privacy';

const student = (i: number, override: Partial<Student> = {}): Student => ({ id: 'priority-' + i, name: '가상학생' + i,
  gender: 'M', level: 'B', category: StudentCategory.Normal, currentGrade: 3, currentClass: '1', currentNumber: i + 1,
  assignedClassId: null, ...override });
const fixed = (i: number, classNumber: number, override: Partial<Student> = {}) => student(i, { assignedClassId: 'class-' + classNumber, placementLocked: true, ...override });
const run = (students: Student[]) => autoAssignStudents(students, generateClassrooms(2), 2);

describe('user-defined assignment priorities', () => {
  it('prioritizes the support-adjusted class load above remark balance', () => {
    const students = [
      ...Array.from({ length: 5 }, (_, i) => fixed(i, 1)),
      fixed(5, 2, { category: StudentCategory.SpecialEd }),
      student(6, { category: StudentCategory.LearningDiff }),
    ];
    expect(run(students)[6].assignedClassId).toBe('class-2');
  });
  it('prioritizes remarks above male/female balance within an origin class', () => {
    const students = [
      ...Array.from({ length: 4 }, (_, i) => fixed(i, 1)),
      ...Array.from({ length: 4 }, (_, i) => fixed(i + 4, 2, { currentClass: '2', gender: 'F', category: i < 2 ? StudentCategory.LearningDiff : StudentCategory.Normal })),
      student(8, { category: StudentCategory.LearningDiff }),
    ];
    expect(run(students)[8].assignedClassId).toBe('class-1');
  });
  it('prioritizes origin-class male/female balance above origin-class A/B/C balance', () => {
    const students = [
      ...Array.from({ length: 4 }, (_, i) => fixed(i, 1, { gender: 'F', level: 'A' })),
      ...Array.from({ length: 4 }, (_, i) => fixed(i + 4, 2, { gender: 'M', level: 'B' })),
      student(8, { gender: 'M', level: 'A' }),
    ];
    expect(run(students)[8].assignedClassId).toBe('class-1');
  });
  it('balances A/B/C within each origin class before using overall A/B/C totals', () => {
    const students = [fixed(0, 1),
      ...Array.from({ length: 3 }, (_, i) => fixed(i + 1, 1, { currentClass: '2', level: 'A' })),
      fixed(4, 2, { level: 'A' }), fixed(5, 2, { gender: 'F', level: 'A' }),
      fixed(6, 2, { currentClass: '3' }), fixed(7, 2, { currentClass: '3' }),
      student(8, { level: 'A' }),
    ];
    expect(run(students)[8].assignedClassId).toBe('class-1');
  });
  it('distributes every origin class by gender and by A/B/C across the new classes', () => {
    const students = Array.from({ length: 144 }, (_, i) => student(i, { currentClass: String(Math.floor(i / 48) + 1), currentNumber: i % 48 + 1,
      gender: i % 48 < 24 ? 'M' : 'F', level: (['A', 'B', 'C'] as const)[Math.floor(i % 48 / 8) % 3] }));
    const classes = generateClassrooms(4), result = autoAssignStudents(students, classes);
    for (const origin of ['1', '2', '3']) {
      for (const gender of ['M', 'F']) {
        expect(classes.map(c => result.filter(s => s.assignedClassId === c.id && s.currentClass === origin && s.gender === gender).length)).toEqual([6, 6, 6, 6]);
      }
      for (const level of ['A', 'B', 'C']) {
        expect(classes.map(c => result.filter(s => s.assignedClassId === c.id && s.currentClass === origin && s.level === level).length)).toEqual([4, 4, 4, 4]);
      }
    }
  });
  it('keeps same-numbered origin classes from different grades separate in the worker', () => {
    const students = Array.from({ length: 24 }, (_, i) => student(i, { currentGrade: i < 12 ? 3 : 4, currentClass: '1',
      currentNumber: i % 12 + 1, gender: i % 12 < 6 ? 'M' : 'F', level: (['A', 'B', 'C'] as const)[i % 3] }));
    const classes = generateClassrooms(2), task = prepareAssignmentTask(students, classes, 2);
    expect(task.students[0].currentClass).not.toBe(task.students[12].currentClass);
    const result = autoAssignStudents(task.students, task.classrooms, task.reduction);
    for (const origin of [task.students[0].currentClass, task.students[12].currentClass]) {
      for (const gender of ['M', 'F']) expect(classes.map(c => result.filter(s => s.assignedClassId === c.id && s.currentClass === origin && s.gender === gender).length)).toEqual([3, 3]);
      for (const level of ['A', 'B', 'C']) expect(classes.map(c => result.filter(s => s.assignedClassId === c.id && s.currentClass === origin && s.level === level).length)).toEqual([2, 2]);
    }
  });
  it('reports an uneven origin class even when overall gender and level counts are equal', () => {
    const students = [...Array.from({ length: 4 }, (_, i) => fixed(i, 1)),
      ...Array.from({ length: 4 }, (_, i) => fixed(i + 4, 2, { currentClass: '2' }))];
    const warnings = validateAssignment(students, generateClassrooms(2)).warnings;
    expect(warnings.some(w => w.includes('3학년 1반 출신 남학생'))).toBe(true);
    expect(warnings.some(w => w.includes('3학년 2반 출신 B그룹'))).toBe(true);
  });
});
