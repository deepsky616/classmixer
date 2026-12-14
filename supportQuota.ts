import { hasCategory, isCountedStudent } from './assignmentPolicy';
import { StudentCategory, type Classroom, type Student } from './types';

export type SupportQuotaCode = 'fixed-overflow' | 'support-capacity' | 'no-feasible-slot' | 'invalid-result';
export const supportQuotaMessage = (code: SupportQuotaCode): string => {
  if (code === 'fixed-overflow') return '0순위 인원 조건을 맞출 수 없습니다. 고정 학생의 지원 감축 반영 인원이 반별 정원을 초과합니다. 우선 배치 고정 또는 반 수·지원 감축 설정을 조정하세요. 기존 작업은 유지합니다.';
  if (code === 'support-capacity') return '0순위 인원 조건을 맞출 수 없습니다. 도움 학생 수·지원 감축·고정 배치와 현재 반 수로 반별 정원을 구성할 수 없습니다. 설정을 확인하세요. 기존 작업은 유지합니다.';
  if (code === 'no-feasible-slot') return '0순위 반별 정원 안에 배정할 수 없습니다. 고정 배치와 지원 감축 설정을 확인하세요. 기존 작업은 유지합니다.';
  return '0순위 인원 검증에 실패해 편성 결과를 적용하지 않았습니다. 기존 작업은 유지합니다.';
};
export const isSupportQuotaCode = (value: unknown): value is SupportQuotaCode => typeof value === 'string' && ['fixed-overflow', 'support-capacity', 'no-feasible-slot', 'invalid-result'].includes(value);
export class SupportQuotaError extends Error {
  constructor(public readonly code: SupportQuotaCode) { super(supportQuotaMessage(code)); this.name = 'SupportQuotaError'; }
}
export const normalizedReduction = (value: number): number => Math.max(0, Math.min(10, Math.floor(value) || 0));
export const countedWeight = (student: Student, reduction: number): number => isCountedStudent(student)
  ? 1 + (hasCategory(student, StudentCategory.SpecialEd) ? normalizedReduction(reduction) : 0) : 0;

export interface SupportQuotaBounds {
  minimum: number;
  maximum: number;
  remainder: number;
  total: number;
  supportWeight: number;
}
export function supportQuotaBounds(students: Student[], classCount: number, reduction: number): SupportQuotaBounds {
  const total = students.reduce((sum, student) => sum + countedWeight(student, reduction), 0);
  const minimum = classCount ? Math.floor(total / classCount) : 0;
  return { minimum, maximum: classCount ? Math.ceil(total / classCount) : 0,
    remainder: classCount ? total % classCount : 0, total, supportWeight: 1 + normalizedReduction(reduction) };
}

// Exact feasibility for the remaining weight-w support students, followed by
// weight-1 students. At most `remainder` classes may use the upper integer quota.
export function remainingSupportCapacity(loads: number[], quota: SupportQuotaBounds): number {
  let highClasses = 0, base = 0, gains = 0;
  for (const load of loads) {
    if (load < 0 || load > quota.maximum) return -1;
    if (load > quota.minimum) {
      highClasses++;
      base += Math.floor((quota.maximum - load) / quota.supportWeight);
    } else {
      const lowCapacity = Math.floor((quota.minimum - load) / quota.supportWeight);
      base += lowCapacity;
      if (Math.floor((quota.maximum - load) / quota.supportWeight) > lowCapacity) gains++;
    }
  }
  if (highClasses > quota.remainder) return -1;
  return base + Math.min(quota.remainder - highClasses, gains);
}

export function requireFeasibleSupportQuota(students: Student[], classrooms: Classroom[], reduction: number): SupportQuotaBounds {
  const quota = supportQuotaBounds(students, classrooms.length, reduction);
  const fixedLoads = classrooms.map(c => students.filter(s => s.placementLocked && s.assignedClassId === c.id).reduce((sum, s) => sum + countedWeight(s, reduction), 0));
  const capacity = remainingSupportCapacity(fixedLoads, quota);
  if (capacity < 0) throw new SupportQuotaError('fixed-overflow');
  const remaining = students.filter(s => !s.placementLocked && isCountedStudent(s) && hasCategory(s, StudentCategory.SpecialEd)).length;
  if (remaining > capacity) throw new SupportQuotaError('support-capacity');
  return quota;
}

export function supportQuotaStatus(students: Student[], classrooms: Classroom[], reduction: number) {
  const quota = supportQuotaBounds(students, classrooms.length, reduction);
  const ids = new Set(classrooms.map(c => c.id));
  const complete = students.filter(isCountedStudent).every(s => s.assignedClassId !== null && ids.has(s.assignedClassId));
  const rows = classrooms.map(c => {
    const members = students.filter(s => s.assignedClassId === c.id && isCountedStudent(s));
    const supportCount = members.filter(s => hasCategory(s, StudentCategory.SpecialEd)).length;
    return { classId: c.id, label: c.name, actualCount: members.length, supportCount,
      effectiveCount: members.length + supportCount * normalizedReduction(reduction) };
  });
  const satisfied = complete && rows.every(row => row.effectiveCount >= quota.minimum && row.effectiveCount <= quota.maximum);
  return { ...quota, complete, satisfied, rows };
}
