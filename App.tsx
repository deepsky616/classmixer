import React, { useState, useRef, useEffect, useMemo } from 'react';
import { DndContext, DragOverlay, DragEndEvent, useSensor, useSensors, MouseSensor, TouchSensor } from '@dnd-kit/core';
import { Upload, Shuffle, RefreshCw, Download, FileSpreadsheet, Info, Settings, Heart } from 'lucide-react';

import { Student, Classroom } from './types';
import { generateMockStudents, generateClassrooms, autoAssignStudents, parseCSV } from './utils';
import { TOTAL_CLASSES, TOTAL_STUDENTS_MOCK } from './constants';
import { ClassColumn } from './components/ClassColumn';
import { StudentCard } from './components/StudentCard';

const App: React.FC = () => {
  const [students, setStudents] = useState<Student[]>([]);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [classCount, setClassCount] = useState<number>(TOTAL_CLASSES);
  const [specialEdReduction, setSpecialEdReduction] = useState<number>(2);
  const [highlightDuplicates, setHighlightDuplicates] = useState<boolean>(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // DnD Sensors
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 10 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } })
  );

  // Initialize classrooms when classCount changes
  useEffect(() => {
    // Only regenerate if the count is valid and positive
    if (classCount > 0 && classrooms.length !== classCount) {
        setClassrooms(generateClassrooms(classCount));
    }
  }, [classCount]);

  const handleDragStart = (event: any) => {
    setActiveId(event.active.id);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);

    if (over && active.id !== over.id) {
      const targetClassId = over.id as string;
      
      setStudents((prev) => {
        return prev.map((student) => {
          if (student.id === active.id) {
            return { ...student, assignedClassId: targetClassId === 'unassigned' ? null : targetClassId };
          }
          return student;
        });
      });
    }
  };

  const initializeData = () => {
    const initialStudents = generateMockStudents(TOTAL_STUDENTS_MOCK);
    const initialClasses = generateClassrooms(classCount);
    setStudents(initialStudents);
    setClassrooms(initialClasses);
  };

  const handleAutoAssign = () => {
    if (students.length === 0 || classrooms.length === 0) {
        alert("학생 데이터와 학급 정보가 필요합니다.");
        return;
    }
    const assigned = autoAssignStudents(students, classrooms, specialEdReduction);
    setStudents(assigned);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const parsedStudents = await parseCSV(file);
        setStudents(parsedStudents);
        // Ensure classrooms exist
        if(classrooms.length === 0) setClassrooms(generateClassrooms(classCount));
      } catch (err) {
        console.error(err);
        alert("파일 읽기 실패. CSV 형식을 확인해주세요.");
      }
    }
  };

  const downloadCSVTemplate = () => {
    const header = "현학년,현학급-현번호,이름,성별(남/여),그룹(A/B/C),비고(전출/유예/면제/유급/도움/학습/쌍둥이/가정/관계/적응)\n";
    const example = "3,1-15,홍길동,남,A,\n3,1-16,김철수,남,B,전출\n3,2-01,이영희,여,A,쌍둥이\n3,2-02,박민수,남,C,가정환경\n3,3-10,최자두,여,B,도움반\n3,3-11,정수민,여,C,학습부진";
    const bom = '\uFEFF';
    const blob = new Blob([bom + header + example], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = '분반_학생명단_양식.csv';
    link.click();
  };

  const downloadResult = () => {
    let csvContent = "진급학년,진급반,진급번호,이름,성별,현학급-현번호\n";
    
    classrooms.forEach((cls) => {
        const classStudents = students.filter(s => s.assignedClassId === cls.id);
        // Sort by Name (Ga-Na-Da)
        classStudents.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
        
        classStudents.forEach((s, index) => {
            const nextGrade = (s.currentGrade || 0) + 1;
            const nextClass = cls.name; 
            const nextNumber = index + 1;
            const currentInfo = `${s.currentClass}-${s.currentNumber}`;
            const genderDisplay = s.gender === 'M' ? '남' : '여';
            
            csvContent += `${nextGrade},${nextClass},${nextNumber},${s.name},${genderDisplay},${currentInfo}\n`;
        });
    });

    const unassigned = students.filter(s => !s.assignedClassId);
    if (unassigned.length > 0) {
        unassigned.forEach(s => {
             const nextGrade = (s.currentGrade || 0) + 1;
             const currentInfo = `${s.currentClass}-${s.currentNumber}`;
             const genderDisplay = s.gender === 'M' ? '남' : '여';
             csvContent += `${nextGrade},미배정,,${s.name},${genderDisplay},${currentInfo}\n`;
        });
    }

    const bom = '\uFEFF';
    const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = '진급반편성_결과.csv';
    link.click();
  };

  const handleClassCountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    // Allow empty string to let user backspace
    if (val === '') {
        setClassCount(0); 
        return;
    }
    const num = parseInt(val);
    if (!isNaN(num)) {
        setClassCount(num);
    }
  };

  const handleClassCountBlur = () => {
      // Validate on blur
      if (classCount < 2) setClassCount(2);
      if (classCount > 30) setClassCount(30); // Reasonable limit
  };

  const handleSpecialEdReductionChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseInt(e.target.value);
    if (!isNaN(val) && val >= 0) {
        setSpecialEdReduction(val);
    }
  };

  const activeStudent = activeId ? students.find(s => s.id === activeId) : null;
  
  // Logic to determine if the dragging student is a duplicate in their current class
  // Rule: Same Given Name (substring(1))
  const isDraggingDuplicate = useMemo(() => {
    if (!activeStudent || !highlightDuplicates) return false;
    const classMates = students.filter(s => s.assignedClassId === activeStudent.assignedClassId);
    const activeGivenName = activeStudent.name.length > 1 ? activeStudent.name.substring(1) : activeStudent.name;

    const sameNameCount = classMates.filter(s => {
        const given = s.name.length > 1 ? s.name.substring(1) : s.name;
        return given === activeGivenName;
    }).length;

    return sameNameCount > 1;
  }, [activeStudent, students, highlightDuplicates]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center text-white font-bold text-lg">
                C
            </div>
            <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-indigo-600 to-violet-600">
              ClassMixer
            </h1>
          </div>

          <div className="flex items-center gap-3">
            {/* Class Count Control */}
             <div className="flex items-center gap-2 bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200 mr-2">
                <Settings size={14} className="text-slate-500" />
                <span className="text-xs font-medium text-slate-600">진급 반 수:</span>
                <input 
                    type="number" 
                    min="1" 
                    max="30"
                    value={classCount || ''} 
                    onChange={handleClassCountChange}
                    onBlur={handleClassCountBlur}
                    className="w-12 text-sm text-center bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
             </div>

             {/* Special Ed Reduction Control */}
             <div className="flex items-center gap-2 bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200 mr-2" title="도움반 학생 1명당 일반 학생 몇 명분을 감축할지 설정">
                <Heart size={14} className="text-rose-500" />
                <span className="text-xs font-medium text-slate-600">도움반 감축:</span>
                <input 
                    type="number" 
                    min="0" 
                    max="10"
                    value={specialEdReduction} 
                    onChange={handleSpecialEdReductionChange}
                    className="w-10 text-sm text-center bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
             </div>

             {/* Highlight Duplicates Toggle */}
             <label className="flex items-center gap-2 cursor-pointer bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200 mr-2 select-none hover:bg-slate-200 transition-colors">
                <input 
                    type="checkbox" 
                    checked={highlightDuplicates} 
                    onChange={(e) => setHighlightDuplicates(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5 cursor-pointer accent-indigo-600"
                />
                <span className="text-xs font-medium text-slate-600">동명이인 강조</span>
             </label>

             <input 
                type="file" 
                accept=".csv" 
                ref={fileInputRef} 
                className="hidden" 
                onChange={handleFileUpload}
            />
            
            {students.length === 0 ? (
                <>
                    <button 
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 text-sm font-medium transition-colors"
                    >
                        <Upload size={16} /> CSV 업로드
                    </button>
                    <button 
                        onClick={initializeData}
                        className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 text-sm font-medium transition-colors shadow-sm"
                    >
                        <RefreshCw size={16} /> 예시 데이터 생성
                    </button>
                     <button 
                        onClick={downloadCSVTemplate}
                        className="flex items-center gap-2 px-3 py-2 text-slate-500 hover:text-slate-700 text-xs font-medium border border-transparent hover:border-slate-200 rounded-lg"
                        title="엑셀(CSV) 업로드 양식 다운로드"
                    >
                        <FileSpreadsheet size={14} /> 양식 받기
                    </button>
                </>
            ) : (
                <>
                     <div className="text-sm text-slate-500 mr-4 font-medium hidden sm:block">
                        총 학생: <span className="text-slate-900">{students.length}명</span>
                     </div>
                     <button 
                        onClick={handleAutoAssign}
                        className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 text-sm font-medium transition-colors shadow-md active:transform active:scale-95"
                    >
                        <Shuffle size={16} /> 자동 분반 실행
                    </button>
                    <button
                        onClick={downloadResult}
                        className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 text-sm font-medium transition-colors shadow-md"
                    >
                        <Download size={16} /> 결과 다운로드
                    </button>
                    <button 
                        onClick={() => { setStudents([]); }}
                        className="flex items-center gap-2 px-3 py-2 text-slate-400 hover:text-red-500 text-sm font-medium transition-colors"
                    >
                        초기화
                    </button>
                </>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-x-auto p-6">
        <DndContext 
            sensors={sensors} 
            onDragStart={handleDragStart} 
            onDragEnd={handleDragEnd}
        >
            <div className="flex gap-6 min-w-max mx-auto justify-center">
                {classrooms.length > 0 && students.some(s => s.assignedClassId === null) && (
                    <ClassColumn 
                        classroom={{ id: 'unassigned', name: '미배정 학생' }} 
                        students={students.filter(s => s.assignedClassId === null)} 
                        highlightDuplicates={highlightDuplicates}
                    />
                )}

                {classrooms.map((cls) => (
                    <ClassColumn 
                        key={cls.id} 
                        classroom={cls} 
                        students={students.filter(s => s.assignedClassId === cls.id)} 
                        highlightDuplicates={highlightDuplicates}
                    />
                ))}
            </div>

            <DragOverlay>
                {activeStudent ? <StudentCard student={activeStudent} duplicateColorIndex={isDraggingDuplicate ? 0 : undefined} /> : null}
            </DragOverlay>
        </DndContext>

        {students.length === 0 && (
            <div className="max-w-xl mx-auto mt-20 text-center space-y-6">
                <div className="w-20 h-20 bg-indigo-50 rounded-full flex items-center justify-center mx-auto text-indigo-400">
                    <Upload size={36} />
                </div>
                <div>
                    <h3 className="text-xl font-bold text-slate-800 mb-2">분반 데이터를 불러와주세요</h3>
                    <p className="text-slate-500 max-w-sm mx-auto">
                        CSV 파일을 업로드하거나 테스트를 위해 예시 데이터를 생성하여 분반 작업을 시작하세요.
                    </p>
                </div>
                
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm text-left max-w-sm mx-auto">
                    <h4 className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-3">
                        <Info size={14} className="text-indigo-500"/>
                        CSV 파일 형식 안내
                    </h4>
                    <ul className="text-xs text-slate-500 space-y-2 list-disc list-inside bg-slate-50 p-3 rounded">
                        <li><strong>현학년</strong>: 숫자 (예: 3)</li>
                        <li><strong>현학급-현번호</strong>: 예: 1-15, 2-01</li>
                        <li><strong>이름</strong>: 학생 이름 (필수)</li>
                        <li><strong>성별</strong>: 남 또는 여</li>
                        <li><strong>그룹</strong>: A, B, C</li>
                        <li><strong>비고</strong>: 전출, 유예, 면제, 유급, 도움, 학습, 쌍둥이, 가정, 관계, 적응</li>
                    </ul>
                    <div className="mt-3 text-center">
                        <button 
                            onClick={downloadCSVTemplate}
                            className="text-indigo-600 hover:text-indigo-700 text-xs font-medium underline"
                        >
                            양식 파일 다운로드 (.csv)
                        </button>
                    </div>
                </div>
            </div>
        )}
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-4">
        <div className="max-w-7xl mx-auto px-4 text-center">
          <p className="text-sm text-slate-600">
            Developed by <span className="font-semibold text-slate-800">안양남초 조영석</span>
          </p>
        </div>
      </footer>
    </div>
  );
};

export default App;