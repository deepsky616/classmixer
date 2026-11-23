import type { Classroom, Student } from './types';

export function lockedPlacementError(students: Student[], classrooms: Classroom[]): string | null {
  const classIds = new Set(classrooms.map(c => c.id));
  if (students.some(s => s.placementLocked && (!s.assignedClassId || !classIds.has(s.assignedClassId)))) {
    return '우선 배치한 반이 현재 진급 반 목록에 없습니다. 반 수 또는 우선 배치를 확인하세요.';
  }
  return null;
}

export function setPriorityPlacement(students: Student[], id: string, classId: string | null, classrooms: Classroom[]): Student[] {
  if (classId !== null && !classrooms.some(c => c.id === classId)) throw new Error('선택한 반이 없습니다.');
  return students.map(s => s.id !== id ? s : classId === null
    ? { ...s, placementLocked: false }
    : { ...s, assignedClassId: classId, placementLocked: true });
}

export function resetUnlockedPlacements(students: Student[]): Student[] {
  return students.map(s => s.placementLocked ? s : { ...s, assignedClassId: null });
}

export function moveStudentManually(students: Student[], id: string, classId: string | null, classrooms: Classroom[]): Student[] {
  if (classId !== null && !classrooms.some(c => c.id === classId)) throw new Error('선택한 반이 없습니다.');
  return students.map(s => s.id !== id || s.placementLocked ? s
    : { ...s, assignedClassId: classId, placementLocked: classId !== null });
}
