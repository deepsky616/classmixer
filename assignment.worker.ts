import { autoAssignStudents } from './utils';
import type { AssignmentTask } from './assignmentProtocol';

self.onmessage = (event: MessageEvent<AssignmentTask>) => {
  try {
    const { students, classrooms, reduction } = event.data;
    const assignments = autoAssignStudents(students, classrooms, reduction).map(student => ({
      studentId: student.id, assignedClassId: student.assignedClassId,
    }));
    self.postMessage({ assignments });
  } catch {
    // No request, response, name, credential, or exception object in logs.
    self.postMessage({ failed: true });
  }
};
