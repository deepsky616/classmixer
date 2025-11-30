import React, { useState, useRef, useEffect, useMemo } from 'react';
import { DndContext, DragOverlay, DragEndEvent, useSensor, useSensors, MouseSensor, TouchSensor } from '@dnd-kit/core';
import { Upload, Shuffle, RefreshCw, Download, FileSpreadsheet, Info, Settings, Heart, Key, X } from 'lucide-react';

import { Student, Classroom, StudentCategory } from './types';
import { generateMockStudents, generateClassrooms, autoAssignStudents, autoAssignStudentsWithGemini, parseCSV } from './utils';
import { TOTAL_CLASSES, TOTAL_STUDENTS_MOCK, EXCLUDED_CATEGORIES } from './constants';
import { ClassColumn } from './components/ClassColumn';
import { StudentCard } from './components/StudentCard';

const App: React.FC = () => {
  const [students, setStudents] = useState<Student[]>([]);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [classCount, setClassCount] = useState<number>(TOTAL_CLASSES);
  const [specialEdReduction, setSpecialEdReduction] = useState<number>(2);
  const [highlightDuplicates, setHighlightDuplicates] = useState<boolean>(true);
  const [geminiApiKey, setGeminiApiKey] = useState<string>('');
  const [geminiModel, setGeminiModel] = useState<'gemini-2.0-flash-exp' | 'gemini-2.5-flash'>('gemini-2.0-flash-exp');
  const [showApiKeyModal, setShowApiKeyModal] = useState<boolean>(false);
  const [tempApiKey, setTempApiKey] = useState<string>('');
  const [isTestingApi, setIsTestingApi] = useState<boolean>(false);
  const [apiTestResult, setApiTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [isAutoAssigning, setIsAutoAssigning] = useState<boolean>(false);
  const [assignProgress, setAssignProgress] = useState<{ step: string; progress: number } | null>(null);
  const [showAnalysis, setShowAnalysis] = useState<boolean>(false);
  const [showInstructions, setShowInstructions] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const analysisRef = useRef<HTMLDivElement | null>(null);
  const instructionsRef = useRef<HTMLDivElement | null>(null);

  // Load API key from localStorage on mount
  useEffect(() => {
    const savedApiKey = localStorage.getItem('gemini_api_key');
    const savedModel = localStorage.getItem('gemini_model');
    if (savedApiKey) setGeminiApiKey(savedApiKey);
    if (savedModel) setGeminiModel(savedModel as 'gemini-2.0-flash-exp' | 'gemini-2.5-flash');
  }, []);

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

  const handleAutoAssign = async () => {
    if (students.length === 0 || classrooms.length === 0) {
        alert("학생 데이터와 학급 정보가 필요합니다.");
        return;
    }

    setIsAutoAssigning(true);
    setAssignProgress({ step: '초기화 중...', progress: 0 });
    console.log('🚀 Starting auto-assign...');
    console.log('📊 Students:', students.length);
    console.log('🏫 Classrooms:', classrooms.length);
    console.log('🔑 API Key present:', !!geminiApiKey);
    console.log('🤖 Model:', geminiModel);

    try {
      let assigned: Student[];

      if (geminiApiKey) {
        console.log('🌟 Using Gemini API for assignment...');
        setAssignProgress({ step: 'Gemini AI에 요청 전송 중...', progress: 20 });

        await new Promise(resolve => setTimeout(resolve, 500)); // Visual feedback

        setAssignProgress({ step: 'AI가 학생 데이터 분석 중...', progress: 40 });

        // Use Gemini API if key is available
        assigned = await autoAssignStudentsWithGemini(
          students,
          classrooms,
          specialEdReduction,
          geminiApiKey,
          geminiModel
        );

        setAssignProgress({ step: '분반 결과 처리 중...', progress: 80 });
        console.log('✅ Gemini API assignment completed');
      } else {
        console.log('🔧 Using local algorithm for assignment...');
        setAssignProgress({ step: '학생 데이터 분석 중...', progress: 20 });

        await new Promise(resolve => setTimeout(resolve, 300));
        setAssignProgress({ step: '성별 및 학력 균형 계산 중...', progress: 40 });

        await new Promise(resolve => setTimeout(resolve, 300));
        setAssignProgress({ step: '동명이인 검사 중...', progress: 60 });

        // Fallback to local algorithm
        assigned = autoAssignStudents(students, classrooms, specialEdReduction);

        setAssignProgress({ step: '최종 검증 중...', progress: 80 });
        console.log('✅ Local assignment completed');
      }

      await new Promise(resolve => setTimeout(resolve, 300));
      setAssignProgress({ step: '완료!', progress: 100 });

      console.log('📝 Assigned students:', assigned.length);
      setStudents(assigned);

      // Close progress modal after a short delay
      setTimeout(() => {
        setAssignProgress(null);
        alert('자동 분반이 완료되었습니다!');
      }, 800);
    } catch (error) {
      console.error('❌ Auto-assign error:', error);
      console.error('Error details:', {
        message: error instanceof Error ? error.message : 'Unknown error',
        stack: error instanceof Error ? error.stack : undefined,
        fullError: error
      });
      setAssignProgress(null);
      alert(error instanceof Error ? error.message : '자동 분반 중 오류가 발생했습니다.');
    } finally {
      setIsAutoAssigning(false);
      console.log('🏁 Auto-assign process finished');
    }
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

  const handleTestAndSaveApiKey = async () => {
    if (!tempApiKey.trim()) {
      setApiTestResult({ success: false, message: 'API 키를 입력해주세요.' });
      return;
    }

    setIsTestingApi(true);
    setApiTestResult(null);

    try {
      // Test API with a simple request
      const { GoogleGenerativeAI } = await import('@google/generative-ai');
      const genAI = new GoogleGenerativeAI(tempApiKey);
      const model = genAI.getGenerativeModel({ model: geminiModel });

      const testPrompt = "Say 'Hello' in one word.";
      const result = await model.generateContent(testPrompt);
      const response = await result.response;

      if (response.text()) {
        // Success - save the key
        localStorage.setItem('gemini_api_key', tempApiKey);
        localStorage.setItem('gemini_model', geminiModel);
        setGeminiApiKey(tempApiKey);
        setApiTestResult({ success: true, message: 'API 키가 정상적으로 작동합니다!' });

        // Close modal after 1.5 seconds
        setTimeout(() => {
          setShowApiKeyModal(false);
          setTempApiKey('');
          setApiTestResult(null);
        }, 1500);
      } else {
        throw new Error('API 응답이 올바르지 않습니다.');
      }
    } catch (error: any) {
      console.error('API Test Error:', error);
      let errorMessage = 'API 키가 유효하지 않습니다.';

      if (error?.message?.includes('API_KEY_INVALID')) {
        errorMessage = 'API 키가 올바르지 않습니다. 다시 확인해주세요.';
      } else if (error?.message?.includes('quota')) {
        errorMessage = 'API 할당량이 초과되었습니다.';
      } else if (error?.message?.includes('network')) {
        errorMessage = '네트워크 오류가 발생했습니다.';
      }

      setApiTestResult({ success: false, message: errorMessage });
    } finally {
      setIsTestingApi(false);
    }
  };

  const handleModelChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const model = e.target.value as 'gemini-2.0-flash-exp' | 'gemini-2.5-flash';
    setGeminiModel(model);
    // Model will be saved together with API key during testing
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

  // Post-assignment analysis for load, duplicates, and recommendations
  const assignmentAnalysis = useMemo(() => {
    if (students.length === 0 || classrooms.length === 0) return null;

    const specialEdPenalty = Math.max(0, specialEdReduction);
    const remarkLabels: Record<StudentCategory, string> = {
      [StudentCategory.Normal]: '일반',
      [StudentCategory.Twin]: '쌍둥이',
      [StudentCategory.LearningDiff]: '학습부진',
      [StudentCategory.SpecialEd]: '도움반',
      [StudentCategory.TransferOut]: '전출',
      [StudentCategory.Deferral]: '유예',
      [StudentCategory.Exemption]: '면제',
      [StudentCategory.Retention]: '유급',
      [StudentCategory.FamilyEnv]: '가정환경',
      [StudentCategory.PeerRel]: '급우관계',
      [StudentCategory.Adaptability]: '환경적응',
    };

    const remarkTargets = [
      StudentCategory.LearningDiff,
      StudentCategory.FamilyEnv,
      StudentCategory.PeerRel,
      StudentCategory.Adaptability,
      StudentCategory.Twin,
    ];

    const perClass = classrooms.map((cls) => {
      const classStudents = students.filter((s) => s.assignedClassId === cls.id);
      const active = classStudents.filter((s) => !EXCLUDED_CATEGORIES.includes(s.category));
      const specialEdCount = active.filter((s) => s.category === StudentCategory.SpecialEd).length;
      const effectiveLoad = active.length + specialEdCount * specialEdPenalty;

      const givenNameCounts = new Map<string, number>();
      active.forEach((s) => {
        const given = s.name.length > 1 ? s.name.substring(1) : s.name;
        givenNameCounts.set(given, (givenNameCounts.get(given) || 0) + 1);
      });
      const duplicateNames = Array.from(givenNameCounts.entries())
        .filter(([, count]) => count > 1)
        .map(([name, count]) => ({ name, count }));

      const male = active.filter((s) => s.gender === 'M').length;
      const female = active.length - male;

      const remarkCounts = remarkTargets
        .map((cat) => ({
          cat,
          label: remarkLabels[cat],
          count: active.filter((s) => s.category === cat).length,
        }))
        .filter((r) => r.count > 0);

      return {
        id: cls.id,
        name: cls.name,
        activeCount: active.length,
        effectiveLoad,
        specialEdCount,
        male,
        female,
        duplicateNames,
        remarkCounts,
      };
    });

    const effectiveLoads = perClass.map((c) => c.effectiveLoad);
    const minLoad = Math.min(...effectiveLoads);
    const maxLoad = Math.max(...effectiveLoads);
    const avgLoad = effectiveLoads.reduce((a, b) => a + b, 0) / effectiveLoads.length;
    const maxDisplayLoad = Math.max(1, maxLoad);

    const recommendations: string[] = [];

    const overloadedSpecialEd = perClass.filter((c) => c.specialEdCount > 0 && c.effectiveLoad > minLoad + 1);
    overloadedSpecialEd.forEach((c) => {
      const diff = Math.max(1, Math.round(c.effectiveLoad - minLoad));
      recommendations.push(`${c.name}에 도움반 ${c.specialEdCount}명 포함. 감축값 ${specialEdReduction} 적용을 위해 약 ${diff}명 다른 반으로 이동 추천`);
    });

    const duplicateAlerts = perClass.filter((c) => c.duplicateNames.length > 0);
    duplicateAlerts.forEach((c) => {
      const names = c.duplicateNames.map((d) => `${d.name}(${d.count})`).join(', ');
      recommendations.push(`${c.name}에 동명이인 ${names} 존재 → 다른 반으로 분산`);
    });

    const genderSkew = perClass.filter((c) => Math.abs(c.male - c.female) >= 3);
    genderSkew.forEach((c) => {
      recommendations.push(`${c.name} 성비 불균형 (남 ${c.male}, 여 ${c.female}) → 한두 명 교환하면 균형`);
    });

    if (recommendations.length === 0) {
      recommendations.push('큰 불균형이 없습니다. 동명이인과 도움반 총학생수만 최종 확인하세요.');
    }

    return {
      perClass,
      avgEffectiveLoad: Number(avgLoad.toFixed(1)),
      loadSpread: Number((maxLoad - minLoad).toFixed(1)),
      minEffectiveLoad: minLoad,
      maxEffectiveLoad: maxDisplayLoad,
      recommendations,
    };
  }, [students, classrooms, specialEdReduction]);

  const handleToggleAnalysis = () => {
    const next = !showAnalysis;
    setShowAnalysis(next);
    if (!next) return;
    setTimeout(() => {
      analysisRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
  };

  const handleToggleInstructions = () => {
    const next = !showInstructions;
    setShowInstructions(next);
    if (!next) return;
    setTimeout(() => {
      instructionsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
  };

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
            {/* Gemini API Settings Button */}
            <button
              onClick={() => {
                setTempApiKey(geminiApiKey);
                setShowApiKeyModal(true);
                setApiTestResult(null);
              }}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-colors ${
                geminiApiKey
                  ? 'bg-green-50 border-green-200 text-green-700 hover:bg-green-100'
                  : 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
              }`}
              title="Gemini API 설정"
            >
              <Key size={14} />
              <span className="text-xs font-medium">{geminiApiKey ? 'API 연결됨' : 'API 설정'}</span>
            </button>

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
                        disabled={isAutoAssigning}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-md ${
                          isAutoAssigning
                            ? 'bg-slate-400 cursor-not-allowed'
                            : 'bg-indigo-600 text-white hover:bg-indigo-700 active:transform active:scale-95'
                        }`}
                    >
                        <Shuffle size={16} className={isAutoAssigning ? 'animate-spin' : ''} />
                        {isAutoAssigning ? '분반 중...' : '자동 분반 실행'}
                    </button>
                    <button
                        onClick={downloadResult}
                        className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 text-sm font-medium transition-colors shadow-md"
                    >
                        <Download size={16} /> 결과 다운로드
                    </button>
                    <button
                        onClick={handleToggleInstructions}
                        className="flex items-center gap-2 px-3 py-2 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 text-sm font-medium transition-colors"
                        title="사용 방법 안내를 열거나 숨깁니다"
                    >
                        <Info size={16} />
                        {showInstructions ? '사용법 숨기기' : '사용법 보기'}
                    </button>
                    <button
                        onClick={handleToggleAnalysis}
                        className="flex items-center gap-2 px-3 py-2 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 text-sm font-medium transition-colors"
                        title="분반 분석 패널을 열거나 숨깁니다"
                    >
                        <Info size={16} />
                        {showAnalysis ? '분석 숨기기' : '분석 보기'}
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

        {students.length > 0 && assignmentAnalysis && showAnalysis && (
            <div ref={analysisRef} className="max-w-7xl mx-auto mt-6 space-y-4">
                <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-4">
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between mb-3">
                        <div>
                            <h3 className="text-base font-bold text-slate-800">분반 분석</h3>
                            <p className="text-sm text-slate-500">도움반 감축 {specialEdReduction}명 기준 유효 총학생수와 동명이인 현황을 확인하세요.</p>
                        </div>
                        <div className="text-sm text-slate-600">
                            평균 유효총학생수 <span className="font-semibold text-slate-800">{assignmentAnalysis.avgEffectiveLoad}</span>명
                            <span className="text-slate-400 mx-1">·</span>
                            편차 <span className="font-semibold text-slate-800">{assignmentAnalysis.loadSpread}</span>명
                        </div>
                    </div>

                    <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                        {assignmentAnalysis.perClass.map((cls) => (
                            <div key={cls.id} className="border border-slate-200 rounded-lg p-3 bg-slate-50/70">
                                <div className="flex items-center justify-between mb-1">
                                    <span className="font-semibold text-slate-800">{cls.name}</span>
                                    <span className="text-[11px] text-slate-500">유효 {cls.effectiveLoad}명</span>
                                </div>
                                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                                    <span>실총학생수 {cls.activeCount}명</span>
                                    <span className="text-rose-600 font-medium">도움 {cls.specialEdCount}명</span>
                                    <span className="text-blue-600">남 {cls.male}</span>
                                    <span className="text-pink-600">여 {cls.female}</span>
                                </div>
                                {cls.duplicateNames.length > 0 && (
                                    <div className="mt-1 text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded px-2 py-1">
                                        동명이인: {cls.duplicateNames.map((d) => `${d.name}×${d.count}`).join(', ')}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-4">
                    <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                            <Info size={16} className="text-indigo-500" />
                            <h4 className="font-semibold text-slate-800 text-sm">그래프 요약</h4>
                        </div>
                        <span className="text-[11px] text-slate-500">막대 길이: 유효 총학생수 기준</span>
                    </div>
                    <div className="space-y-2">
                        {assignmentAnalysis.perClass
                          .slice()
                          .sort((a, b) => b.effectiveLoad - a.effectiveLoad)
                          .map((cls) => {
                            const width = Math.max(5, Math.round((cls.effectiveLoad / assignmentAnalysis.maxEffectiveLoad) * 100));
                            return (
                              <div key={cls.id} className="space-y-1">
                                <div className="flex items-center justify-between text-xs text-slate-600">
                                  <span className="font-medium text-slate-800">{cls.name}</span>
                                  <span className="text-[11px] text-slate-500">유효 {cls.effectiveLoad}명 / 실총학생수 {cls.activeCount}명</span>
                                </div>
                                <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-gradient-to-r from-indigo-500 to-violet-500"
                                    style={{ width: `${width}%` }}
                                  />
                                </div>
                                <div className="flex gap-2 text-[11px] text-slate-500">
                                  <span className="text-rose-600">도움 {cls.specialEdCount}</span>
                                  <span className="text-blue-600">남 {cls.male}</span>
                                  <span className="text-pink-600">여 {cls.female}</span>
                                </div>
                                {cls.remarkCounts.length > 0 && (
                                  <div className="flex flex-wrap gap-1 text-[10px] text-slate-600">
                                    {cls.remarkCounts.map((r) => (
                                      <span
                                        key={`${cls.id}-${r.cat}`}
                                        className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-100"
                                      >
                                        {r.label} {r.count}명
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                    </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-4">
                    <div className="flex items-center gap-2 mb-2">
                        <Info size={16} className="text-indigo-500" />
                        <h4 className="font-semibold text-slate-800 text-sm">추천 사항</h4>
                    </div>
                    <ul className="list-disc list-inside text-sm text-slate-600 space-y-1">
                        {assignmentAnalysis.recommendations.map((rec, idx) => (
                            <li key={idx}>{rec}</li>
                        ))}
                    </ul>
                </div>
            </div>
        )}

        {students.length === 0 && !showInstructions && (
            <div className="max-w-3xl mx-auto mt-12 text-center space-y-4">
                <div className="w-20 h-20 bg-indigo-50 rounded-full flex items-center justify-center mx-auto text-indigo-400">
                    <Upload size={36} />
                </div>
                <div>
                    <h3 className="text-2xl font-bold text-slate-800 mb-2">분반 데이터를 불러와주세요</h3>
                    <p className="text-slate-500 max-w-md mx-auto">
                        CSV 업로드나 예시 데이터 생성 후, 상단의 <strong>사용법 보기</strong> 버튼을 눌러 단계별 안내를 확인하세요.
                    </p>
                </div>
            </div>
        )}

        {students.length === 0 && showInstructions && (
            <div ref={instructionsRef} className="max-w-4xl mx-auto mt-12 space-y-8">
                <div className="text-center space-y-4">
                    <div className="w-20 h-20 bg-indigo-50 rounded-full flex items-center justify-center mx-auto text-indigo-400">
                        <Upload size={36} />
                    </div>
                    <div>
                        <h3 className="text-2xl font-bold text-slate-800 mb-2">분반 데이터를 불러와주세요</h3>
                        <p className="text-slate-500 max-w-md mx-auto">
                            CSV 파일을 업로드하거나 테스트를 위해 예시 데이터를 생성하여 분반 작업을 시작하세요.
                        </p>
                    </div>
                </div>

                {/* 사용 방법 안내 */}
                <div className="bg-gradient-to-br from-indigo-50 to-violet-50 p-6 rounded-2xl border border-indigo-100">
                    <h4 className="text-lg font-bold text-slate-800 mb-4 text-center">📚 ClassMixer 사용 방법</h4>

                    <div className="grid md:grid-cols-2 gap-4">
                        {/* Step 1 */}
                        <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                            <div className="flex items-start gap-3">
                                <div className="w-8 h-8 bg-indigo-600 text-white rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">1</div>
                                <div className="flex-1">
                                    <h5 className="font-semibold text-slate-800 mb-1">학생 데이터 준비</h5>
                                    <p className="text-xs text-slate-600 mb-2"><strong>'CSV 업로드'</strong>로 실제 명단을 불러오거나, <strong>'예시 데이터 생성'</strong>으로 테스트하세요.</p>
                                    <p className="text-xs text-slate-500 bg-slate-50 p-2 rounded">💡 CSV 양식이 필요하면 우측 상단 또는 하단의 '양식 받기'를 눌러 다운로드하세요.</p>
                                </div>
                            </div>
                        </div>

                        {/* Step 2 */}
                        <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                            <div className="flex items-start gap-3">
                                <div className="w-8 h-8 bg-indigo-600 text-white rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">2</div>
                                <div className="flex-1">
                                    <h5 className="font-semibold text-slate-800 mb-1">설정</h5>
                                    <p className="text-xs text-slate-600 mb-2">우측 상단에서 <strong>'진급 반 수'</strong>, <strong>'도움반 감축'</strong>을 설정하고 필요하면 <strong>'API 설정'</strong>으로 Gemini 키를 입력하세요.</p>
                                    <p className="text-xs text-slate-500 bg-slate-50 p-2 rounded">
                                      💡 <a className="text-indigo-600 underline" href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a> → “API Keys”에서 키를 발급해 붙여넣으면 AI 분반을 사용할 수 있습니다.
                                    </p>
                                    <p className="text-xs text-slate-500 bg-slate-50 p-2 rounded">💡 감축값만큼 도움반이 있는 반의 총학생수가 줄어들어 다른 반으로 이동됩니다.</p>
                                </div>
                            </div>
                        </div>

                        {/* Step 3 */}
                        <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                            <div className="flex items-start gap-3">
                                <div className="w-8 h-8 bg-indigo-600 text-white rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">3</div>
                                <div className="flex-1">
                                    <h5 className="font-semibold text-slate-800 mb-1">자동 분반 실행</h5>
                                    <p className="text-xs text-slate-600 mb-2"><strong>'자동 분반 실행'</strong>을 누르면 이전 반 분산, 성별/학력, 도움반 감축, 동명이인을 고려해 배정합니다.</p>
                                    <p className="text-xs text-slate-500 bg-slate-50 p-2 rounded">💡 도움반은 최대한 다른 반으로 나눠서 총학생수도 감축합니다.</p>
                                </div>
                            </div>
                        </div>

                        {/* Step 4 */}
                        <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                            <div className="flex items-start gap-3">
                                <div className="w-8 h-8 bg-indigo-600 text-white rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">4</div>
                                <div className="flex-1">
                                    <h5 className="font-semibold text-slate-800 mb-1">분석 확인</h5>
                                    <p className="text-xs text-slate-600 mb-2"><strong>'분석 보기'</strong> 버튼으로 유효 총학생수/도움반/성비/비고/동명이인을 그래프와 리스트로 확인하세요.</p>
                                    <p className="text-xs text-slate-500 bg-slate-50 p-2 rounded">💡 필요하면 그래프 아래 추천사항을 참고해 수동 이동하세요.</p>
                                </div>
                            </div>
                        </div>

                        {/* Step 5 */}
                        <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                            <div className="flex items-start gap-3">
                                <div className="w-8 h-8 bg-indigo-600 text-white rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">5</div>
                                <div className="flex-1">
                                    <h5 className="font-semibold text-slate-800 mb-1">수동 조정</h5>
                                    <p className="text-xs text-slate-600 mb-2">학생 카드를 드래그해 반을 옮기며, 동명이인 강조를 참고하세요.</p>
                                    <p className="text-xs text-slate-500 bg-slate-50 p-2 rounded">💡 반 상단과 분석 패널의 수치를 보며 균형을 맞출 수 있습니다.</p>
                                </div>
                            </div>
                        </div>

                        {/* Step 6 */}
                        <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                            <div className="flex items-start gap-3">
                                <div className="w-8 h-8 bg-indigo-600 text-white rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">6</div>
                                <div className="flex-1">
                                    <h5 className="font-semibold text-slate-800 mb-1">결과 다운로드</h5>
                                    <p className="text-xs text-slate-600 mb-2">분반이 만족스러우면 <strong>'결과 다운로드'</strong>로 진급 학년/반/번호 CSV를 저장합니다.</p>
                                    <p className="text-xs text-slate-500 bg-slate-50 p-2 rounded">💡 분석 후 문제 없을 때 다운로드하면 최종 결과를 바로 공유할 수 있습니다.</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm text-left max-w-2xl mx-auto">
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

      {/* Progress Modal */}
      {assignProgress && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-8 space-y-6">
            <div className="text-center">
              <div className="w-16 h-16 bg-indigo-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <Shuffle size={32} className="text-indigo-600 animate-spin" />
              </div>
              <h3 className="text-xl font-bold text-slate-800 mb-2">자동 분반 진행 중</h3>
              <p className="text-sm text-slate-600">{assignProgress.step}</p>
            </div>

            {/* Progress Bar */}
            <div className="space-y-2">
              <div className="w-full bg-slate-200 rounded-full h-3 overflow-hidden">
                <div
                  className="bg-gradient-to-r from-indigo-500 to-violet-500 h-full rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${assignProgress.progress}%` }}
                />
              </div>
              <div className="flex justify-between text-xs text-slate-500">
                <span>진행률</span>
                <span className="font-semibold text-indigo-600">{assignProgress.progress}%</span>
              </div>
            </div>

            {/* Info */}
            <div className="bg-slate-50 rounded-lg p-3 text-xs text-slate-600 text-center">
              {geminiApiKey ? (
                <span>🤖 Gemini AI가 최적의 분반을 계산하고 있습니다...</span>
              ) : (
                <span>🔧 로컬 알고리즘으로 분반을 처리하고 있습니다...</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Gemini API Settings Modal */}
      {showApiKeyModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <Key size={20} className="text-indigo-600" />
                Gemini API 설정
              </h3>
              <button
                onClick={() => setShowApiKeyModal(false)}
                className="text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  API Key
                </label>
                <input
                  type="password"
                  value={tempApiKey}
                  onChange={(e) => setTempApiKey(e.target.value)}
                  placeholder="AIza..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
                <p className="text-xs text-slate-500 mt-1">
                  <a
                    href="https://aistudio.google.com/app/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-indigo-600 hover:underline"
                  >
                    Google AI Studio
                  </a>
                  에서 API 키를 발급받으세요.
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  모델 선택
                </label>
                <select
                  value={geminiModel}
                  onChange={handleModelChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                >
                  <option value="gemini-2.0-flash-exp">Gemini 2.0 Flash (Experimental)</option>
                  <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
                </select>
                <p className="text-xs text-slate-500 mt-1">
                  분반 알고리즘에 사용할 Gemini 모델을 선택하세요.
                </p>
              </div>

              {/* API Test Result */}
              {apiTestResult && (
                <div className={`p-3 rounded-lg text-sm ${
                  apiTestResult.success
                    ? 'bg-green-50 border border-green-200 text-green-800'
                    : 'bg-red-50 border border-red-200 text-red-800'
                }`}>
                  <div className="flex items-center gap-2">
                    {apiTestResult.success ? (
                      <span className="text-green-600 font-bold">✓</span>
                    ) : (
                      <span className="text-red-600 font-bold">✗</span>
                    )}
                    <span className="font-medium">{apiTestResult.message}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => {
                  setShowApiKeyModal(false);
                  setTempApiKey('');
                  setApiTestResult(null);
                }}
                className="flex-1 px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 transition-colors text-sm font-medium"
                disabled={isTestingApi}
              >
                취소
              </button>
              <button
                onClick={handleTestAndSaveApiKey}
                disabled={isTestingApi || !tempApiKey.trim()}
                className={`flex-1 px-4 py-2 rounded-lg transition-colors text-sm font-medium ${
                  isTestingApi || !tempApiKey.trim()
                    ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                    : 'bg-indigo-600 text-white hover:bg-indigo-700'
                }`}
              >
                {isTestingApi ? '테스트 중...' : '테스트 후 저장'}
              </button>
            </div>
          </div>
        </div>
      )}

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
