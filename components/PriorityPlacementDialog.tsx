import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { Classroom, Student } from '../types';
import { studentCode } from '../privacy';

interface Props {
  students: Student[];
  classrooms: Classroom[];
  privacyMode: boolean;
  onClose: () => void;
  onReveal: () => void;
  onPlace: (id: string, classId: string | null) => void;
  onClearLocks: () => void;
}

export function PriorityPlacementDialog({ students, classrooms, privacyMode, onClose, onReveal, onPlace, onClearLocks }: Props) {
  const [search, setSearch] = useState('');
  const matches = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return students.filter(student => {
      const visible = privacyMode ? studentCode(student)
        : [student.name, studentCode(student), `${student.currentGrade}-${student.currentClass}-${student.currentNumber}`].join(' ');
      return visible.toLocaleLowerCase().includes(query);
    });
  }, [students, search, privacyMode]);
  const fixed = students.filter(s => s.placementLocked).length;
  return <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print" role="dialog" aria-modal="true" aria-labelledby="priority-title">
    <div className="bg-white rounded-2xl p-5 max-w-5xl w-full max-h-[90vh] flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="priority-title" className="text-xl font-bold">우선 배치 · 고정</h2>
        <button aria-label="우선 배치 닫기" onClick={onClose}><X /></button>
      </div>
      <p className="text-sm">먼저 배치할 학생의 반을 선택하세요. 선택한 학생은 자동 분반을 다시 실행해도 해당 반에 고정됩니다. 나머지 학생은 고정 학생의 인원·성별·그룹을 반영해 배정합니다.</p>
      {privacyMode ? <div className="text-sm bg-emerald-50 rounded-lg p-3">
        현재 개인정보 가림 상태입니다. 학생 이름과 기존 학년·학급·번호로 찾으려면 가림을 해제하세요.
        <button className="control ml-2" onClick={onReveal}>이름으로 찾기 · 가림 해제</button>
      </div> : <p className="text-sm text-amber-900 bg-amber-50 rounded-lg p-3">실명이 표시되고 있습니다. 화면 공유에 주의하세요.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex-1 min-w-48 text-sm">학생 찾기
          <input className="border rounded-lg p-2 ml-2 w-full sm:w-72" aria-label="우선 배치 학생 검색"
            placeholder={privacyMode ? '학생 코드' : '이름 또는 학년-학급-번호'} value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <span className="text-sm font-medium">고정 {fixed}명</span>
        <button className="control" disabled={!fixed} onClick={onClearLocks}>우선 배치 모두 해제</button>
      </div>
      <div className="overflow-auto border rounded-xl">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-100"><tr>
            <th className="p-3">학생</th><th className="p-3">학년</th><th className="p-3">학급</th><th className="p-3">번호</th><th className="p-3">현재 배정</th><th className="p-3">우선 배치반</th>
          </tr></thead>
          <tbody>{matches.slice(0, 100).map(student => <tr key={student.id} className="border-t">
            <td className="p-3 max-w-64 break-all">{privacyMode ? studentCode(student) : student.name}</td>
            <td className="p-3">{privacyMode ? '—' : student.currentGrade}</td>
            <td className="p-3">{privacyMode ? '—' : student.currentClass}</td>
            <td className="p-3">{privacyMode ? '—' : student.currentNumber}</td>
            <td className="p-3">{classrooms.find(c => c.id === student.assignedClassId)?.name ?? '미배정'}</td>
            <td className="p-3"><select className="border rounded p-2" aria-label={`${privacyMode ? studentCode(student) : student.name} 우선 배치반`}
              value={student.placementLocked ? student.assignedClassId ?? '' : ''}
              onChange={event => onPlace(student.id, event.target.value || null)}>
              <option value="">고정 없음</option>
              {classrooms.map((cls, index) => <option key={cls.id} value={cls.id}>{cls.name} ({index + 1})</option>)}
            </select></td>
          </tr>)}</tbody>
        </table>
        {!matches.length && <p className="p-4 text-slate-500">검색 결과가 없습니다.</p>}
      </div>
      <p className="text-sm text-slate-600">검색 결과 {matches.length}명{matches.length > 100 ? ' 중 앞 100명 표시 · 검색어로 범위를 좁혀주세요.' : ''}. 고정을 해제하면 현재 배정은 남고 다음 자동 분반 때 다시 계산합니다.</p>
    </div>
  </div>;
}

