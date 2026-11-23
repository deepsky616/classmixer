import React from 'react';
import { useDraggable } from '@dnd-kit/core';
import type { Student } from '../types';
import { CATEGORY_CONFIG, DUPLICATE_COLORS } from '../constants';
import { studentCode } from '../privacy';

interface Props {
  student: Student;
  classNumber?: number;
  duplicateColorIndex?: number;
  privacyMode?: boolean;
}
export const StudentCard: React.FC<Props> = ({ student, classNumber, duplicateColorIndex, privacyMode = true }) => {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: student.id });
  const config = CATEGORY_CONFIG[student.category];
  const duplicate = !privacyMode && duplicateColorIndex !== undefined
    ? DUPLICATE_COLORS[duplicateColorIndex % DUPLICATE_COLORS.length] : null;
  return <div ref={setNodeRef} {...listeners} {...attributes}
    style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
    className={`p-3 mb-2 rounded-lg shadow-sm border cursor-grab bg-white ${privacyMode ? 'border-gray-200 text-slate-700' : config.color} ${duplicate ? duplicate.border + ' border-2' : ''} ${isDragging ? 'opacity-80' : ''}`}>
    {privacyMode ? <span className="text-xs break-all font-mono">{studentCode(student)}</span> : <div data-private-detail>
      <div className="flex justify-between items-center gap-2">
        <span className="font-bold">{classNumber ? classNumber + '. ' : ''}{student.name}</span>
        <span className={student.gender === 'M' ? 'text-blue-700' : 'text-pink-700'}>{student.gender === 'M' ? '남' : '여'}</span>
      </div>
      <div className="flex flex-wrap gap-2 text-sm mt-2">
        <span>그룹 {student.level}</span><span>{student.currentClass}-{student.currentNumber}</span>
        {student.category !== 'NORMAL' && <span className="flex items-center gap-1" title={config.label}>{config.icon}{config.label}</span>}
      </div>
    </div>}
  </div>;
};

