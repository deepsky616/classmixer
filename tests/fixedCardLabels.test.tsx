import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ClassColumn } from '../components/ClassColumn';
import { StudentCard } from '../components/StudentCard';
import { setPriorityPlacement } from '../placements';
import { prepareAssignmentTask, applyAssignmentResult } from '../assignmentProtocol';
import { autoAssignStudents, generateClassrooms } from '../utils';
import { StudentCategory, type Student } from '../types';

const classes = generateClassrooms(3);
const students: Student[] = Array.from({ length: 18 }, (_, i) => ({
  id: 'student-' + i, name: '가상학생' + i, gender: i % 2 ? 'F' : 'M',
  level: (['A', 'B', 'C'] as const)[i % 3], category: StudentCategory.Normal,
  currentGrade: 3, currentClass: '1', currentNumber: i + 1, assignedClassId: null,
}));
const renderBoard = (roster: Student[]) => classes.map(cls => renderToStaticMarkup(
  <ClassColumn classroom={cls} students={roster.filter(s => s.assignedClassId === cls.id)}
    highlightDuplicates privacyMode onUnlock={() => {}} />,
)).join('');
const runAssignment = (roster: Student[]) => {
  const task = prepareAssignmentTask(roster, classes, 2);
  const calculated = autoAssignStudents(task.students, task.classrooms, task.reduction);
  return applyAssignmentResult(roster, classes, {
    assignments: calculated.map(s => ({ studentId: s.id, assignedClassId: s.assignedClassId })),
  })!;
};

describe('fixed-placement card labels', () => {
  it.each([undefined, false])('shows no fixed label or action on an ordinary assigned card (%s)', placementLocked => {
    const html = renderToStaticMarkup(<StudentCard student={{ ...students[0], assignedClassId: 'class-1', placementLocked }} onUnlock={() => {}} />);
    expect(html).not.toContain('data-placement-locked');
    expect(html).not.toContain('우선 배치');
    expect(html).not.toContain('고정 해제');
  });
  it('marks only explicitly fixed students after repeated worker assignments', () => {
    let roster = setPriorityPlacement(students, 'student-0', 'class-2', classes);
    roster = setPriorityPlacement(roster, 'student-1', 'class-3', classes);
    for (let i = 0; i < 3; i++) {
      roster = runAssignment(roster);
      expect(roster.filter(s => s.placementLocked)).toHaveLength(2);
      expect(roster[0].assignedClassId).toBe('class-2');
      expect(roster[1].assignedClassId).toBe('class-3');
      expect(roster.slice(2).every(s => !s.placementLocked)).toBe(true);
      const html = renderBoard(roster);
      expect((html.match(/data-placement-locked="true"/g) ?? [])).toHaveLength(2);
      expect((html.match(/고정 해제/g) ?? [])).toHaveLength(2);
      expect(html).not.toContain('현재 반에 우선 배치 고정');
    }
  });
  it('removes the label after the fixed student is unlocked', () => {
    const fixed = setPriorityPlacement(students, 'student-0', 'class-2', classes);
    const unlocked = runAssignment(setPriorityPlacement(fixed, 'student-0', null, classes));
    expect(unlocked.every(s => !s.placementLocked)).toBe(true);
    const html = renderBoard(unlocked);
    expect(html).not.toContain('data-placement-locked');
    expect(html).not.toContain('고정 해제');
  });
});

