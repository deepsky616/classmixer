import { describe, expect, it } from 'vitest';
import { autoAssignStudents, generateClassrooms } from '../utils';
import { StudentCategory, type Student } from '../types';
import { requireFeasibleSupportQuota, supportQuotaStatus, SupportQuotaError, isSupportQuotaCode } from '../supportQuota';
import { applyAssignmentResult, prepareAssignmentTask } from '../assignmentProtocol';
import { validateAssignment } from '../privacy';

const roster = (size: number, supports = 0): Student[] => Array.from({ length: size }, (_, i) => ({
  id: 'quota-' + i, name: '가상학생' + i, gender: i % 2 ? 'M' : 'F', level: (['A', 'B', 'C'] as const)[i % 3],
  category: i < supports ? StudentCategory.SpecialEd : StudentCategory.Normal, currentGrade: 3,
  currentClass: String(i % 4 + 1), currentNumber: Math.floor(i / 4) + 1, assignedClassId: null,
}));

// Independent exhaustive reference: enumerate actual support/ordinary student
// counts in each class, respecting fixed students and the integer total quota.
function feasibleByEnumeration(students: Student[], classCount: number, reduction: number): boolean {
  const support = students.filter(s => s.category === StudentCategory.SpecialEd).length;
  const total = students.length + support * reduction;
  const low = Math.floor(total / classCount), high = Math.ceil(total / classCount);
  const fixed = Array.from({ length: classCount }, (_, i) => students.filter(s => s.placementLocked && s.assignedClassId === 'class-' + (i + 1)));
  const memo = new Map<string, boolean>();
  const search = (index: number, remainingSupport: number, remainingOrdinary: number): boolean => {
    if (index === classCount) return remainingSupport === 0 && remainingOrdinary === 0;
    const key = [index, remainingSupport, remainingOrdinary].join(':');
    if (memo.has(key)) return memo.get(key)!;
    const minSupport = fixed[index].filter(s => s.category === StudentCategory.SpecialEd).length;
    const minOrdinary = fixed[index].length - minSupport;
    for (let h = minSupport; h <= remainingSupport; h++) for (let n = minOrdinary; n <= remainingOrdinary; n++) {
      const load = h * (1 + reduction) + n;
      if (load >= low && load <= high && search(index + 1, remainingSupport - h, remainingOrdinary - n)) { memo.set(key, true); return true; }
    }
    memo.set(key, false); return false;
  };
  return search(0, support, students.length - support);
}

describe('mandatory priority-zero support quota', () => {
  it('reduces the actual class size by exactly two for one support student', () => {
    const classes = generateClassrooms(4), students = roster(118, 1);
    const result = autoAssignStudents(students, classes, 2);
    const status = supportQuotaStatus(result, classes, 2);
    expect(status.satisfied).toBe(true);
    expect(status.rows.map(row => row.effectiveCount)).toEqual([30, 30, 30, 30]);
    expect(status.rows.find(row => row.supportCount === 1)!.actualCount).toBe(28);
    expect(status.rows.filter(row => row.supportCount === 0).map(row => row.actualCount)).toEqual([30, 30, 30]);
  });
  it('accumulates the reduction when two support students are fixed in one class', () => {
    const students = roster(116, 2);
    students[0].placementLocked = students[1].placementLocked = true;
    students[0].assignedClassId = students[1].assignedClassId = 'class-1';
    const classes = generateClassrooms(4), result = autoAssignStudents(students, classes, 2);
    const status = supportQuotaStatus(result, classes, 2);
    expect(status.rows[0]).toMatchObject({ actualCount: 26, supportCount: 2, effectiveCount: 30 });
    expect(status.rows.slice(1).map(row => row.actualCount)).toEqual([30, 30, 30]);
    expect(result.slice(0, 2).every(s => s.assignedClassId === 'class-1' && s.placementLocked)).toBe(true);
  });
  it.each([0, 1, 4, 10])('matches the exact actual class reduction for support setting %s', reduction => {
    const classes = generateClassrooms(4), result = autoAssignStudents(roster(120 - reduction, 1), classes, reduction);
    const status = supportQuotaStatus(result, classes, reduction);
    expect(status.rows.map(row => row.effectiveCount)).toEqual([30, 30, 30, 30]);
    expect(status.rows.find(row => row.supportCount === 1)!.actualCount).toBe(30 - reduction);
  });
  it('permits only the exact number of one-student remainders', () => {
    const classes = generateClassrooms(4), result = autoAssignStudents(roster(119, 1), classes, 2);
    const status = supportQuotaStatus(result, classes, 2);
    expect(status).toMatchObject({ minimum: 30, maximum: 31, remainder: 1, satisfied: true });
    expect(status.rows.map(row => row.effectiveCount).sort()).toEqual([30, 30, 30, 31]);
  });
  it('can use the rounding allowance to improve remark balance without breaking the quota', () => {
    const students = roster(8, 1).map(s => ({ ...s, gender: 'M' as const, level: 'B' as const, currentClass: '1' }));
    for (const i of [1, 2, 3, 4, 5]) {
      students[i].placementLocked = true;
      students[i].assignedClassId = i <= 2 ? 'class-1' : 'class-2';
      if (i <= 2) students[i].category = StudentCategory.LearningDiff;
    }
    const classes = generateClassrooms(2), result = autoAssignStudents(students, classes, 1);
    expect(result[0].assignedClassId).toBe('class-2');
    expect(supportQuotaStatus(result, classes, 1)).toMatchObject({ satisfied: true, minimum: 4, maximum: 5 });
  });
  it('applies quota-compliant results even when fixed placements leave differences in all three other criteria', () => {
    const students = roster(10, 1).map(s => ({ ...s, gender: 'M' as const, level: 'B' as const, currentClass: '1' }));
    students[0] = { ...students[0], assignedClassId: 'class-1', placementLocked: true };
    for (const i of [2, 3, 4, 5]) {
      students[i] = { ...students[i], category: StudentCategory.LearningDiff, assignedClassId: 'class-2', placementLocked: true };
    }
    const classes = generateClassrooms(3), task = prepareAssignmentTask(students, classes, 2);
    const assigned = autoAssignStudents(task.students, task.classrooms, task.reduction);
    const payload = { assignments: assigned.map(s => ({ studentId: s.id, assignedClassId: s.assignedClassId })) };
    const result = applyAssignmentResult(students, classes, payload, 2);
    expect(result).not.toBeNull();
    expect(supportQuotaStatus(result!, classes, 2).rows.map(row => row.effectiveCount)).toEqual([4, 4, 4]);
    const { errors, warnings } = validateAssignment(result!, classes, 2);
    expect(errors).toEqual([]);
    expect(warnings).toEqual(expect.arrayContaining([
      expect.stringContaining('비고 균등 배분'),
      expect.stringContaining('출신 남학생'),
      expect.stringContaining('출신 B그룹'),
    ]));
  });
  it('reserves a necessary upper-quota slot for a support student before placing ordinary students', () => {
    const students = roster(5, 1);
    students[1].assignedClassId = 'class-1'; students[1].placementLocked = true;
    const classes = generateClassrooms(3), result = autoAssignStudents(students, classes, 2);
    const status = supportQuotaStatus(result, classes, 2);
    expect(status.rows.map(row => row.effectiveCount).sort()).toEqual([2, 2, 3]);
    expect(status.rows.find(row => row.supportCount === 1)!.effectiveCount).toBe(3);
  });
  it('fails without modifying the roster when the support weight cannot fit the quota', () => {
    const students = roster(2, 1), original = structuredClone(students);
    expect(() => autoAssignStudents(students, generateClassrooms(4), 4)).toThrow(SupportQuotaError);
    expect(students).toEqual(original);
  });
  it('fails when too many fixed classes consume the rounding remainder even if each fits the upper quota', () => {
    const students = roster(7);
    students.slice(0, 6).forEach((s, i) => { s.placementLocked = true; s.assignedClassId = i < 3 ? 'class-1' : 'class-2'; });
    const original = structuredClone(students);
    expect(() => autoAssignStudents(students, generateClassrooms(3))).toThrow('0순위');
    expect(students).toEqual(original);
  });
  it('independently rejects a correctly shaped worker result that violates the quota', () => {
    const students = roster(6), classes = generateClassrooms(2);
    expect(applyAssignmentResult(students, classes, { assignments: students.map(s => ({ studentId: s.id, assignedClassId: 'class-1' })) }, 2)).toBeNull();
  });
  it('validates using the actual configured reduction across the complete worker protocol', () => {
    const students = roster(116, 2), classes = generateClassrooms(4);
    const task = prepareAssignmentTask(students, classes, 4);
    const assigned = autoAssignStudents(task.students, task.classrooms, task.reduction);
    const payload = { assignments: assigned.map(s => ({ studentId: s.id, assignedClassId: s.assignedClassId })) };
    expect(applyAssignmentResult(students, classes, payload, 4)).not.toBeNull();
    expect(applyAssignmentResult(students, classes, payload, 2)).toBeNull();
  });
  it('treats a manual quota violation as an error, not an optional imbalance warning', () => {
    const classes = generateClassrooms(2), students = roster(6).map((s, i) => ({ ...s, assignedClassId: i < 4 ? 'class-1' : 'class-2' }));
    expect(validateAssignment(students, classes).errors.some(error => error.startsWith('0순위'))).toBe(true);
    expect(supportQuotaStatus(students, classes, 2).satisfied).toBe(false);
  });
  it('distinguishes unassigned counted students from excluded roster records in diagnostics', () => {
    const students = roster(5).map((s, i) => ({ ...s, category: [StudentCategory.Normal, StudentCategory.TransferOut, StudentCategory.Deferral, StudentCategory.Exemption, StudentCategory.Retention][i] }));
    const errors = validateAssignment(students, generateClassrooms(2)).errors;
    expect(errors).toContain('미배정 명단 5명(재학생 1명 · 인원 제외 4명)이 있습니다.');
    expect(errors.some(error => error.includes('미배정 학생 5명'))).toBe(false);
  });
  it('matches independently enumerated feasible quotas on small rosters and always constructs a valid result', () => {
    let checked = 0;
    for (let size = 0; size <= 9; size++) for (let supports = 0; supports <= size; supports++) {
      for (let classCount = 2; classCount <= 4; classCount++) for (let reduction = 0; reduction <= 3; reduction++) {
        for (const withFixed of [false, true]) {
          const students = roster(size, supports), classes = generateClassrooms(classCount);
          if (withFixed) students.forEach((s, i) => { if (i % 3 === 0) { s.placementLocked = true; s.assignedClassId = 'class-' + (i % classCount + 1); } });
          const expected = feasibleByEnumeration(students, classCount, reduction);
          let possible = true;
          try { requireFeasibleSupportQuota(students, classes, reduction); } catch (error) { if (!(error instanceof SupportQuotaError)) throw error; possible = false; }
          expect(possible, JSON.stringify({ size, supports, classCount, reduction, withFixed })).toBe(expected);
          if (expected) {
            const result = autoAssignStudents(students, classes, reduction);
            expect(supportQuotaStatus(result, classes, reduction).satisfied).toBe(true);
            expect(result.filter(s => s.placementLocked).every(s => s.assignedClassId === students.find(original => original.id === s.id)!.assignedClassId)).toBe(true);
          }
          checked++;
        }
      }
    }
    expect(checked).toBe(1320);
  }, 15000);
  it('accepts only predefined safe failure codes from the worker', () => {
    expect(isSupportQuotaCode('fixed-overflow')).toBe(true);
    expect(isSupportQuotaCode('student-private-name')).toBe(false);
    expect(isSupportQuotaCode({ toString: 'unsafe' })).toBe(false);
  });
});
