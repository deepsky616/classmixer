import React from 'react';
import { useDraggable } from '@dnd-kit/core';
import { StudentCategory, type Student } from '../types';
import { CATEGORY_CONFIG, DUPLICATE_COLORS } from '../constants';
import { studentCode } from '../privacy';
import { studentCategories } from '../assignmentPolicy';

interface Props {
  student: Student;
  classNumber?: number;
  duplicateColorIndex?: number;
  privacyMode?: boolean;
  disabled?: boolean;
  onUnlock?: (id: string) => void;
}
export const StudentCard: React.FC<Props> = ({ student, classNumber, duplicateColorIndex, privacyMode = true, disabled = false, onUnlock }) => {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: student.id, disabled: disabled || student.placementLocked });
  const config = CATEGORY_CONFIG[student.category];
  const duplicate = !privacyMode && duplicateColorIndex !== undefined
    ? DUPLICATE_COLORS[duplicateColorIndex % DUPLICATE_COLORS.length] : null;
  return <div ref={setNodeRef}
    style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
    className={`p-3 mb-2 rounded-lg shadow-sm border cursor-grab bg-white ${privacyMode ? 'border-gray-200 text-slate-700' : config.color} ${duplicate ? duplicate.border + ' border-2' : ''} ${isDragging ? 'opacity-80' : ''}`}>
    <div {...listeners} {...attributes} className={student.placementLocked ? 'cursor-default' : 'cursor-grab'}>
    {privacyMode ? <span className="text-xs break-all font-mono">{studentCode(student)}</span> : <div data-private-detail>
      <div className="flex justify-between items-center gap-2">
        <span className="font-bold">{classNumber ? classNumber + '. ' : ''}{student.name}</span>
        <span className={student.gender === 'M' ? 'text-blue-700' : 'text-pink-700'}>{student.gender === 'M' ? '남' : '여'}</span>
      </div>
      <div className="flex flex-wrap gap-2 text-sm mt-2">
        <span>그룹 {student.level}</span><span>{student.currentGrade}학년 {student.currentClass}반 {student.currentNumber}번</span>
        {studentCategories(student).filter(category => category !== StudentCategory.Normal).map(category => {
          const remark = CATEGORY_CONFIG[category];
          return <span key={category} className="flex items-center gap-1" title={remark.label}>{remark.icon}{remark.label}</span>;
        })}
      </div>
    </div>}
    </div>
    {student.placementLocked && <div data-placement-locked="true" className="mt-2 flex items-center gap-2 text-sm text-indigo-800">
      <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-1">우선 배치 · 고정</span>
      {onUnlock && <button type="button" className="underline" disabled={disabled} onClick={() => onUnlock(student.id)}>고정 해제</button>}
    </div>}
  </div>;
};

