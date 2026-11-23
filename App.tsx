import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DndContext, DragOverlay, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { Download, Eye, EyeOff, FileSpreadsheet, Info, RefreshCw, ShieldCheck, Shuffle, Upload, X } from 'lucide-react';
import type { Student } from './types';
import { generateClassrooms, generateMockStudents } from './utils';
import { parseCSV } from './csv';
import { buildResultCSV, clearLegacyCredentials, csvCell, validateAssignment } from './privacy';
import { ClassColumn } from './components/ClassColumn';
import { StudentCard } from './components/StudentCard';

const App: React.FC = () => {
  const [students, setStudents] = useState<Student[]>([]);
  const [classCount, setClassCount] = useState(4);
  const [reduction, setReduction] = useState(2);
  const [privacyMode, setPrivacyMode] = useState(true);
  const [highlightDuplicates, setHighlightDuplicates] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [credentialsCleared, setCredentialsCleared] = useState(true);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [exportMode, setExportMode] = useState<'code' | 'internal'>('code');
  const [exportAcknowledged, setExportAcknowledged] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const workerRef = useRef<Worker | null>(null);
  const downloadUrls = useRef(new Set<string>());
  const classrooms = useMemo(() => generateClassrooms(classCount), [classCount]);
  const validation = useMemo(() => validateAssignment(students, classrooms, reduction), [students, classrooms, reduction]);
  const activeStudent = students.find(s => s.id === activeId);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 10 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );

  const releaseDownloads = () => {
    downloadUrls.current.forEach(url => URL.revokeObjectURL(url));
    downloadUrls.current.clear();
  };
  const cancelPending = () => {
    revision.current++;
    workerRef.current?.terminate();
    workerRef.current = null;
    setBusy(false);
    setActiveId(null);
  };
  const clearWork = () => {
    cancelPending();
    setStudents([]);
    setPrivacyMode(true);
    setShowAnalysis(false);
    setShowExport(false);
    setExportMode('code');
    setExportAcknowledged(false);
    setShowHelp(false);
    if (inputRef.current) inputRef.current.value = '';
    releaseDownloads();
    setCredentialsCleared(clearLegacyCredentials());
    setStatus('작업 데이터를 비웠습니다. 원본 파일과 이미 다운로드한 파일은 기기에 남습니다.');
  };

  useEffect(() => {
    setCredentialsCleared(clearLegacyCredentials());
    let timer: ReturnType<typeof setTimeout>;
    const mask = () => {
      setPrivacyMode(true);
      setShowAnalysis(false);
      setShowExport(false);
      setActiveId(null);
    };
    const restartTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(mask, 5 * 60 * 1000);
    };
    const onVisibility = () => { if (document.hidden) mask(); };
    window.addEventListener('blur', mask);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('pointerdown', restartTimer);
    document.addEventListener('keydown', restartTimer);
    restartTimer();
    return () => {
      clearTimeout(timer);
      workerRef.current?.terminate();
      releaseDownloads();
      window.removeEventListener('blur', mask);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('pointerdown', restartTimer);
      document.removeEventListener('keydown', restartTimer);
    };
  }, []);

  useEffect(() => {
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    if (students.length) window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [students.length]);

  const download = (content: string, filename: string) => {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8;' }));
    downloadUrls.current.add(url);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      downloadUrls.current.delete(url);
    }, 1000);
  };

  const downloadTemplate = () => download(
    '\uFEFF' + [
      ['현학년', '현학급-현번호', '이름', '성별(남/여)', '그룹(A/B/C)', '비고(전출/유예/면제/유급/도움/학습/쌍둥이/가정/관계/적응)', '분리그룹'],
      ['3', '1-1', '예시학생가', '남', 'A', '', ''],
      ['3', '1-2', '예시학생나', '여', 'B', '', ''],
    ].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n',
    '반편성_양식.csv',
  );

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    cancelPending();
    const currentRevision = revision.current;
    setBusy(true);
    setShowAnalysis(false);
    setShowExport(false);
    setPrivacyMode(true);
    setStatus('기기 안에서 CSV를 읽는 중입니다.');
    try {
      const parsed = await parseCSV(file);
      if (revision.current !== currentRevision) return;
      setStudents(parsed);
      setStatus(`${parsed.length}명을 불러왔습니다. 자동 분반을 실행하세요.`);
    } catch (error) {
      if (revision.current !== currentRevision) return;
      setStatus(error instanceof Error ? error.message : 'CSV를 읽지 못했습니다. 양식을 확인하세요.');
    } finally {
      if (revision.current === currentRevision) setBusy(false);
    }
  };

  const autoAssign = () => {
    if (!students.length) return;
    cancelPending();
    const currentRevision = revision.current;
    setBusy(true);
    setStatus('외부 전송 없이 이 브라우저에서 분반을 계산하는 중입니다.');
    try {
      const worker = new Worker(new URL('./assignment.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      worker.onmessage = (event: MessageEvent<{ students?: Student[]; failed?: boolean }>) => {
        if (revision.current !== currentRevision) return;
        worker.terminate();
        workerRef.current = null;
        setBusy(false);
        const result = event.data.students;
        const originalIds = new Set(students.map(s => s.id));
        if (event.data.failed || !result || result.length !== students.length ||
            result.some(s => !originalIds.has(s.id)) ||
            validateAssignment(result, classrooms, reduction).errors.length) {
          setStatus('분반 결과 검증에 실패했습니다. 기존 명단을 유지합니다.');
          return;
        }
        setStudents(result);
        setStatus('로컬 분반이 완료되었습니다. 검증 결과를 확인한 뒤 담당자가 최종 확정하세요.');
      };
      worker.onerror = () => {
        if (revision.current !== currentRevision) return;
        worker.terminate();
        workerRef.current = null;
        setBusy(false);
        setStatus('분반 계산에 실패했습니다. 기존 명단을 유지합니다.');
      };
      worker.postMessage({ students, classrooms, reduction });
    } catch {
      setBusy(false);
      setStatus('이 브라우저에서 분반 작업을 시작하지 못했습니다. 최신 브라우저를 사용하세요.');
    }
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    if (busy || !over || !['unassigned', ...classrooms.map(c => c.id)].includes(String(over.id))) return;
    setStudents(prev => prev.map(s => s.id === active.id
      ? { ...s, assignedClassId: over.id === 'unassigned' ? null : String(over.id) } : s));
    setStatus('수동 배정을 반영했습니다. 검증 결과를 다시 확인하세요.');
  };

  const changeClassCount = (value: number) => {
    if (!Number.isInteger(value) || value < 2 || value > 30) return;
    cancelPending();
    setClassCount(value);
    setStudents(prev => prev.map(s => ({ ...s, assignedClassId: null })));
    setStatus('진급 반 수를 변경하여 기존 배정을 해제했습니다. 자동 분반을 다시 실행하세요.');
  };

  return (
    <div className="min-h-screen flex flex-col text-slate-900">
      <header className="bg-white border-b border-slate-200 shadow-sm no-print">
        <div className="max-w-screen-2xl mx-auto p-4 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-indigo-700 mr-auto">ClassMixer</h1>
          <span className="flex items-center gap-2 rounded-lg bg-emerald-50 text-emerald-800 px-3 py-2 text-sm"><ShieldCheck size={18} /> 로컬 전용 · API 키 불필요</span>
          <button className="control" onClick={() => setShowHelp(true)}><Info size={16} /> 사용법</button>
          <button className="control" aria-pressed={privacyMode} onClick={() => {
            setPrivacyMode(prev => !prev); setShowAnalysis(false); setActiveId(null);
          }}>
            {privacyMode ? <EyeOff size={16} /> : <Eye size={16} />}
            {privacyMode ? '개인정보 가림 켜짐' : '개인정보 가림 꺼짐'}
          </button>
        </div>
        <div className="max-w-screen-2xl mx-auto px-4 pb-4 flex flex-wrap gap-3 items-center">
          <label className="control">진급 반 수
            <input aria-label="진급 반 수" type="number" min={2} max={30} value={classCount}
              onChange={e => changeClassCount(Number(e.target.value))} className="w-16 rounded border p-1" />
          </label>
          <label className="control">지원 감축
            <input aria-label="지원 감축" type="number" min={0} max={10} value={reduction}
              onChange={e => {
                const value = Number(e.target.value);
                if (!Number.isInteger(value) || value < 0 || value > 10) return;
                cancelPending(); setReduction(value);
                setStatus('감축값을 변경했습니다. 새 기준으로 자동 분반을 다시 실행하세요.');
              }} className="w-14 rounded border p-1" />
          </label>
          <label className="control">
            <input type="checkbox" checked={highlightDuplicates} onChange={e => setHighlightDuplicates(e.target.checked)} />
            동명이인 강조
          </label>
          <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={upload} aria-label="학생 CSV 파일" />
          <button className="control" disabled={busy} onClick={() => inputRef.current?.click()}><Upload size={16} /> CSV 불러오기</button>
          <button className="control" disabled={busy} onClick={() => {
            cancelPending(); setStudents(generateMockStudents(100)); setPrivacyMode(true); setShowAnalysis(false); setShowExport(false);
            setStatus('가상 학생 100명을 생성했습니다. 자동 분반을 실행하세요.');
          }}><RefreshCw size={16} /> 예시 데이터 생성</button>
          <button className="control" onClick={downloadTemplate}><FileSpreadsheet size={16} /> 양식 받기</button>
          <button className="control bg-indigo-600 text-white" disabled={busy || !students.length} onClick={autoAssign}>
            <Shuffle size={16} /> {busy ? '처리 중…' : '자동 분반 실행'}
          </button>
          <button className="control" disabled={busy || !students.length || !!validation.errors.length} onClick={() => {
            setExportMode('code'); setExportAcknowledged(false); setShowExport(true);
          }}><Download size={16} /> 결과 다운로드</button>
          <button className="control text-red-700" onClick={clearWork}>작업 종료 · 데이터 비우기</button>
        </div>
      </header>

      <section className="max-w-screen-2xl w-full mx-auto px-4 pt-4 space-y-3 no-print">
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-900">
          학생 명단은 외부로 전송하거나 자동 저장하지 않습니다. 새로고침하거나 창을 닫으면 작업은 사라집니다.
          가림 모드는 화면 노출을 줄이는 기능이며, 탭을 벗어나거나 5분 동안 조작하지 않으면 자동으로 켜집니다.
        </div>
        {!credentialsCleared && <div role="alert" className="bg-amber-50 border border-amber-300 rounded-xl p-4">
          브라우저 설정으로 기존 API 키 저장소를 지우지 못했습니다. 이전에 사용한 키는 발급처에서 폐기하고 이 사이트의 저장 데이터를 삭제하세요.
          <button className="control mt-2" onClick={() => setCredentialsCleared(clearLegacyCredentials())}>기존 키 저장소 정리 재시도</button>
        </div>}
        <p role="status" className="text-sm text-slate-700 min-h-5">{status}</p>
        {students.length > 0 && <div className="rounded-xl border bg-white p-4 text-sm space-y-2">
          <p>전체 {students.length}명 · 배정 {students.filter(s => s.assignedClassId).length}명 · 미배정 {students.filter(s => !s.assignedClassId).length}명</p>
          {validation.errors.map(error => <p key={error} className="text-amber-800">{error}</p>)}
          <p>검토할 배정 조건 {validation.warnings.length}개. 최종 결과는 담당자가 확인하세요.</p>
          <button className="control" disabled={privacyMode} onClick={() => setShowAnalysis(prev => !prev)}>
            {privacyMode ? '상세 검증은 가림 해제 후 확인' : showAnalysis ? '상세 검증 닫기' : '상세 검증 보기'}
          </button>
          {showAnalysis && !privacyMode && <ul className="list-disc pl-5 space-y-1">
            {validation.warnings.length ? validation.warnings.map(w => <li key={w}>{w}</li>) : <li>현재 검사 항목에서 큰 불균형이 없습니다.</li>}
          </ul>}
        </div>}
      </section>

      <main className="flex-1 overflow-x-auto p-4 student-board">
        {!students.length ? <div className="max-w-2xl mx-auto my-12 bg-white border rounded-2xl p-8 space-y-4">
          <h2 className="text-xl font-bold">학생 명단을 기기 안에서 처리하세요</h2>
          <p>양식에 맞춘 CSV를 불러온 뒤 자동 분반을 실행하세요. API 키와 인터넷을 통한 AI 요청이 필요하지 않습니다.</p>
          <p className="text-sm text-slate-600">이름·성별·그룹과 필요한 분류만 사용하세요. 주민등록번호, 연락처, 상담 기록, 상세한 가정 사정은 입력하지 마세요.</p>
          <p className="text-sm text-slate-600">인터넷을 끊고 사용하려면 로컬 실행 배포본을 이용하세요. 웹페이지를 처음 여는 과정에는 호스팅 접속 기록이 남을 수 있습니다.</p>
        </div> :
          <DndContext sensors={sensors} onDragStart={e => !busy && setActiveId(String(e.active.id))} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
            <div className="flex gap-5 min-w-max justify-center" aria-busy={busy}>
              <ClassColumn classroom={{ id: 'unassigned', name: '미배정 학생' }}
                students={students.filter(s => !s.assignedClassId)} privacyMode={privacyMode}
                highlightDuplicates={highlightDuplicates && !privacyMode} specialEdReduction={reduction} />
              {classrooms.map(cls => <ClassColumn key={cls.id} classroom={cls}
                students={students.filter(s => s.assignedClassId === cls.id)} privacyMode={privacyMode}
                highlightDuplicates={highlightDuplicates && !privacyMode} specialEdReduction={reduction} />)}
            </div>
            <DragOverlay>{activeStudent && <StudentCard student={activeStudent} privacyMode={privacyMode} />}</DragOverlay>
          </DndContext>}
      </main>
      <p className="print-notice p-8">학생 정보 보호를 위해 작업 화면은 인쇄하지 않습니다. 담당자 검토 후 필요한 항목만 CSV로 내보내세요.</p>

      {showExport && <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <div className="bg-white rounded-2xl p-6 max-w-lg w-full space-y-4">
          <div className="flex justify-between items-center"><h2 id="export-title" className="text-xl font-bold">내보낼 정보 확인</h2>
            <button aria-label="다운로드 닫기" onClick={() => setShowExport(false)}><X /></button></div>
          <label className="flex gap-2"><input type="radio" name="export" checked={exportMode === 'code'} onChange={() => { setExportMode('code'); setExportAcknowledged(false); }} /> 코드용: 학생코드 · 진급학년 · 진급반</label>
          <label className="flex gap-2"><input type="radio" name="export" checked={exportMode === 'internal'} onChange={() => { setExportMode('internal'); setExportAcknowledged(false); }} /> 업무용: 진급학년 · 진급반 · 진급번호 · 실명</label>
          <p className="text-sm">대상 {students.length}명. 성별·학력 그룹·비고·기존 반번호는 내보내지 않습니다.</p>
          <p className="text-sm text-amber-900 bg-amber-50 p-3 rounded-lg">
            CSV는 암호화되지 않은 파일입니다. 코드용도 다른 명단과 결합하면 학생을 알아볼 수 있으므로 공개 게시하지 마세요.
            코드는 이번에 불러온 작업에서만 유지됩니다.
          </p>
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={exportAcknowledged} onChange={e => setExportAcknowledged(e.target.checked)} />
            내보낼 항목을 확인했으며 학교가 정한 안전한 위치에 보관하겠습니다.</label>
          <button className="control bg-indigo-600 text-white" disabled={!exportAcknowledged} onClick={() => {
            if (validateAssignment(students, classrooms, reduction).errors.length) return;
            download(buildResultCSV(students, classrooms, exportMode), exportMode === 'code' ? '반편성_코드용.csv' : '반편성_업무용.csv');
            setShowExport(false);
            setExportAcknowledged(false);
            setStatus('결과 파일을 저장했습니다. 원본과 결과 파일의 보관·삭제는 별도로 관리하세요.');
          }}><Download size={16} /> CSV 저장</button>
        </div>
      </div>}

      {showHelp && <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <div className="bg-white rounded-2xl p-6 max-w-xl space-y-4">
          <div className="flex justify-between"><h2 id="help-title" className="text-xl font-bold">ClassMixer 사용법</h2><button aria-label="사용법 닫기" onClick={() => setShowHelp(false)}><X /></button></div>
          <ol className="list-decimal pl-5 space-y-3">
            <li>양식 CSV에 현학년, 현학급-현번호, 이름, 성별, A/B/C 그룹을 입력합니다. 비고는 양식의 분류만 사용합니다.</li>
            <li>진급 반 수와 지원 감축값을 정합니다. 지원 감축은 도움반 학생 1명당 추가로 고려하는 인원입니다.</li>
            <li>CSV를 불러오고 자동 분반을 실행합니다. 계산은 브라우저 안에서 수행합니다.</li>
            <li>가림을 해제해 상세 검증과 반별 현황을 확인합니다. 카드를 드래그해 수동 조정할 수 있습니다.</li>
            <li>함께 배정하면 안 되는 학생은 CSV의 선택 열 ‘분리그룹’에 같은 임의 코드(예: T1)를 입력하세요. 쌍둥이도 실제 쌍마다 다른 코드를 사용합니다. 조건이 충돌하면 검증 경고가 표시됩니다.</li>
            <li>내보낼 항목을 확인해 결과를 저장하고 작업 종료로 화면 데이터를 비웁니다. 원본과 다운로드 파일은 별도로 관리합니다.</li>
          </ol>
          <p className="text-sm text-slate-600">기존 버전에서 입력한 API 키는 더 이상 사용하지 않으며 저장소에서 삭제를 시도합니다. 이미 노출되었을 수 있는 키는 발급처에서 폐기·재발급하세요.</p>
        </div>
      </div>}
      <footer className="bg-white border-t p-4 text-center text-sm text-slate-600 no-print">Developed by 안양남초 조영석 · 학생 명단 로컬 처리</footer>
    </div>
  );
};
export default App;

