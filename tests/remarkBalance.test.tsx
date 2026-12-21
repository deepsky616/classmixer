import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { autoAssignStudents, generateClassrooms } from '../utils';
import { BALANCED_REMARK_CATEGORIES, EXCLUDED_CATEGORIES, hasCategory, isBalancedRemark, isCountedStudent } from '../assignmentPolicy';
import { StudentCategory, type Student } from '../types';
import { prepareAssignmentTask, applyAssignmentResult } from '../assignmentProtocol';
import { validateAssignment } from '../privacy';
import { ClassStatsPanel } from '../components/ClassStatsPanel';
import { supportQuotaStatus } from '../supportQuota';

const roster = (size: number): Student[] => Array.from({ length: size }, (_, i) => ({
  id: 'remark-' + i, name: '가상학생' + i, gender: i % 2 ? 'F' : 'M', level: (['A', 'B', 'C'] as const)[i % 3],
  category: StudentCategory.Normal, currentGrade: 3, currentClass: String(i % 4 + 1), currentNumber: Math.floor(i / 4) + 1, assignedClassId: null,
}));
const counts = (students: Student[], classes: ReturnType<typeof generateClassrooms>, predicate: (s: Student) => boolean) => classes.map(c => students.filter(s => s.assignedClassId === c.id && predicate(s)).length);
const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
const throughWorker = (students: Student[], classCount = 4): Student[] => {
  const classrooms = generateClassrooms(classCount);
  const task = prepareAssignmentTask(students, classrooms, 2);
  const result = autoAssignStudents(task.students, task.classrooms, task.reduction);
  return applyAssignmentResult(students, classrooms, { assignments: result.map(s => ({ studentId: s.id, assignedClassId: s.assignedClassId })) })!;
};

describe('remark distribution policy', () => {
  it('excludes transfers, deferrals, exemptions and retention from enrollment and remark totals', () => {
    expect(EXCLUDED_CATEGORIES).toEqual([StudentCategory.TransferOut, StudentCategory.Deferral, StudentCategory.Exemption, StudentCategory.Retention]);
    for (const category of EXCLUDED_CATEGORIES) {
      expect(isCountedStudent({ ...roster(1)[0], category })).toBe(false);
      expect(isBalancedRemark({ ...roster(1)[0], category })).toBe(false);
    }
    expect(isCountedStudent({ ...roster(1)[0], category: StudentCategory.Twin })).toBe(true);
    expect(isBalancedRemark({ ...roster(1)[0], category: StudentCategory.Twin })).toBe(false);
  });
  it('balances the total of mixed remarks even when each type has only one student', () => {
    const students = roster(80);
    BALANCED_REMARK_CATEGORIES.forEach((category, index) => { students[index].category = category; });
    const classes = generateClassrooms(4), result = autoAssignStudents(students, classes, 2);
    expect(spread(counts(result, classes, isBalancedRemark))).toBeLessThanOrEqual(1);
    for (const category of BALANCED_REMARK_CATEGORIES) expect(spread(counts(result, classes, s => s.category === category))).toBeLessThanOrEqual(1);
  });
  it.each([0, 2, 5])('balances total and per-category remarks while retaining effective load with reduction %s', reduction => {
    const students = roster(360);
    let index = 0;
    for (const [category, size] of [[StudentCategory.SpecialEd, 12], [StudentCategory.LearningDiff, 17], [StudentCategory.FamilyEnv, 13], [StudentCategory.PeerRel, 15], [StudentCategory.Adaptability, 10]] as const) {
      for (let i = 0; i < size; i++) students[index++].category = category;
    }
    const classes = generateClassrooms(4), result = autoAssignStudents(students, classes, reduction);
    expect(spread(counts(result, classes, isBalancedRemark))).toBeLessThanOrEqual(1);
    for (const category of BALANCED_REMARK_CATEGORIES) expect(spread(counts(result, classes, s => s.category === category))).toBeLessThanOrEqual(1);
    const loads = classes.map(c => result.filter(s => s.assignedClassId === c.id).reduce((total, s) => total + 1 + (s.category === StudentCategory.SpecialEd ? reduction : 0), 0));
    expect(spread(loads)).toBeLessThanOrEqual(1);
  });
  it('does not let excluded records influence active placements, including through the worker tokenization', () => {
    const students = roster(120);
    students.slice(0, 23).forEach((s, i) => { s.category = BALANCED_REMARK_CATEGORIES[i % BALANCED_REMARK_CATEGORIES.length]; });
    const excluded = roster(80).map((s, i) => ({ ...s, id: 'excluded-' + i, category: EXCLUDED_CATEGORIES[i % 4], name: students[i].name,
      currentClass: String(4 - i % 4), separationGroup: 'EXCLUDED', assignedClassId: 'class-1', placementLocked: true }));
    const mixed = excluded.flatMap((s, i) => [s, students[i]]).concat(students.slice(80));
    const base = throughWorker(students), result = throughWorker(mixed);
    const byId = new Map(result.map(s => [s.id, s]));
    expect(base.map(s => s.assignedClassId)).toEqual(students.map(s => byId.get(s.id)!.assignedClassId));
    expect(result).toHaveLength(200);
    expect(result.filter(s => !isCountedStudent(s)).every(s => s.assignedClassId === 'class-1')).toBe(true);
    expect(counts(result, generateClassrooms(4), isCountedStudent).reduce((a, b) => a + b)).toBe(120);
    expect(validateAssignment(result, generateClassrooms(4)).warnings).toEqual(validateAssignment(base, generateClassrooms(4)).warnings);
  });
  it('counts twins as ordinary students without using the twin label for balancing', () => {
    const students = roster(120);
    const withTwins = students.map((s, i) => i < 37 ? { ...s, category: StudentCategory.Twin } : s);
    expect(autoAssignStudents(withTwins, generateClassrooms(4)).map(s => s.assignedClassId)).toEqual(autoAssignStudents(students, generateClassrooms(4)).map(s => s.assignedClassId));
  });
  it('balances each applicable remark through the worker and counts each student only once in the total', () => {
    const students = roster(60);
    students.slice(0, 8).forEach((student, i) => {
      student.category = StudentCategory.Twin;
      student.additionalCategories = [StudentCategory.LearningDiff, i < 4 ? StudentCategory.SpecialEd : StudentCategory.FamilyEnv];
      if (i < 4) student.additionalCategories.push(StudentCategory.Athlete);
    });
    const classes = generateClassrooms(4);
    const result = throughWorker(students);
    expect(counts(result, classes, isBalancedRemark)).toEqual([2, 2, 2, 2]);
    expect(counts(result, classes, s => hasCategory(s, StudentCategory.LearningDiff))).toEqual([2, 2, 2, 2]);
    expect(counts(result, classes, s => hasCategory(s, StudentCategory.FamilyEnv))).toEqual([1, 1, 1, 1]);
    expect(counts(result, classes, s => hasCategory(s, StudentCategory.Athlete))).toEqual([1, 1, 1, 1]);
    expect(supportQuotaStatus(result, classes, 2).rows.map(row => row.effectiveCount)).toEqual([17, 17, 17, 17]);
  });
  it('balances athletes independently of support and other remark counts', () => {
    const students = roster(40);
    for (const [index, student] of students.entries()) {
      if (index < 12) student.category = StudentCategory.LearningDiff;
      if (index < 8) student.additionalCategories = [StudentCategory.Athlete];
    }
    const classes = generateClassrooms(4);
    const result = throughWorker(students);
    expect(counts(result, classes, s => hasCategory(s, StudentCategory.Athlete))).toEqual([2, 2, 2, 2]);
    expect(counts(result, classes, isBalancedRemark)).toEqual([3, 3, 3, 3]);
    expect(supportQuotaStatus(result, classes, 2).rows.map(row => row.effectiveCount)).toEqual([10, 10, 10, 10]);
  });
  it('reduces the actual quota for a secondary support remark and gives exclusions precedence in any order', () => {
    const students = roster(19);
    students[0].category = StudentCategory.Twin;
    students[0].additionalCategories = [StudentCategory.SpecialEd];
    students[18].category = StudentCategory.FamilyEnv;
    students[18].additionalCategories = [StudentCategory.SpecialEd, StudentCategory.TransferOut, StudentCategory.Twin];
    const result = throughWorker(students, 2);
    const classes = generateClassrooms(2);
    const quota = supportQuotaStatus(result, classes, 2);
    expect(quota.satisfied).toBe(true);
    expect(quota.rows.find(row => row.supportCount === 1)).toMatchObject({ actualCount: 8, effectiveCount: 10 });
    expect(quota.rows.find(row => row.supportCount === 0)).toMatchObject({ actualCount: 10, effectiveCount: 10 });
    expect(isCountedStudent(result[18])).toBe(false);
    expect(isBalancedRemark(result[18])).toBe(false);
    expect(validateAssignment(result, classes).warnings).toContainEqual(expect.stringContaining('분리그룹이 없는 쌍둥이'));
  });
  it('preserves fixed students and reports unavoidable remark imbalance', () => {
    const students = roster(80);
    students.slice(0, 7).forEach(s => {
      s.category = StudentCategory.Twin;
      s.additionalCategories = [StudentCategory.LearningDiff];
      s.placementLocked = true;
      s.assignedClassId = 'class-1';
    });
    const classes = generateClassrooms(4), result = autoAssignStudents(students, classes);
    expect(result.slice(0, 7).every(s => s.placementLocked && s.assignedClassId === 'class-1')).toBe(true);
    const warnings = validateAssignment(result, classes).warnings;
    expect(warnings.some(w => w.includes('비고 균등 배분 대상'))).toBe(true);
    expect(warnings.some(w => w.startsWith('학습부진:'))).toBe(true);
  });
  it('keeps excluded-only rosters as records with zero counted students and no remark imbalance', () => {
    const students = roster(20).map((s, i) => ({ ...s, category: EXCLUDED_CATEGORIES[i % 4] }));
    const classes = generateClassrooms(4), result = autoAssignStudents(students, classes);
    expect(result.every(s => s.assignedClassId)).toBe(true);
    expect(counts(result, classes, isCountedStudent)).toEqual([0, 0, 0, 0]);
    expect(validateAssignment(result, classes)).toEqual({ errors: [], warnings: [] });
  });
  it('shows actual enrollment, excluded records and balanced-remark targets separately', () => {
    const students = roster(7).map((s, i) => ({ ...s, category: [StudentCategory.Normal, StudentCategory.Twin, StudentCategory.LearningDiff, ...EXCLUDED_CATEGORIES][i] }));
    students[2].category = StudentCategory.Twin;
    students[2].additionalCategories = [StudentCategory.LearningDiff, StudentCategory.FamilyEnv];
    students[3].additionalCategories = [StudentCategory.LearningDiff, StudentCategory.SpecialEd];
    const visible = renderToStaticMarkup(<ClassStatsPanel students={students} privacyMode={false} />).replace(/<[^>]+>/g, '');
    expect(visible).toContain('재학생 3명');
    expect(visible).toContain('인원 제외 4명 · 비고 배분 대상 1명');
    expect(visible).toContain('학습부진:1');
    expect(visible).not.toContain('도움반:');
    const masked = renderToStaticMarkup(<ClassStatsPanel students={students} privacyMode />).replace(/<[^>]+>/g, '');
    expect(masked).toBe('재학생 3명');
  });
  it('balances a 3,000-student mixed roster across 30 classes', () => {
    const students = roster(3000);
    students.slice(0, 1500).forEach((s, i) => { s.category = BALANCED_REMARK_CATEGORIES[i % BALANCED_REMARK_CATEGORIES.length]; });
    const classes = generateClassrooms(30), result = autoAssignStudents(students, classes, 2);
    expect(result.every(s => s.assignedClassId)).toBe(true);
    expect(spread(counts(result, classes, isBalancedRemark))).toBeLessThanOrEqual(1);
    for (const category of BALANCED_REMARK_CATEGORIES) expect(spread(counts(result, classes, s => s.category === category))).toBeLessThanOrEqual(1);
  }, 15000);
});
