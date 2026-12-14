import type { Classroom, Student } from './types';
import { isCountedStudent, originClassKey } from './assignmentPolicy';
import { supportQuotaStatus } from './supportQuota';

export interface AssignmentTask {
  students: Student[];
  classrooms: Classroom[];
  reduction: number;
}

export interface Assignment {
  studentId: string;
  assignedClassId: string;
}

// The worker needs collision groups, not real names or original roster numbers.
export function prepareAssignmentTask(students: Student[], classrooms: Classroom[], reduction: number): AssignmentTask {
  const names = new Map<string, string>();
  const origins = new Map<string, string>();
  const groups = new Map<string, string>();
  const token = (map: Map<string, string>, value: string, prefix: string) => {
    if (!map.has(value)) map.set(value, prefix + map.size);
    return map.get(value)!;
  };
  // Excluded records must not change the counted students' token ordering.
  for (const student of students.filter(isCountedStudent)) {
    token(names, student.name.length > 1 ? student.name.slice(1) : student.name, 'name-');
    token(origins, originClassKey(student), 'origin-');
    if (student.separationGroup) token(groups, student.separationGroup, 'group-');
  }
  return {
    students: students.map((student, index) => {
      const givenName = student.name.length > 1 ? student.name.slice(1) : student.name;
      return {
        id: student.id,
        // Optimizer removes one leading character when comparing given names.
        name: '_' + token(names, givenName, 'name-'),
        gender: student.gender,
        level: student.level,
        category: student.category,
        ...(student.additionalCategories?.length ? { additionalCategories: [...student.additionalCategories] } : {}),
        currentGrade: 0,
        currentClass: token(origins, originClassKey(student), 'origin-'),
        currentNumber: index + 1,
        assignedClassId: student.placementLocked ? student.assignedClassId : null,
        ...(student.placementLocked ? { placementLocked: true } : {}),
        ...(student.separationGroup ? { separationGroup: token(groups, student.separationGroup, 'group-') } : {}),
      };
    }),
    classrooms: classrooms.map(({ id, name }) => ({ id, name })),
    reduction,
  };
}

// Treat worker responses as untrusted. Never replace the original student records.
export function applyAssignmentResult(students: Student[], classrooms: Classroom[], payload: unknown, reduction = 2): Student[] | null {
  if (!payload || typeof payload !== 'object') return null;
  const response = payload as { failed?: unknown; assignments?: unknown };
  if (response.failed || !Array.isArray(response.assignments) || response.assignments.length !== students.length) return null;
  const studentIds = new Set(students.map(student => student.id));
  const classIds = new Set(classrooms.map(classroom => classroom.id));
  if (studentIds.size !== students.length || classIds.size !== classrooms.length) return null;
  const assignments = new Map<string, string>();
  for (const entry of response.assignments) {
    if (!entry || typeof entry !== 'object') return null;
    const { studentId, assignedClassId } = entry as Partial<Assignment>;
    if (typeof studentId !== 'string' || typeof assignedClassId !== 'string' ||
        !studentIds.has(studentId) || !classIds.has(assignedClassId) || assignments.has(studentId)) return null;
    assignments.set(studentId, assignedClassId);
  }
  if (students.some(student => student.placementLocked && assignments.get(student.id) !== student.assignedClassId)) return null;
  const result = students.map(student => ({ ...student, assignedClassId: assignments.get(student.id)! }));
  return supportQuotaStatus(result, classrooms, reduction).satisfied ? result : null;
}
