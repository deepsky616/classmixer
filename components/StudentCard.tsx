import React from 'react';
import { useDraggable } from '@dnd-kit/core';
import { Student } from '../types';
import { CATEGORY_CONFIG, DUPLICATE_COLORS } from '../constants';

interface Props {
  student: Student;
  classNumber?: number;
  duplicateColorIndex?: number;
}

export const StudentCard: React.FC<Props> = ({ student, classNumber, duplicateColorIndex }) => {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: student.id,
    data: { student },
  });

  const categoryConfig = CATEGORY_CONFIG[student.category];
  
  const style = transform ? {
    transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
  } : undefined;

  const isDuplicate = duplicateColorIndex !== undefined;
  const dupStyle = isDuplicate ? DUPLICATE_COLORS[duplicateColorIndex % DUPLICATE_COLORS.length] : null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      className={`
        relative p-3 mb-2 bg-white rounded-lg shadow-sm border 
        ${isDuplicate && dupStyle ? `${dupStyle.border} border-2` : isDragging ? 'border-indigo-400' : 'border-gray-200'}
        ${categoryConfig.color}
        ${isDragging ? 'z-50 opacity-90 shadow-xl scale-105 rotate-2' : 'hover:shadow-md'}
        cursor-grab active:cursor-grabbing transition-all duration-200 select-none
        flex flex-col gap-1.5
      `}
    >
      <div className="flex justify-between items-start">
        <div className="flex items-center gap-1.5">
          {classNumber && <span className="text-gray-400 font-mono text-xs font-semibold w-5">{classNumber}.</span>}
          <span className={`font-bold text-sm ${isDuplicate && dupStyle ? dupStyle.text : 'text-gray-800'}`}>
            {student.name}
          </span>
          {student.category !== 'NORMAL' && (
            <div className="flex items-center justify-center w-4 h-4 rounded-full bg-black/5 text-black/60" title={categoryConfig.label}>
              {categoryConfig.icon}
            </div>
          )}
        </div>
        <div className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${student.gender === 'M' ? 'bg-blue-100 text-blue-800' : 'bg-pink-100 text-pink-800'}`}>
          {student.gender === 'M' ? '남' : '여'}
        </div>
      </div>
      
      <div className="flex justify-between items-center text-xs">
        <div className="flex gap-1 items-center">
             <span className={`
              px-1.5 py-0.5 rounded font-medium text-[10px]
              ${student.level === 'A' ? 'bg-emerald-100 text-emerald-700' : 
                student.level === 'B' ? 'bg-yellow-100 text-yellow-700' : 'bg-orange-100 text-orange-700'}
            `}>
              {student.level}
            </span>
             <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-mono tracking-tight">
                {student.currentClass}-{student.currentNumber}
            </span>
        </div>
       
        {student.category !== 'NORMAL' && (
            <span className="text-[9px] opacity-70 uppercase tracking-tighter font-semibold">{categoryConfig.label}</span>
        )}
      </div>
    </div>
  );
};