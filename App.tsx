import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { DndContext, DragOverlay, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { Download, Eye, EyeOff, FileSpreadsheet, Info, RefreshCw, ShieldCheck, Shuffle, Upload, X } from 'lucide-react';
import type { Student } from './types';
import { generateClassrooms, generateMockStudents } from './utils';
import { parseAppFile } from './rosterFile';
import { buildWorkSessionWorkbook } from './workSession';
import { isCountedStudent } from './assignmentPolicy';
import { isSupportQuotaCode, requireFeasibleSupportQuota, supportQuotaMessage, supportQuotaStatus } from './supportQuota';
import { clearLegacyCredentials, validateAssignment } from './privacy';
import { ClassColumn } from './components/ClassColumn';
import { ClassBoardNavigation } from './components/ClassBoardNavigation';
import { StudentCard } from './components/StudentCard';
import { applyAssignmentResult, prepareAssignmentTask } from './assignmentProtocol';
import { installPrivacyGuard } from './privacyGuard';
import { lockedPlacementError, moveStudentManually, resetUnlockedPlacements, setPriorityPlacement } from './placements';
import { PriorityPlacementDialog } from './components/PriorityPlacementDialog';

const App: React.FC = () => {
  const [students, setStudents] = useState<Student[]>([]);
  const [classCount, setClassCount] = useState(4);
  const [reduction, setReduction] = useState(2);
  const [privacyMode, setPrivacyMode] = useState(false);
  const [highlightDuplicates, setHighlightDuplicates] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [credentialsCleared, setCredentialsCleared] = useState(true);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showPriority, setShowPriority] = useState(false);
  const [showSave, setShowSave] = useState(false);
  const [saveAcknowledged, setSaveAcknowledged] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const boardRef = useRef<HTMLElement>(null);
  const classRowRef = useRef<HTMLDivElement>(null);
  const revision = useRef(0);
  const workerRef = useRef<Worker | null>(null);
  const downloadUrls = useRef(new Set<string>());
  const classrooms = useMemo(() => generateClassrooms(classCount), [classCount]);
  const unassignedClassroom = { id: 'unassigned', name: '미배정 학생' };
  const validation = useMemo(() => validateAssignment(students, classrooms, reduction), [students, classrooms, reduction]);
  const quota = useMemo(() => supportQuotaStatus(students, classrooms, reduction), [students, classrooms, reduction]);
  const activeStudent = students.find(s => s.id === activeId);
  const countedStudents = students.filter(isCountedStudent);
  const lockedCount = students.filter(s => s.placementLocked).length;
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
    setPrivacyMode(false);
    setShowAnalysis(false);
    setShowSave(false);
    setSaveAcknowledged(false);
    setShowHelp(false);
    setShowPriority(false);
    if (inputRef.current) inputRef.current.value = '';
    releaseDownloads();
    setCredentialsCleared(clearLegacyCredentials());
    setStatus('작업 데이터를 비웠습니다. 원본 파일과 이미 다운로드한 파일은 기기에 남습니다.');
  };

  useEffect(() => {
    if (!students.length) return;
    const mask = () => {
      // Commit before a restored-page/print snapshot can show the previous details.
      flushSync(() => {
        setPrivacyMode(true);
        setShowAnalysis(false);
        setShowSave(false);
        setSaveAcknowledged(false);
        setShowPriority(false);
        setActiveId(null);
      });
    };
    return installPrivacyGuard({ windowTarget: window, documentTarget: document, onMask: mask });
  }, [students.length]);

  useEffect(() => {
    setCredentialsCleared(clearLegacyCredentials());
    return () => {
      revision.current++;
      workerRef.current?.terminate();
      workerRef.current = null;
      releaseDownloads();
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

  const download = (content: BlobPart, filename: string, type: string) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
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

  const downloadTemplate = () => {
    const link = document.createElement('a');
    link.href = `${import.meta.env.BASE_URL}templates/${encodeURIComponent('반편성_양식.xlsx')}`;
    link.download = '반편성_양식.xlsx';
    document.body.append(link);
    link.click();
    link.remove();
  };

  const saveWork = () => {
    if (busy || !students.length || !saveAcknowledged) return;
    try {
      const bytes = buildWorkSessionWorkbook({ students, classCount, reduction, highlightDuplicates, privacyMode });
      download(new Uint8Array(bytes).buffer, '반편성_저장.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      setShowSave(false);
      setSaveAcknowledged(false);
      setStatus('엑셀 파일을 저장했습니다. 파일의 편성결과를 확인하거나 ‘파일 불러오기’로 이어서 작업하세요. 파일을 안전하게 보관하세요.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '작업 저장에 실패했습니다. 현재 작업은 유지됩니다.');
      setShowSave(false);
      setSaveAcknowledged(false);
    }
  };

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    cancelPending();
    const currentRevision = revision.current;
    setBusy(true);
    setShowAnalysis(false);
    setShowPriority(false);
    setShowSave(false);
    setSaveAcknowledged(false);
    setStatus('기기 안에서 파일을 읽는 중입니다.');
    try {
      const parsed = await parseAppFile(file);
      if (revision.current !== currentRevision) return;
      if (parsed.kind === 'session') {
        const session = parsed.session;
        setStudents(session.students);
        setClassCount(session.classCount);
        setReduction(session.reduction);
        setHighlightDuplicates(session.highlightDuplicates);
        setPrivacyMode(session.privacyMode);
        const assigned = session.students.filter(s => s.assignedClassId).length;
        const locked = session.students.filter(s => s.placementLocked).length;
        setStatus(`작업을 복원했습니다. 전체 ${session.students.length}명 · 배정 ${assigned}명 · 고정 ${locked}명. ‘저장·다운로드’를 누르면 현재 배정 그대로 최신 엑셀 양식으로 저장됩니다.`);
      } else {
        const pinnedError = lockedPlacementError(parsed.students, classrooms);
        if (pinnedError) throw new Error(pinnedError);
        setStudents(parsed.students);
        setPrivacyMode(false);
        setStatus(`${parsed.students.length}명을 불러왔습니다. 자동 분반을 실행하세요.`);
      }
    } catch (error) {
      if (revision.current !== currentRevision) return;
      setStatus(error instanceof Error ? error.message : '명단 파일을 읽지 못했습니다. 양식을 확인하세요.');
    } finally {
      if (revision.current === currentRevision) setBusy(false);
    }
  };

  const autoAssign = () => {
    if (!students.length) return;
    const pinnedError = lockedPlacementError(students, classrooms);
    if (pinnedError) { setStatus(pinnedError); return; }
    try { requireFeasibleSupportQuota(students, classrooms, reduction); }
    catch (error) { setStatus(error instanceof Error ? error.message : '0순위 반별 정원을 확인하세요. 기존 작업은 유지합니다.'); return; }
    cancelPending();
    setShowPriority(false);
    setShowAnalysis(false);
    const currentRevision = revision.current;
    setBusy(true);
    setStatus('외부 전송 없이 이 브라우저에서 분반을 계산하는 중입니다.');
    try {
      const worker = new Worker(new URL('./assignment.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      const fail = () => {
        if (revision.current !== currentRevision) return;
        revision.current++;
        worker.terminate();
        workerRef.current = null;
        setBusy(false);
        setStatus('분반 계산에 실패했습니다. 기존 명단을 유지합니다.');
      };
      worker.onmessage = (event: MessageEvent<unknown>) => {
        if (revision.current !== currentRevision) return;
        revision.current++;
        worker.terminate();
        workerRef.current = null;
        setBusy(false);
        const payload = event.data as { failed?: unknown; quotaCode?: unknown } | null;
        if (payload && typeof payload === 'object' && payload.failed && isSupportQuotaCode(payload.quotaCode)) {
          setStatus(supportQuotaMessage(payload.quotaCode));
          return;
        }
        const result = applyAssignmentResult(students, classrooms, event.data, reduction);
        if (!result) {
          setStatus('분반 결과 검증에 실패했습니다. 기존 명단을 유지합니다.');
          return;
        }
        setStudents(result);
        setStatus('로컬 분반이 완료되었습니다. 0순위 인원 조건을 충족했습니다. 남은 편차는 상세 검증에서 확인할 수 있습니다.');
      };
      worker.onerror = event => {
        event.preventDefault();
        fail();
      };
      worker.onmessageerror = fail;
      worker.postMessage(prepareAssignmentTask(students, classrooms, reduction));
    } catch {
      workerRef.current?.terminate();
      workerRef.current = null;
      setBusy(false);
      setStatus('이 브라우저에서 분반 작업을 시작하지 못했습니다. 최신 브라우저를 사용하세요.');
    }
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    if (busy || !over || !['unassigned', ...classrooms.map(c => c.id)].includes(String(over.id))) return;
    setStudents(prev => moveStudentManually(prev, String(active.id), over.id === 'unassigned' ? null : String(over.id), classrooms));
    setStatus(over.id === 'unassigned' ? '학생을 미배정으로 되돌렸습니다.' : '학생을 이동했습니다. 다음 자동 분반에서도 유지하려면 ‘우선 배치 · 고정’에서 지정하세요.');
  };

  const changeClassCount = (value: number) => {
    if (!Number.isInteger(value) || value < 2 || value > 30) return;
    const pinnedError = lockedPlacementError(students, generateClassrooms(value));
    if (pinnedError) { setStatus('우선 배치한 반을 삭제할 수 없습니다. 해당 학생의 고정을 먼저 해제하세요.'); return; }
    cancelPending();
    setClassCount(value);
    setStudents(resetUnlockedPlacements);
    setStatus('우선 배치는 유지하고 나머지 배정을 해제했습니다. 새 반 수로 자동 분반을 실행하세요.');
  };

  const placePriority = (id: string, classId: string | null) => {
    if (busy || (classId && !classrooms.some(c => c.id === classId))) return;
    cancelPending();
    setStudents(prev => setPriorityPlacement(prev, id, classId, classrooms));
    setStatus(classId ? '우선 배치를 고정했습니다. 자동 분반은 이 학생의 반을 유지합니다.' : '고정을 해제했습니다. 다음 자동 분반 때 다시 배정합니다.');
  };
  const unlockPlacement = (id: string) => {
    const student = students.find(s => s.id === id);
    if (!student?.placementLocked) return;
    placePriority(id, null);
  };

  return (
    <div className="min-h-screen flex flex-col text-slate-900">
      <header className="bg-white border-b border-slate-200 shadow-sm no-print">
        <div className="max-w-screen-2xl mx-auto p-4 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-indigo-700 mr-auto">ClassMixer</h1>
          <span className="flex items-center gap-2 rounded-lg bg-emerald-50 text-emerald-800 px-3 py-2 text-sm"><ShieldCheck size={18} /> 브라우저 내 처리 · API 키 불필요</span>
          <button className="control" onClick={() => setShowHelp(true)}><Info size={16} /> 사용법</button>
          <button className={`control ${privacyMode ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-100 text-amber-950'}`} aria-pressed={privacyMode} onClick={() => {
            setPrivacyMode(prev => !prev); setShowAnalysis(false); setShowPriority(false); setActiveId(null);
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
          <input ref={inputRef} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="hidden" onChange={upload} aria-label="학생 명단 또는 저장한 엑셀 파일" />
          <button className="control" disabled={busy} onClick={() => inputRef.current?.click()}><Upload size={16} /> 파일 불러오기</button>
          <button className="control" disabled={busy} onClick={() => {
            cancelPending(); setStudents(generateMockStudents(100)); setPrivacyMode(false); setShowAnalysis(false); setShowPriority(false);
            setStatus('가상 학생 100명을 생성했습니다. 자동 분반을 실행하세요.');
          }}><RefreshCw size={16} /> 예시 데이터 생성</button>
          <button className="control" onClick={downloadTemplate}><FileSpreadsheet size={16} /> 양식 받기</button>
          <button className="control" disabled={busy || !students.length} onClick={() => { setSaveAcknowledged(false); setShowSave(true); }}><Download size={16} /> 저장·다운로드</button>
          <button className="control" disabled={busy || !students.length} onClick={() => setShowPriority(true)}>우선 배치 · 고정 ({lockedCount}명)</button>
          <button className="control bg-indigo-600 text-white" disabled={busy || !students.length} onClick={autoAssign}>
            <Shuffle size={16} /> {busy ? '처리 중…' : '자동 분반 실행'}
          </button>
          <button className="control text-red-700" onClick={clearWork}>작업 종료 · 데이터 비우기</button>
        </div>
      </header>

      <section className="max-w-screen-2xl w-full mx-auto px-4 pt-4 space-y-3 no-print">
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-900">
          학생 명단은 외부로 전송하거나 자동 저장하지 않습니다. 새로고침하거나 창을 닫기 전에 ‘저장·다운로드’로 엑셀 파일을 저장하세요. 저장한 파일은 ‘파일 불러오기’로 이어서 사용할 수 있습니다.
          가림 모드는 화면 노출을 줄이는 기능이며, 탭을 벗어나거나 5분 동안 조작하지 않으면 자동으로 켜집니다.
        </div>
        {!credentialsCleared && <div role="alert" className="bg-amber-50 border border-amber-300 rounded-xl p-4">
          브라우저 설정으로 기존 API 키 저장소를 지우지 못했습니다. 이전에 사용한 키는 발급처에서 폐기하고 이 사이트의 저장 데이터를 삭제하세요.
          <button className="control mt-2" onClick={() => setCredentialsCleared(clearLegacyCredentials())}>기존 키 저장소 정리 재시도</button>
        </div>}
        <p role="status" className="text-sm text-slate-700 min-h-5">{status}</p>
        {students.length > 0 && <div className="rounded-xl border bg-white p-4 text-sm space-y-2">
          <p>재학생 {countedStudents.length}명 · 인원 제외 {students.length - countedStudents.length}명 · 전체 명단 {students.length}명</p>
          <p>재학생 배정 {countedStudents.filter(s => s.assignedClassId).length}명 · 미배정 {countedStudents.filter(s => !s.assignedClassId).length}명</p>
          <p className={quota.satisfied ? 'text-emerald-800' : 'text-amber-900'}>0순위: 재학생 수 + 도움 학생 수 × 지원 감축 = 반별 {quota.minimum === quota.maximum ? quota.minimum : `${quota.minimum}~${quota.maximum}`}명. {quota.complete ? quota.satisfied ? '인원 조건 충족' : '인원 조건 미충족' : '배정 후 검증합니다.'}</p>
          {quota.remainder > 0 && <p>정수 배분 나머지 {quota.remainder}명: {quota.remainder}개 반은 {quota.maximum}명, 나머지 반은 {quota.minimum}명으로 맞춥니다.</p>}
          <p>우선 배치 고정 {lockedCount}명 · 자동 분반은 고정 학생을 이동시키지 않습니다.</p>
          {validation.errors.map(error => <p key={error} className="text-amber-800">{error}</p>)}
          {quota.satisfied && validation.warnings.length > 0 && <p>비고·이전 학급별 남녀·A/B/C에 편차가 있어도 0순위 인원 조건을 충족하면 편성을 완료할 수 있습니다.</p>}
          <p>검토할 참고 사항 {validation.warnings.length}개. 최종 결과는 담당자가 확인하세요.</p>
          <button className="control" disabled={privacyMode} onClick={() => setShowAnalysis(prev => !prev)}>
            {privacyMode ? '상세 검증은 가림 해제 후 확인' : showAnalysis ? '상세 검증 닫기' : '상세 검증 보기'}
          </button>
          {showAnalysis && !privacyMode && <ul className="list-disc pl-5 space-y-1">
            {validation.warnings.length ? validation.warnings.map(w => <li key={w}>{w}</li>) : <li>현재 검사 항목에서 큰 불균형이 없습니다.</li>}
          </ul>}
        </div>}
      </section>

      <main id="class-board" ref={boardRef} className="flex-1 overflow-x-auto p-4 student-board">
        {!students.length ? <div className="max-w-2xl mx-auto my-12 bg-white border rounded-2xl p-8 space-y-4">
          <h2 className="text-xl font-bold">학생 명단을 기기 안에서 처리하세요</h2>
          <p>양식에 맞춘 엑셀(.xlsx) 또는 CSV를 불러온 뒤 자동 분반을 실행하세요. API 키와 인터넷을 통한 AI 요청이 필요하지 않습니다.</p>
          <p>이전에 저장한 엑셀이 있으면 ‘파일 불러오기’로 명단·배정반·고정 상태와 설정을 복원하세요.</p>
          <p className="text-sm text-slate-600">이름·성별·그룹과 필요한 분류만 사용하세요. 주민등록번호, 연락처, 상담 기록, 상세한 가정 사정은 입력하지 마세요.</p>
          <p className="text-sm text-slate-600">인터넷을 끊고 사용하려면 로컬 실행 배포본을 이용하세요. 웹페이지를 처음 여는 과정에는 호스팅 접속 기록이 남을 수 있습니다.</p>
        </div> :
          <DndContext sensors={sensors} onDragStart={e => !busy && setActiveId(String(e.active.id))} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
            <div ref={classRowRef} className="flex gap-5 min-w-max justify-center" aria-busy={busy}>
              <ClassColumn classroom={unassignedClassroom}
                students={students.filter(s => !s.assignedClassId)} privacyMode={privacyMode}
                disabled={busy} onUnlock={unlockPlacement}
                highlightDuplicates={highlightDuplicates && !privacyMode} specialEdReduction={reduction} />
              {classrooms.map(cls => <ClassColumn key={cls.id} classroom={cls}
                students={students.filter(s => s.assignedClassId === cls.id)} privacyMode={privacyMode}
                disabled={busy} onUnlock={unlockPlacement}
                highlightDuplicates={highlightDuplicates && !privacyMode} specialEdReduction={reduction} />)}
            </div>
            <DragOverlay>{activeStudent && <StudentCard student={activeStudent} privacyMode={privacyMode} />}</DragOverlay>
          </DndContext>}
      </main>
      {students.length > 0 && <ClassBoardNavigation boardRef={boardRef} rowRef={classRowRef} classrooms={[unassignedClassroom, ...classrooms]} />}
      <p className="print-notice p-8">학생 정보 보호를 위해 작업 화면은 인쇄하지 않습니다. 담당자 검토 후 저장한 엑셀의 개인정보를 안전하게 관리하세요.</p>

      {showPriority && <PriorityPlacementDialog students={students} classrooms={classrooms} privacyMode={privacyMode}
        onClose={() => setShowPriority(false)} onReveal={() => setPrivacyMode(false)} onPlace={placePriority}
        onClearLocks={() => {
          cancelPending(); setStudents(prev => prev.map(s => ({ ...s, placementLocked: false })));
          setStatus('우선 배치 고정을 모두 해제했습니다. 다음 자동 분반에서 전체 학생을 다시 계산합니다.');
        }} />}

      {showSave && <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print" role="dialog" aria-modal="true" aria-labelledby="save-title">
        <div className="bg-white rounded-2xl p-6 max-w-lg w-full space-y-4">
          <div className="flex justify-between items-center"><h2 id="save-title" className="text-xl font-bold">엑셀 저장·다운로드</h2>
            <button aria-label="저장·다운로드 닫기" onClick={() => { setShowSave(false); setSaveAcknowledged(false); }}><X /></button></div>
          <p className="text-sm">학생 {students.length}명의 명단과 작업 설정을 저장합니다. ‘편성결과’에는 유급 학생을 제외하고 ‘우선배치고정’ 왼쪽에 비고를 표시합니다. 전출·유예·면제 학생은 각 반의 뒷번호를 받으므로 이전 파일과 진급번호가 달라질 수 있습니다.</p>
          {!quota.satisfied && <p className="text-sm text-amber-900">현재 0순위 인원 조건을 충족하지 않아 검토 중인 초안으로 저장합니다. 최종 편성 전에 자동 분반과 인원 검증을 완료하세요.</p>}
          <p className="text-sm bg-amber-50 text-amber-900 p-3 rounded-lg">작업 파일은 암호화되지 않은 엑셀 파일이며 가림을 켜도 실명이 포함됩니다. 학교가 정한 안전한 위치에 보관하세요. 파일은 서버로 전송하지 않습니다.</p>
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={saveAcknowledged} onChange={e => setSaveAcknowledged(e.target.checked)} />개인정보가 포함된 작업 파일을 안전하게 보관하겠습니다.</label>
          <button className="control bg-indigo-600 text-white" disabled={!saveAcknowledged || busy} onClick={saveWork}><Download size={16} /> 엑셀 파일 저장</button>
        </div>
      </div>}

      {showHelp && <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <div className="bg-white rounded-2xl p-6 max-w-xl w-full max-h-[90vh] overflow-y-auto space-y-4">
          <div className="flex justify-between"><h2 id="help-title" className="text-xl font-bold">ClassMixer 사용법</h2><button aria-label="사용법 닫기" onClick={() => setShowHelp(false)}><X /></button></div>
          <ol className="list-decimal pl-5 space-y-3">
            <li>‘양식 받기’로 받은 양식에 학년, 학급, 번호를 각각 다른 열로 입력하고 이름, 성별, A/B/C 그룹을 채웁니다. 비고가 여러 개면 같은 셀에 ‘쌍둥이, 학습부진’처럼 쉼표로 구분해 입력하세요. 작성한 엑셀(.xlsx) 또는 기존 CSV를 ‘파일 불러오기’로 선택합니다.</li>
            <li>진급 반 수와 지원 감축값을 정합니다. 지원 감축은 도움반 학생 1명당 추가로 고려하는 인원입니다.</li>
            <li>전출·유예·면제·유급 중 하나라도 있으면 인원과 비고 배분에서 제외합니다. 쌍둥이 표시는 비고 배분에 영향을 주지 않으며, 함께 적은 학습부진 등의 항목은 반영합니다. 도움·학습·가정·관계·적응·학생선수는 비고 배분 대상 인원에 학생당 한 번, 해당하는 분류마다 한 번씩 계산합니다.</li>
            <li>0순위는 필수 정원입니다. 재학생 수에 도움 학생 수 × 지원 감축을 더한 인원을 모든 반에 동일하게 맞추며, 나눗셈 나머지가 있을 때만 1명 차이를 둡니다. 정원을 지킨 상태에서 1) 비고 2) 이전 학급별 남녀 3) 이전 학급별 A/B/C 순으로 편차를 줄입니다. 1~3순위에 남은 차이는 상세 검증에서 확인할 수 있습니다.</li>
            <li>명단을 불러온 뒤 ‘우선 배치 · 고정’에서 먼저 배치할 학생의 반을 선택합니다. 기본 양식에는 분리그룹과 우선배치반 열을 넣지 않습니다.</li>
            <li>자동 분반은 설정창이나 CSV에서 우선 배치로 지정한 학생만 고정합니다. 나머지 학생은 고정 표시 없이 배정됩니다. 일반 카드 드래그는 고정하지 않습니다. 고정된 학생을 옮기려면 먼저 고정을 해제하세요.</li>
            <li>가림을 해제해 상세 검증과 반별 현황을 확인합니다. 카드를 드래그해 수동 조정할 수 있습니다.</li>
            <li>쌍둥이 등 함께 배정하면 안 되는 학생은 담당자가 관계를 확인하고 서로 다른 반에 우선 배치하세요. 조건이 충돌하면 검증 경고가 표시됩니다.</li>
            <li>‘편성결과’에는 현재 학급과 번호가 ‘1-3’처럼 표시됩니다. ‘진급반 조회’는 현재 학년·학급·번호 순으로 정렬됩니다. 두 탭 모두 진급반은 ‘가’, 진급번호는 ‘3’처럼 따로 표시합니다.</li>
            <li>비고에 유급이 있으면 ‘편성결과’에서 제외하고, ‘진급반 조회’의 진급반과 진급번호는 비워 둡니다. 학생명단과 비고는 보존됩니다.</li>
            <li>각 반에서 전출·유예·면제 중 하나라도 비고에 있는 학생에게는 맨 뒷번호를 줍니다. 다른 학생들을 먼저 가나다순으로 정렬하고, 뒷번호를 받는 학생들도 가나다순으로 정렬합니다.</li>
            <li>이전 버전에서 저장한 엑셀은 ‘파일 불러오기’로 명단·배정·고정·설정을 복원하세요. 다시 분반할 필요 없이 ‘저장·다운로드’를 누르면 최신 양식으로 저장됩니다. 원본과 저장 파일은 안전하게 관리하세요.</li>
          </ol>
          <p className="text-sm text-slate-600">기존 버전에서 입력한 API 키는 더 이상 사용하지 않으며 저장소에서 삭제를 시도합니다. 이미 노출되었을 수 있는 키는 발급처에서 폐기·재발급하세요.</p>
        </div>
      </div>}
      <footer className="bg-white border-t p-4 text-center text-sm text-slate-600 no-print">Developed by 청계초 조영석 · 학생 명단 로컬 처리</footer>
    </div>
  );
};
export default App;

