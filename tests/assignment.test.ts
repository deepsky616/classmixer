import { describe, expect, it } from 'vitest';
import { autoAssignStudents, generateClassrooms } from '../utils';
import { StudentCategory, type Student } from '../types';
import { validateAssignment } from '../privacy';

function roster(size: number): Student[] {
  return Array.from({ length: size }, (_, i) => ({
    id: 'id-' + i, name: '가상학생' + i, gender: i % 2 ? 'F' : 'M',
    level: (['A', 'B', 'C'] as const)[i % 3], category: StudentCategory.Normal,
    currentGrade: 3, currentClass: String(i % 4 + 1), currentNumber: Math.floor(i / 4) + 1,
    assignedClassId: null,
  }));
}

describe('local optimizer', () => {
  it('assigns every student exactly once, preserves input and is deterministic', () => {
    const students = roster(120), original = JSON.stringify(students), classes = generateClassrooms(4);
    const result = autoAssignStudents(students, classes);
    expect(result).toEqual(autoAssignStudents(students, classes));
    expect(JSON.stringify(students)).toBe(original);
    expect(new Set(result.map(s => s.id)).size).toBe(120);
    expect(validateAssignment(result, classes)).toEqual({ errors: [], warnings: [] });
    expect(result.filter(s => s.assignedClassId === classes[0].id)).toHaveLength(30);
  });
  it('reduces actual class size for support needs while balancing effective load', () => {
    const students = roster(118);
    students[0].category = StudentCategory.SpecialEd;
    students[1].category = StudentCategory.SpecialEd;
    const classes = generateClassrooms(4), result = autoAssignStudents(students, classes, 2);
    const loads = classes.map(c => {
      const members = result.filter(s => s.assignedClassId === c.id);
      return members.length + members.filter(s => s.category === StudentCategory.SpecialEd).length * 2;
    });
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(2);
    const supportClasses = result.filter(s => s.category === StudentCategory.SpecialEd).map(s => s.assignedClassId);
    expect(new Set(supportClasses).size).toBe(2);
  });
  it('separates explicit pairs and same-given-name students when feasible', () => {
    const students = roster(60);
    students[0].name = '김테스트';
    students[1].name = '이테스트';
    students[0].separationGroup = 'T1';
    students[2].separationGroup = 'T1';
    const result = autoAssignStudents(students, generateClassrooms(3));
    expect(result[0].assignedClassId).not.toBe(result[1].assignedClassId);
    expect(result[0].assignedClassId).not.toBe(result[2].assignedClassId);
  });
  it('reports impossible separation constraints without losing students', () => {
    const students = roster(12).map(s => ({ ...s, separationGroup: 'too-many' }));
    const classes = generateClassrooms(2), result = autoAssignStudents(students, classes);
    expect(result).toHaveLength(12);
    const report = validateAssignment(result, classes);
    expect(report.errors).toEqual([]);
    expect(report.warnings.some(w => w.includes('분리그룹'))).toBe(true);
  });
  it('includes excluded students in records without counting them as active load', () => {
    const students = roster(42);
    students[40].category = StudentCategory.TransferOut;
    students[41].category = StudentCategory.Exemption;
    const classes = generateClassrooms(2), result = autoAssignStudents(students, classes);
    expect(result.filter(s => s.assignedClassId)).toHaveLength(42);
    const counts = classes.map(c => result.filter(s => s.assignedClassId === c.id && ![StudentCategory.TransferOut, StudentCategory.Exemption].includes(s.category)).length);
    expect(counts).toEqual([20, 20]);
  });
  it('handles 3,000 students and 30 classes', () => {
    const students = roster(3000), classes = generateClassrooms(30);
    const result = autoAssignStudents(students, classes);
    expect(result).toHaveLength(3000);
    expect(validateAssignment(result, classes).errors).toEqual([]);
  }, 15000);
});

