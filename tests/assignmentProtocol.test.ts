import { describe, expect, it } from 'vitest';
import { applyAssignmentResult, prepareAssignmentTask } from '../assignmentProtocol';
import { autoAssignStudents, generateClassrooms } from '../utils';
import { StudentCategory, type Student } from '../types';
import { validateAssignment } from '../privacy';

const students: Student[] = [
  { id: 'one', name: '김가상', gender: 'M', level: 'A', category: StudentCategory.Normal, currentGrade: 3, currentClass: '17', currentNumber: 29, assignedClassId: null, separationGroup: 'PRIVATE_FAMILY' },
  { id: 'two', name: '이가상', gender: 'F', level: 'B', category: StudentCategory.Normal, currentGrade: 3, currentClass: '17', currentNumber: 30, assignedClassId: null },
  { id: 'three', name: '박예시', gender: 'F', level: 'C', category: StudentCategory.Normal, currentGrade: 3, currentClass: '18', currentNumber: 31, assignedClassId: null, separationGroup: 'PRIVATE_FAMILY' },
];
const classes = generateClassrooms(3);
const valid = { assignments: students.map((s, i) => ({ studentId: s.id, assignedClassId: classes[i].id })) };

describe('minimal worker input', () => {
  it('omits real names, original roster positions and group labels', () => {
    const task = prepareAssignmentTask(students, classes, 2);
    for (const value of students) {
      const item = task.students.find(s => s.id === value.id)!;
      expect(item.name).not.toBe(value.name);
      expect(item.currentClass).not.toBe(value.currentClass);
      expect(item.currentNumber).not.toBe(value.currentNumber);
      expect(item.currentGrade).toBe(0);
    }
    expect(JSON.stringify(task)).not.toContain('PRIVATE_FAMILY');
    expect(task.students[0].name).toBe(task.students[1].name);
    expect(task.students[0].currentClass).toBe(task.students[1].currentClass);
    expect(task.students[0].separationGroup).toBe(task.students[2].separationGroup);
  });
  it('preserves collision and separation semantics through the complete protocol', () => {
    const task = prepareAssignmentTask(students, classes, 2);
    const calculated = autoAssignStudents(task.students, task.classrooms, task.reduction);
    const result = applyAssignmentResult(students, classes, {
      assignments: calculated.map(s => ({ studentId: s.id, assignedClassId: s.assignedClassId })),
    })!;
    expect(result).not.toBeNull();
    expect(result[0].assignedClassId).not.toBe(result[1].assignedClassId);
    expect(result[0].assignedClassId).not.toBe(result[2].assignedClassId);
    expect(validateAssignment(result, classes)).toEqual({ errors: [], warnings: [] });
    expect(students.every(s => s.assignedClassId === null)).toBe(true);
  });
});

describe('worker result validation', () => {
  it('applies assignments while preserving all original student fields', () => {
    const result = applyAssignmentResult(students, classes, valid)!;
    expect(result).toHaveLength(students.length);
    for (let i = 0; i < result.length; i++) expect(result[i]).toEqual({ ...students[i], assignedClassId: classes[i].id });
  });
  it('cannot replace names or categories through extra response properties', () => {
    const forged = { assignments: valid.assignments.map(a => ({ ...a, name: '변조', category: StudentCategory.FamilyEnv })) };
    expect(applyAssignmentResult(students, classes, forged)).toEqual(applyAssignmentResult(students, classes, valid));
  });
  it.each([
    null, {}, { failed: true, ...valid }, { assignments: {} },
    { assignments: valid.assignments.slice(1) },
    { assignments: [valid.assignments[0], valid.assignments[0], valid.assignments[2]] },
    { assignments: [valid.assignments[0], valid.assignments[1], { studentId: 'unknown', assignedClassId: 'class-1' }] },
    { assignments: valid.assignments.map(a => ({ ...a, assignedClassId: 'unknown' })) },
    { assignments: valid.assignments.map(a => ({ ...a, assignedClassId: null })) },
    { students },
  ])('rejects malformed or incomplete results %j', payload => {
    expect(applyAssignmentResult(students, classes, payload)).toBeNull();
  });
  it('rejects duplicate source identifiers', () => {
    expect(applyAssignmentResult([students[0], students[0], students[2]], classes, valid)).toBeNull();
    expect(applyAssignmentResult(students, [classes[0], classes[0]], valid)).toBeNull();
  });
});

