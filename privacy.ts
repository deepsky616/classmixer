import type { Classroom, Student } from './types';
import { CATEGORY_CONFIG } from './constants';
import { BALANCED_REMARK_CATEGORIES, comparePromotionOrder, compareStudentNames, hasCategory, isBalancedRemark, isCountedStudent, isRetainedStudent, originClassKey } from './assignmentPolicy';
import { StudentCategory } from './types';
import { lockedPlacementError } from './placements';
import { supportQuotaStatus } from './supportQuota';

export const LEGACY_STORAGE_KEYS = ['gemini_api_key', 'gemini_model'] as const;

// Never read a legacy credential into application memory.
export function clearLegacyCredentials(): boolean {
  let cleared = true;
  for (const kind of ['localStorage', 'sessionStorage'] as const) {
    for (const key of LEGACY_STORAGE_KEYS) {
      try { window[kind].removeItem(key); } catch { cleared = false; }
    }
  }
  return cleared;
}

export function studentCode(student: Pick<Student, 'id'>): string {
  return `학생-${student.id}`;
}

export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  // Defense in depth; imported identifier fields also reject formula prefixes.
  if (/^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(text) || /^[\t\r\n]/u.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function buildResultCSV(students: Student[], classrooms: Classroom[], mode: 'code' | 'internal'): string {
  const rows: unknown[][] = mode === 'code'
    ? [['학생코드', '진급학년', '진급반']]
    : [['진급학년', '진급반', '진급번호', '이름']];
  for (const classroom of [...classrooms, { id: null, name: '미배정' }]) {
    const members = students.filter(s => s.assignedClassId === classroom.id && !isRetainedStudent(s));
    if (mode === 'code') members.sort((a, b) => a.id.localeCompare(b.id));
    else members.sort(classroom.id ? comparePromotionOrder : compareStudentNames);
    members.forEach((student, index) => {
      rows.push(mode === 'code'
        ? [studentCode(student), student.currentGrade + 1, classroom.name]
        : [student.currentGrade + 1, classroom.name, classroom.id ? index + 1 : '', student.name]);
    });
  }
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function validateAssignment(students: Student[], classrooms: Classroom[], reduction = 2) {
  const ids = new Set(students.map(s => s.id));
  const classIds = new Set(classrooms.map(c => c.id));
  const errors: string[] = [];
  const warnings: string[] = [];
  const lockedError = lockedPlacementError(students, classrooms);
  if (lockedError) errors.push(lockedError);
  if (ids.size !== students.length) errors.push('중복 학생 ID가 있습니다. 명단을 다시 불러오세요.');
  const unassigned = students.filter(s => !s.assignedClassId).length;
  const invalid = students.filter(s => s.assignedClassId && !classIds.has(s.assignedClassId)).length;
  if (unassigned) {
    const countedUnassigned = students.filter(s => !s.assignedClassId && isCountedStudent(s)).length;
    errors.push(`미배정 명단 ${unassigned}명(재학생 ${countedUnassigned}명 · 인원 제외 ${unassigned - countedUnassigned}명)이 있습니다.`);
  }
  if (invalid) errors.push(`존재하지 않는 반에 배정된 학생 ${invalid}명이 있습니다.`);
  const quota = supportQuotaStatus(students, classrooms, reduction);
  if (quota.complete && !quota.satisfied) errors.push(`0순위 인원 조건 위반: 지원 감축 반영 인원을 반별 ${quota.minimum === quota.maximum ? quota.minimum : `${quota.minimum}~${quota.maximum}`}명으로 맞춰야 합니다. 현재 ${quota.rows.map(row => `${row.label} ${row.effectiveCount}명`).join(', ')}입니다.`);
  const genders = { M: [] as number[], F: [] as number[] };
  const levels = { A: [] as number[], B: [] as number[], C: [] as number[] };
  const remarkTotals: number[] = [];
  const remarkCategories = new Map(BALANCED_REMARK_CATEGORIES.map(category => [category, [] as number[]]));
  const origins = new Map(students.filter(isCountedStudent).map(s => [originClassKey(s), `${s.currentGrade}학년 ${s.currentClass}반`]));
  const originGenders = new Map<string, number[]>();
  const originLevels = new Map<string, number[]>();
  for (const origin of origins.keys()) {
    for (const gender of ['M', 'F']) originGenders.set(origin + ':' + gender, []);
    for (const level of ['A', 'B', 'C']) originLevels.set(origin + ':' + level, []);
  }
  classrooms.forEach(cls => {
    const members = students.filter(s => s.assignedClassId === cls.id);
    const active = members.filter(isCountedStudent);
    remarkTotals.push(active.filter(isBalancedRemark).length);
    for (const category of BALANCED_REMARK_CATEGORIES) remarkCategories.get(category)!.push(active.filter(s => hasCategory(s, category)).length);
    for (const origin of origins.keys()) {
      const membersFromOrigin = active.filter(s => originClassKey(s) === origin);
      for (const gender of ['M', 'F']) originGenders.get(origin + ':' + gender)!.push(membersFromOrigin.filter(s => s.gender === gender).length);
      for (const level of ['A', 'B', 'C']) originLevels.get(origin + ':' + level)!.push(membersFromOrigin.filter(s => s.level === level).length);
    }
    for (const gender of ['M', 'F'] as const) genders[gender].push(active.filter(s => s.gender === gender).length);
    for (const level of ['A', 'B', 'C'] as const) levels[level].push(active.filter(s => s.level === level).length);
    const givenNames = active.map(s => s.name.length > 1 ? s.name.slice(1) : s.name);
    if (new Set(givenNames).size < givenNames.length) warnings.push(`${cls.name}: 같은 이름 학생의 분리 조건을 확인하세요.`);
    const groups = active.map(s => s.separationGroup).filter(Boolean);
    if (new Set(groups).size < groups.length) warnings.push(`${cls.name}: 분리그룹 학생이 같은 반에 있습니다. 조건 충족이 불가능한지 확인하세요.`);
    const fixed = active.filter(s => s.placementLocked);
    const fixedNames = fixed.map(s => s.name.length > 1 ? s.name.slice(1) : s.name);
    const fixedGroups = fixed.map(s => s.separationGroup).filter(Boolean);
    if (new Set(fixedNames).size < fixedNames.length || new Set(fixedGroups).size < fixedGroups.length) {
      warnings.push(`${cls.name}: 우선 배치끼리 분리 조건이 충돌합니다. 고정을 해제하거나 우선 배치반을 바꾸세요.`);
    }
  });
  const spread = (values: number[]) => values.length ? Math.max(...values) - Math.min(...values) : 0;
  if (spread(remarkTotals) > 1) warnings.push('비고 균등 배분 대상 학생 수가 반별로 2명 이상 차이 납니다. 고정 배치·분리 조건을 확인하세요.');
  for (const [category, counts] of remarkCategories) {
    if (spread(counts) > 1) warnings.push(`${CATEGORY_CONFIG[category].label}: 반별 인원이 2명 이상 차이 납니다. 고정 배치·분리 조건을 확인하세요.`);
  }
  for (const [origin, label] of origins) {
    for (const gender of ['M', 'F']) if (spread(originGenders.get(origin + ':' + gender)!) > 1) warnings.push(`${label} 출신 ${gender === 'M' ? '남학생' : '여학생'} 수가 진급반별로 2명 이상 차이 납니다.`);
    for (const level of ['A', 'B', 'C']) if (spread(originLevels.get(origin + ':' + level)!) > 1) warnings.push(`${label} 출신 ${level}그룹 수가 진급반별로 2명 이상 차이 납니다.`);
  }
  if (Object.values(genders).some(values => spread(values) > 2)) warnings.push('학급별 같은 성별 인원 차이가 2명을 넘습니다.');
  if (Object.values(levels).some(values => spread(values) > 2)) warnings.push('학급별 같은 그룹 인원 차이가 2명을 넘습니다.');
  if (students.some(s => isCountedStudent(s) && hasCategory(s, StudentCategory.Twin) && !s.separationGroup)) warnings.push('분리그룹이 없는 쌍둥이 학생이 있습니다. 실제 형제자매 쌍에 같은 분리그룹 코드를 입력하거나 담당자가 분리 여부를 확인하세요.');
  return { errors, warnings };
}

