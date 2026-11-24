import React, { useMemo } from 'react';
import { Student, StudentCategory } from '../types';
import { Users, User } from 'lucide-react';
import { CATEGORY_CONFIG, EXCLUDED_CATEGORIES } from '../constants';
import { isBalancedRemark, originClassKey } from '../assignmentPolicy';

interface Props {
  students: Student[];
  specialEdReduction?: number;
  privacyMode?: boolean;
}

export const ClassStatsPanel: React.FC<Props> = ({ students, specialEdReduction = 0, privacyMode = true }) => {
  const stats = useMemo(() => {
    // Active students are those NOT in the excluded categories
    const active = students.filter(s => !EXCLUDED_CATEGORIES.includes(s.category));
    const excluded = students.filter(s => EXCLUDED_CATEGORIES.includes(s.category));

    const counts: Record<string, number> = {};
    Object.values(StudentCategory).forEach(cat => {
        counts[cat] = students.filter(s => s.category === cat).length;
    });

    const levels = {
        A: active.filter(s => s.level === 'A').length,
        B: active.filter(s => s.level === 'B').length,
        C: active.filter(s => s.level === 'C').length,
    };

    // Origin Class Analysis
    const originClasses = [...new Map(students.map(s => [originClassKey(s), s])).entries()].sort(([a], [b]) => a.localeCompare(b, undefined, {numeric: true}));
    const multipleGrades = new Set(students.map(s => s.currentGrade)).size > 1;
    
    const originStats = originClasses.map(([cls, sample]) => {
        const classStudents = students.filter(s => originClassKey(s) === cls);
        const classActive = classStudents.filter(s => !EXCLUDED_CATEGORIES.includes(s.category));
        const classExcluded = classStudents.filter(s => EXCLUDED_CATEGORIES.includes(s.category));

        return {
            id: cls,
            label: multipleGrades ? `${sample.currentGrade}학년 ${sample.currentClass}반` : `${sample.currentClass}반`,
            activeTotal: classActive.length,
            excludedTotal: classExcluded.length,
            activeMale: classActive.filter(s => s.gender === 'M').length,
            excludedMale: classExcluded.filter(s => s.gender === 'M').length,
            activeFemale: classActive.filter(s => s.gender === 'F').length,
            excludedFemale: classExcluded.filter(s => s.gender === 'F').length,
            levelA: classActive.filter(s => s.level === 'A').length,
            levelB: classActive.filter(s => s.level === 'B').length,
            levelC: classActive.filter(s => s.level === 'C').length,
            excludedLevelA: classExcluded.filter(s => s.level === 'A').length,
            excludedLevelB: classExcluded.filter(s => s.level === 'B').length,
            excludedLevelC: classExcluded.filter(s => s.level === 'C').length,
        };
    });

    const specialEdCount = active.filter(s => s.category === StudentCategory.SpecialEd).length;
    const effectiveTotal = active.length + specialEdCount * Math.max(0, specialEdReduction);
    return {
      total: active.length,
      effectiveTotal,
      male: active.filter(s => s.gender === 'M').length,
      female: active.filter(s => s.gender === 'F').length,
      excludedCount: excluded.length,
      remarkCount: active.filter(isBalancedRemark).length,
      categories: counts,
      levels,
      originStats
    };
  }, [students, specialEdReduction]);

  const specialCategories = [
    StudentCategory.SpecialEd,
    StudentCategory.LearningDiff,
    StudentCategory.Twin,
    // Removed SameName
    StudentCategory.FamilyEnv,
    StudentCategory.PeerRel,
    StudentCategory.Adaptability
  ];

  const excludedMaleCount = students.filter(s => EXCLUDED_CATEGORIES.includes(s.category) && s.gender === 'M').length;
  const excludedFemaleCount = students.filter(s => EXCLUDED_CATEGORIES.includes(s.category) && s.gender === 'F').length;

  if (privacyMode) return <div className="bg-slate-50 rounded-lg p-3 text-sm text-center">재학생 {stats.total}명</div>;

  return (
    <div className="bg-gray-50 p-2.5 rounded-lg text-sm border border-gray-100 mb-2 space-y-2">
      {/* Main Counts */}
      <div className="grid grid-cols-3 gap-1.5 text-center">
        <div className="bg-white p-1 rounded border border-gray-200 shadow-sm flex flex-col justify-center">
            <div className="text-[10px] text-gray-500 flex items-center justify-center gap-1">
                <Users size={10} /> 편성 기준 인원
            </div>
            <div className="font-bold text-gray-800 text-sm">
                {stats.effectiveTotal}
                <span className="text-gray-500 text-[10px] font-normal ml-0.5">(재학생 {stats.total}명)</span>
            </div>
        </div>
        <div className="bg-blue-50 p-1 rounded border border-blue-100 flex flex-col justify-center">
            <div className="text-[10px] text-blue-500">남</div>
            <div className="font-bold text-blue-700 text-sm">
                {stats.male}
                {stats.excludedCount > 0 && excludedMaleCount > 0 && <span className="text-blue-300 text-[10px] font-normal ml-0.5">({excludedMaleCount})</span>}
            </div>
        </div>
        <div className="bg-pink-50 p-1 rounded border border-pink-100 flex flex-col justify-center">
            <div className="text-[10px] text-pink-500">여</div>
            <div className="font-bold text-pink-700 text-sm">
                {stats.female}
                {stats.excludedCount > 0 && excludedFemaleCount > 0 && <span className="text-pink-300 text-[10px] font-normal ml-0.5">({excludedFemaleCount})</span>}
            </div>
        </div>
      </div>

      <p className="text-xs text-slate-600 text-center">인원 제외 {stats.excludedCount}명 · 비고 배분 대상 {stats.remarkCount}명</p>
      {/* Level Counts */}
      <div className="grid grid-cols-3 gap-1.5">
          <div className="bg-emerald-50 p-1 rounded border border-emerald-100 flex items-center justify-center gap-1" title="A그룹 (상)">
             <span className="text-[10px] font-bold text-emerald-600">A</span>
             <span className="font-bold text-emerald-800 text-sm">{stats.levels.A}</span>
          </div>
          <div className="bg-yellow-50 p-1 rounded border border-yellow-100 flex items-center justify-center gap-1" title="B그룹 (중)">
             <span className="text-[10px] font-bold text-yellow-600">B</span>
             <span className="font-bold text-yellow-800 text-sm">{stats.levels.B}</span>
          </div>
          <div className="bg-orange-50 p-1 rounded border border-orange-100 flex items-center justify-center gap-1" title="C그룹 (하)">
             <span className="text-[10px] font-bold text-orange-600">C</span>
             <span className="font-bold text-orange-800 text-sm">{stats.levels.C}</span>
          </div>
      </div>

      {/* Warning/Special Counts */}
      <div className="flex flex-wrap gap-1 justify-center pt-1 border-t border-gray-200">
        {specialCategories.map(cat => {
            const count = stats.categories[cat];
            if (count === 0) return null;
            const config = CATEGORY_CONFIG[cat];
            return (
                <span key={cat} className={`text-[9px] px-1.5 py-0.5 rounded-full font-medium border border-transparent ${config.color.replace('bg-', 'bg-opacity-20 ')}`}>
                    {config.label}:{count}
                </span>
            );
        })}
        {EXCLUDED_CATEGORIES.map(cat => {
            const count = stats.categories[cat];
            if (count === 0) return null;
            const config = CATEGORY_CONFIG[cat];
            return (
                 <span key={cat} className={`text-[9px] px-1.5 py-0.5 rounded-full font-medium border border-transparent ${config.color.replace('bg-', 'bg-opacity-20 ')}`}>
                    {config.label}:{count}
                </span>
            );
        })}
      </div>

      {/* Origin Class Breakdown */}
      {stats.originStats.length > 0 && (
          <div className="pt-2 border-t border-gray-200">
            <div className="text-[10px] font-semibold text-gray-500 mb-1">이전 반별 현황</div>
            <div className="space-y-1 max-h-24 overflow-y-auto custom-scrollbar">
                {stats.originStats.map(os => (
                    <div key={os.id} className="flex justify-between items-center text-[10px] bg-white px-1.5 py-0.5 rounded border border-gray-100">
                        <div className="flex items-center gap-1.5">
                            <span className="font-medium text-gray-600 min-w-6 whitespace-nowrap">{os.label}</span>
                            <span className="text-gray-800">
                                {os.activeTotal}<span className="text-gray-400 text-[9px]">{os.excludedTotal > 0 ? `(${os.excludedTotal})` : ''}</span>
                            </span>
                            <span className="text-blue-600">
                                남{os.activeMale}{os.excludedMale > 0 && <span className="text-blue-400 text-[9px]">({os.excludedMale})</span>}
                            </span>
                            <span className="text-pink-600">
                                여{os.activeFemale}{os.excludedFemale > 0 && <span className="text-pink-400 text-[9px]">({os.excludedFemale})</span>}
                            </span>
                        </div>
                        <div className="flex gap-1.5 pl-1.5 border-l border-gray-200 ml-1">
                            <span className="text-emerald-600 font-medium">
                                A{os.levelA}{os.excludedLevelA > 0 && <span className="text-emerald-400 font-normal text-[9px]">({os.excludedLevelA})</span>}
                            </span>
                            <span className="text-yellow-600 font-medium">
                                B{os.levelB}{os.excludedLevelB > 0 && <span className="text-yellow-500 font-normal text-[9px]">({os.excludedLevelB})</span>}
                            </span>
                            <span className="text-orange-600 font-medium">
                                C{os.levelC}{os.excludedLevelC > 0 && <span className="text-orange-400 font-normal text-[9px]">({os.excludedLevelC})</span>}
                            </span>
                        </div>
                    </div>
                ))}
            </div>
          </div>
      )}
    </div>
  );
};

