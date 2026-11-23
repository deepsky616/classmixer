import { autoAssignStudents } from './utils';
import type { Student, Classroom } from './types';

self.onmessage = (event: MessageEvent<{ students: Student[]; classrooms: Classroom[]; reduction: number }>) => {
  try {
    const { students, classrooms, reduction } = event.data;
    self.postMessage({ students: autoAssignStudents(students, classrooms, reduction) });
  } catch {
    // No request, response, name, credential, or exception object in logs.
    self.postMessage({ failed: true });
  }
};
