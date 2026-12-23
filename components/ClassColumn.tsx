import React, { useMemo } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { Classroom, Student } from '../types';
import { StudentCard } from './StudentCard';
import { ClassStatsPanel } from './ClassStatsPanel';
import { DUPLICATE_COLORS } from '../constants';
import { comparePromotionOrder, compareStudentNames, isRetainedStudent } from '../assignmentPolicy';

interface Props {
  classroom: Classroom;
  students: Student[];
  highlightDuplicates: boolean;
  privacyMode?: boolean;
  specialEdReduction?: number;
  disabled?: boolean;
  onUnlock?: (id: string) => void;
}

export const ClassColumn: React.FC<Props> = ({ classroom, students, highlightDuplicates, privacyMode = true, specialEdReduction = 2, disabled = false, onUnlock }) => {
  const { setNodeRef, isOver } = useDroppable({
    id: classroom.id,
  });

  const sortedStudents = useMemo(() => {
    // Masked cards must not reveal a student's remarks through their position.
    if (privacyMode) return [...students].sort((a, b) => a.id.localeCompare(b.id));
    if (classroom.id === 'unassigned') return [...students].sort(compareStudentNames);
    // Keep retained students available for review below all numbered cards.
    return [...students].sort((a, b) =>
      Number(isRetainedStudent(a)) - Number(isRetainedStudent(b)) || comparePromotionOrder(a, b));
  }, [students, privacyMode, classroom.id]);

  // Calculate duplicates LOCALLY within this class
  // Rule: "Same Name" means identical given name (substring(1)), ignoring surname.
  // Returns a Map of GivenName -> ColorIndex
  const duplicateColorMap = useMemo(() => {
    if (privacyMode || !highlightDuplicates) return new Map<string, number>();

    const givenNameCounts = new Map<string, number>();
    
    students.forEach(s => {
        const givenName = s.name.length > 1 ? s.name.substring(1) : s.name;
        givenNameCounts.set(givenName, (givenNameCounts.get(givenName) || 0) + 1);
    });

    const colorMap = new Map<string, number>();
    let nextColorIndex = 0;

    givenNameCounts.forEach((count, givenName) => {
        if (count > 1) {
            colorMap.set(givenName, nextColorIndex);
            nextColorIndex++;
        }
    });
    return colorMap;
  }, [students, highlightDuplicates, privacyMode]);

  const getDuplicateColorIndex = (name: string) => {
      if (!highlightDuplicates) return undefined;
      const givenName = name.length > 1 ? name.substring(1) : name;
      return duplicateColorMap.get(givenName);
  };

  return (
    <div className="flex flex-col h-full min-w-[280px] w-full max-w-sm">
      <div className="bg-white rounded-t-xl border-t border-x border-gray-200 p-4 shadow-sm z-10">
        <h2 className="text-lg font-bold text-gray-800 text-center mb-2">{classroom.name}</h2>
        <ClassStatsPanel students={students} privacyMode={privacyMode} specialEdReduction={specialEdReduction} />
      </div>
      
      <div
        ref={setNodeRef}
        className={`
          flex-1 p-3 border-x border-b border-gray-200 rounded-b-xl overflow-y-auto custom-scrollbar transition-colors
          ${isOver ? 'bg-indigo-50 border-indigo-200' : 'bg-gray-50/50'}
        `}
        style={{ minHeight: '400px', maxHeight: 'calc(100vh - 250px)' }}
      >
        {sortedStudents.length === 0 ? (
          <div className="h-full flex items-center justify-center text-gray-400 text-sm italic">
            학생을 이곳으로 드래그하세요
          </div>
        ) : (
          sortedStudents.map((student, index) => (
            <StudentCard 
              key={student.id} 
              student={student} 
              privacyMode={privacyMode}
              disabled={disabled}
              onUnlock={onUnlock}
              classNumber={!privacyMode && classroom.id !== 'unassigned' && !isRetainedStudent(student) ? index + 1 : undefined}
              duplicateColorIndex={getDuplicateColorIndex(student.name)}
            />
          ))
        )}
      </div>
    </div>
  );
};
