import { Student, Classroom, StudentCategory, Gender, AcademicLevel } from './types';
import { v4 as uuidv4 } from 'uuid';
import { KOREAN_CLASS_LABELS, EXCLUDED_CATEGORIES } from './constants';
import { GoogleGenerativeAI } from '@google/generative-ai';

// --- Mock Data Generator ---

const KOREAN_NAMES_LAST = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황'];
const KOREAN_NAMES_FIRST = ['민준', '서준', '도윤', '예준', '시우', '하준', '지호', '서연', '서현', '지우', '서윤', '민서', '하은', '지유', '윤우', '예율', '건우', '우진'];

export const generateMockStudents = (count: number): Student[] => {
  const students: Student[] = [];
  
  for (let i = 0; i < count; i++) {
    const lastName = KOREAN_NAMES_LAST[Math.floor(Math.random() * KOREAN_NAMES_LAST.length)];
    const firstName = KOREAN_NAMES_FIRST[Math.floor(Math.random() * KOREAN_NAMES_FIRST.length)];
    
    // Weighted Random Category
    const rand = Math.random();
    let category = StudentCategory.Normal;
    if (rand > 0.96) category = StudentCategory.TransferOut;
    else if (rand > 0.93) category = StudentCategory.SpecialEd;
    else if (rand > 0.90) category = StudentCategory.LearningDiff;
    else if (rand > 0.87) category = StudentCategory.Twin;
    // Removed SameName generation
    else if (rand > 0.84) category = StudentCategory.FamilyEnv;
    else if (rand > 0.81) category = StudentCategory.PeerRel;
    else if (rand > 0.78) category = StudentCategory.Adaptability;

    students.push({
      id: uuidv4(),
      name: `${lastName}${firstName}`,
      gender: Math.random() > 0.5 ? 'M' : 'F',
      level: Math.random() > 0.60 ? 'A' : Math.random() > 0.30 ? 'B' : 'C',
      category: category,
      currentGrade: 3, // Mock Grade
      currentClass: `${Math.floor(Math.random() * 4) + 1}`, // Random current class 1-4
      currentNumber: Math.floor(Math.random() * 30) + 1,
      assignedClassId: null,
    });
  }
  return students;
};

export const generateClassrooms = (count: number): Classroom[] => {
  const safeCount = Math.max(1, count);
  return Array.from({ length: safeCount }, (_, i) => ({
    id: `class-${i + 1}`,
    name: i < KOREAN_CLASS_LABELS.length ? `${KOREAN_CLASS_LABELS[i]}반` : `${i + 1}반`, // Fallback for many classes
  }));
};

// --- Auto Assignment Algorithm ---

// Helper to interleave arrays for better mixing
function interleaveArrays<T>(arrays: T[][]): T[] {
    const maxLength = Math.max(...arrays.map(a => a.length));
    const result: T[] = [];
    for (let i = 0; i < maxLength; i++) {
        for (const arr of arrays) {
            if (i < arr.length) {
                result.push(arr[i]);
            }
        }
    }
    return result;
}

export const autoAssignStudents = (students: Student[], classrooms: Classroom[], specialEdReduction: number = 2): Student[] => {
  if (classrooms.length === 0) return students;

  // Clone students
  const workingStudents = students.map(s => ({ ...s, assignedClassId: null as string | null }));
  const classIds = classrooms.map(c => c.id);
  const specialEdPenalty = Math.max(0, specialEdReduction); // additional load per 도움반 학생 to force smaller headcount in that class

  // --- Class State Tracking ---
  interface ClassTracker {
      count: number;         // Active students (Total - Excluded)
      penalty: number;       // Load adjustment (e.g., +2 for Help Class)
      specialRemarksTotal: number; // For balancing "Remarks" count
      originStats: Record<string, number>; // Tracks ALL students assigned (Active + Excluded)
      assignedGivenNames: Set<string>; // Tracks GIVEN names (substring(1)) to prevent duplication
      genderCount: { M: number; F: number }; // Track gender distribution
      levelCount: { A: number; B: number; C: number }; // Track academic level distribution
      hasSpecialEd: boolean; // Whether this class has special ed students
      specialEdCount: number; // Count of special ed students
  }

  const classState: Record<string, ClassTracker> = classIds.reduce((acc, id) => {
    acc[id] = {
        count: 0,
        penalty: 0,
        specialRemarksTotal: 0,
        originStats: {},
        assignedGivenNames: new Set(),
        genderCount: { M: 0, F: 0 },
        levelCount: { A: 0, B: 0, C: 0 },
        hasSpecialEd: false,
        specialEdCount: 0
    };
    return acc;
  }, {} as Record<string, ClassTracker>);

  const ensureOriginStat = (classId: string, originClass: string) => {
      if (typeof classState[classId].originStats[originClass] === 'undefined') {
          classState[classId].originStats[originClass] = 0;
      }
  };

  const getEffectiveLoad = (classId: string) => {
    return classState[classId].count + classState[classId].penalty;
  };

  const getOriginCount = (classId: string, originClass: string) => {
      return classState[classId].originStats[originClass] || 0;
  };

  const hasNameCollision = (classId: string, name: string) => {
      // Check collision using Given Name (ignoring surname)
      const givenName = name.length > 1 ? name.substring(1) : name;
      return classState[classId].assignedGivenNames.has(givenName);
  };

  const getSpecialEdCount = (classId: string) => classState[classId].specialEdCount;

  const assignToClass = (student: any, classId: string, isSpecialRemark: boolean) => {
      student.assignedClassId = classId;

      // IMPORTANT: Excluded categories (Transfer, Deferral, etc.) do NOT count towards the Active Load.
      if (!EXCLUDED_CATEGORIES.includes(student.category)) {
          classState[classId].count += 1;

          // Track gender distribution (only for active students)
          classState[classId].genderCount[student.gender as 'M' | 'F'] += 1;

          // Track academic level distribution (only for active students)
          classState[classId].levelCount[student.level as 'A' | 'B' | 'C'] += 1;
      }

      // Track special ed status
      if (student.category === StudentCategory.SpecialEd) {
          classState[classId].hasSpecialEd = true;
          classState[classId].specialEdCount += 1;
      }

      // We DO count them for Origin Balance
      ensureOriginStat(classId, student.currentClass);
      classState[classId].originStats[student.currentClass] += 1;

      // Track Given Name
      const givenName = student.name.length > 1 ? student.name.substring(1) : student.name;
      classState[classId].assignedGivenNames.add(givenName);

      if (isSpecialRemark) {
          classState[classId].specialRemarksTotal += 1;
      }
  };


  // --- Helper to Select Best Class with NEW priority order ---
  const selectBestClass = (student: Student, candidateIds: string[] = classIds, prioritizeBalance: boolean = false): string => {
      // 0. Filter out name collisions first
      let safeCandidates = candidateIds.filter(id => !hasNameCollision(id, student.name));

      // If all preferred candidates have collision, look at the REST of the classes
      if (safeCandidates.length === 0) {
          const otherClasses = classIds.filter(id => !candidateIds.includes(id));
          safeCandidates = otherClasses.filter(id => !hasNameCollision(id, student.name));
      }

      // If STILL no safe candidates, fall back to original candidate set.
      if (safeCandidates.length === 0) {
          safeCandidates = candidateIds;
      }

      // PRIORITY 1: Total student count balance (with special ed reduction applied)
      // This makes sure classes with 도움반 학생 naturally get fewer 총원
      let minEffective = Infinity;
      safeCandidates.forEach(id => {
          const eff = getEffectiveLoad(id);
          if (eff < minEffective) minEffective = eff;
      });
      const bestLoadCandidates = safeCandidates.filter(id => getEffectiveLoad(id) === minEffective);

      // Priority 2: Gender Balance
      let genderBalancedCandidates = bestLoadCandidates;
      if (prioritizeBalance && !EXCLUDED_CATEGORIES.includes(student.category)) {
          const studentGender = student.gender as 'M' | 'F';
          let minGenderCount = Infinity;
          bestLoadCandidates.forEach(id => {
              const gCount = classState[id].genderCount[studentGender];
              if (gCount < minGenderCount) minGenderCount = gCount;
          });
          genderBalancedCandidates = bestLoadCandidates.filter(id => classState[id].genderCount[studentGender] === minGenderCount);
      }

      // Priority 3: Academic Level Balance
      let levelBalancedCandidates = genderBalancedCandidates;
      if (prioritizeBalance && !EXCLUDED_CATEGORIES.includes(student.category)) {
          const studentLevel = student.level as 'A' | 'B' | 'C';
          let minLevelCount = Infinity;
          genderBalancedCandidates.forEach(id => {
              const lCount = classState[id].levelCount[studentLevel];
              if (lCount < minLevelCount) minLevelCount = lCount;
          });
          levelBalancedCandidates = genderBalancedCandidates.filter(id => classState[id].levelCount[studentLevel] === minLevelCount);
      }

      // Priority 4: Special Remarks Balance (excluding 쌍둥이/전출/유예/면제/유급)
      let remarksBalancedCandidates = levelBalancedCandidates;
      if (prioritizeBalance) {
          let minRemarks = Infinity;
          levelBalancedCandidates.forEach(id => {
              const rCount = classState[id].specialRemarksTotal;
              if (rCount < minRemarks) minRemarks = rCount;
          });
          remarksBalancedCandidates = levelBalancedCandidates.filter(id => classState[id].specialRemarksTotal === minRemarks);
      }

      // Priority 5 (Tie-breaker): Origin Count - distribute students from same previous class evenly
      let minOrigin = Infinity;
      remarksBalancedCandidates.forEach(id => {
          const o = getOriginCount(id, student.currentClass);
          if (o < minOrigin) minOrigin = o;
      });
      const bestOriginCandidates = remarksBalancedCandidates.filter(id => getOriginCount(id, student.currentClass) === minOrigin);

      // Final tie-breaker: prefer the class with fewer actual students
      let minCount = Infinity;
      bestOriginCandidates.forEach(id => {
          const count = classState[id].count;
          if (count < minCount) minCount = count;
      });
      const bestCountCandidates = bestOriginCandidates.filter(id => classState[id].count === minCount);

      return bestCountCandidates[Math.floor(Math.random() * bestCountCandidates.length)];
  };


  // --- Step 1: Assign Special Ed (Help Class) ---
  const specialEdStudents = workingStudents.filter(s => s.category === StudentCategory.SpecialEd);
  specialEdStudents.forEach((student) => {
      // Evenly spread 도움반 학생들: 먼저 specialEdCount가 가장 낮은 반만 후보로 선택
      let minSpecial = Infinity;
      classIds.forEach(id => {
          const count = getSpecialEdCount(id);
          if (count < minSpecial) minSpecial = count;
      });
      const candidates = classIds.filter(id => getSpecialEdCount(id) === minSpecial);

      const targetId = selectBestClass(student, candidates);
      assignToClass(student, targetId, true);
      classState[targetId].penalty += specialEdPenalty; 
  });

  // --- Post-step: strictly enforce headcount reduction for classes with special ed ---
  const rebalanceSpecialEdLoads = () => {
      const getGivenName = (name: string) => (name.length > 1 ? name.substring(1) : name);
      const isRemark = (s: Student) =>
        !EXCLUDED_CATEGORIES.includes(s.category) &&
        s.category !== StudentCategory.Normal &&
        s.category !== StudentCategory.Twin; // remark count excludes twin

      const summarize = () => {
          const summary: Record<string, {
              activeCount: number;
              specialEdCount: number;
              activeIds: string[];
              activeNonSpecialIds: string[];
              givenNames: Set<string>;
              remarkCount: number;
          }> = {};
          classIds.forEach(id => {
              summary[id] = { activeCount: 0, specialEdCount: 0, activeIds: [], activeNonSpecialIds: [], givenNames: new Set(), remarkCount: 0 };
          });

          workingStudents.forEach(s => {
              if (!s.assignedClassId || !summary[s.assignedClassId]) return;
              const bucket = summary[s.assignedClassId];
              if (!EXCLUDED_CATEGORIES.includes(s.category)) {
                  bucket.activeCount += 1;
                  bucket.activeIds.push(s.id);
                  bucket.givenNames.add(getGivenName(s.name));
                  if (s.category !== StudentCategory.SpecialEd) bucket.activeNonSpecialIds.push(s.id);
                  if (s.category === StudentCategory.SpecialEd) bucket.specialEdCount += 1;
                  if (isRemark(s)) bucket.remarkCount += 1;
              } else {
                  bucket.givenNames.add(getGivenName(s.name));
              }
          });
          return summary;
      };

      const hasNameCollisionInClass = (classId: string, studentName: string, summary: ReturnType<typeof summarize>) => {
          const given = getGivenName(studentName);
          return summary[classId].givenNames.has(given);
      };

      let moved = true;
      while (moved) {
          moved = false;
          const current = summarize();
          const nonSpecialClasses = classIds.filter(id => current[id].specialEdCount === 0);
          const baselineNonSpecial = nonSpecialClasses.length > 0
            ? nonSpecialClasses.reduce((acc, id) => acc + current[id].activeCount, 0) / nonSpecialClasses.length
            : classIds.reduce((acc, id) => acc + current[id].activeCount, 0) / classIds.length;

          const allowedActiveFor = (classId: string) => {
              const info = current[classId];
              return Math.max(0, Math.round(baselineNonSpecial - info.specialEdCount * specialEdReduction));
          };
          const specialClasses = classIds
            .filter(id => current[id].specialEdCount > 0)
            .sort((a, b) => current[b].activeCount - current[a].activeCount);

          const destinationPool = classIds
            .filter(id => current[id].specialEdCount === 0)
            .sort((a, b) => {
                if (current[a].remarkCount !== current[b].remarkCount) {
                    return current[a].remarkCount - current[b].remarkCount; // fewer remark students 우선
                }
                return current[a].activeCount - current[b].activeCount;
            });

          for (const sid of specialClasses) {
              const info = current[sid];
              const allowed = allowedActiveFor(sid);
              if (info.activeCount <= allowed) continue;
              if (info.activeNonSpecialIds.length === 0) continue; // nothing we can move out

              const candidateId = info.activeNonSpecialIds[0];
              const student = workingStudents.find(s => s.id === candidateId);
              if (!student) continue;

              let targetDest = '';
              for (const destId of destinationPool) {
                  if (!hasNameCollisionInClass(destId, student.name, current)) {
                      targetDest = destId;
                      break;
                  }
              }

              if (!targetDest) {
                  const fallbackOrder = classIds
                    .filter(id => id !== sid)
                    .sort((a, b) => {
                        if (current[a].remarkCount !== current[b].remarkCount) {
                            return current[a].remarkCount - current[b].remarkCount;
                        }
                        return current[a].activeCount - current[b].activeCount;
                    });
                  for (const destId of fallbackOrder) {
                      if (!hasNameCollisionInClass(destId, student.name, current)) {
                          targetDest = destId;
                          break;
                      }
                  }
              }

              if (!targetDest) continue;

              student.assignedClassId = targetDest;
              moved = true;
              break; // recompute after each move
          }
      }
  };

  rebalanceSpecialEdLoads();

  // --- Post-step: rebalance remark (비고) students (excluding excluded categories) evenly ---
  const rebalanceRemarkCounts = () => {
      const isRemark = (s: Student) =>
        !EXCLUDED_CATEGORIES.includes(s.category) &&
        s.category !== StudentCategory.Normal &&
        s.category !== StudentCategory.Twin; // 쌍둥이는 균등 분배 대상에서 제외
      const getGivenName = (name: string) => (name.length > 1 ? name.substring(1) : name);

      const summarize = () => {
          const summary: Record<string, { remarkIds: string[]; givenNames: Set<string>; activeCount: number }> = {};
          classIds.forEach(id => { summary[id] = { remarkIds: [], givenNames: new Set(), activeCount: 0 }; });
          workingStudents.forEach(s => {
              const cid = s.assignedClassId;
              if (!cid || !summary[cid]) return;
              if (!EXCLUDED_CATEGORIES.includes(s.category)) summary[cid].activeCount += 1;
              if (isRemark(s)) summary[cid].remarkIds.push(s.id);
              summary[cid].givenNames.add(getGivenName(s.name));
          });
          return summary;
      };

      const totalRemark = workingStudents.filter(isRemark).length;
      if (totalRemark === 0) return;

      let moved = true;
      while (moved) {
          moved = false;
          const current = summarize();
          const ordered = classIds
            .map(id => ({ id, count: current[id].remarkIds.length }))
            .sort((a, b) => b.count - a.count);

          const maxEntry = ordered[0];
          const minEntry = ordered[ordered.length - 1];
          if (!maxEntry || !minEntry) break;
          if (maxEntry.count - minEntry.count <= 1) break; // balanced enough

          // pick a movable remark student from the high-count class (avoid special ed if possible)
          const candidatesInHigh = current[maxEntry.id].remarkIds
            .map(id => workingStudents.find(s => s.id === id))
            .filter(Boolean) as Student[];
          let studentToMove = candidatesInHigh.find(s => s.category !== StudentCategory.SpecialEd);
          if (!studentToMove) studentToMove = candidatesInHigh[0];
          if (!studentToMove) break;

          // find destination with no name collision
          let targetDest = '';
          for (const dest of classIds.sort((a, b) => current[a].remarkIds.length - current[b].remarkIds.length)) {
              if (dest === maxEntry.id) continue;
              const given = getGivenName(studentToMove.name);
              if (!current[dest].givenNames.has(given)) {
                  targetDest = dest;
                  break;
              }
          }
          if (!targetDest) break;

          studentToMove.assignedClassId = targetDest;
          moved = true;
      }
  };

  rebalanceRemarkCounts();

  // --- Post-step: keep remark counts lower in classes with special ed when possible ---
  const rebalanceRemarksAwayFromSpecialEd = () => {
      const isRemark = (s: Student) =>
        !EXCLUDED_CATEGORIES.includes(s.category) &&
        s.category !== StudentCategory.Normal &&
        s.category !== StudentCategory.Twin;
      const getGivenName = (name: string) => (name.length > 1 ? name.substring(1) : name);

      const summarize = () => {
          const summary: Record<string, {
              remarkIds: string[];
              givenNames: Set<string>;
              specialEdCount: number;
              activeCount: number;
          }> = {};
          classIds.forEach(id => { summary[id] = { remarkIds: [], givenNames: new Set(), specialEdCount: 0, activeCount: 0 }; });
          workingStudents.forEach(s => {
              const cid = s.assignedClassId;
              if (!cid || !summary[cid]) return;
              if (!EXCLUDED_CATEGORIES.includes(s.category)) summary[cid].activeCount += 1;
              if (isRemark(s)) summary[cid].remarkIds.push(s.id);
              if (s.category === StudentCategory.SpecialEd) summary[cid].specialEdCount += 1;
              summary[cid].givenNames.add(getGivenName(s.name));
          });
          return summary;
      };

      let moved = true;
      while (moved) {
          moved = false;
          const current = summarize();
          const specialRemarkClasses = classIds
            .filter(id => current[id].specialEdCount > 0 && current[id].remarkIds.length > 0)
            .sort((a, b) => current[b].remarkIds.length - current[a].remarkIds.length);
          if (specialRemarkClasses.length === 0) break;

          const nonSpecialTargets = classIds
            .filter(id => current[id].specialEdCount === 0)
            .sort((a, b) => current[a].remarkIds.length - current[b].remarkIds.length || current[a].activeCount - current[b].activeCount);
          if (nonSpecialTargets.length === 0) break;

          const maxSpecialId = specialRemarkClasses[0];
          const minNonSpecialId = nonSpecialTargets[0];
          const specialRemarkCount = current[maxSpecialId].remarkIds.length;
          const targetRemarkCount = current[minNonSpecialId].remarkIds.length;
          if (specialRemarkCount === 0) break;
          if (specialRemarkCount <= targetRemarkCount - 1) break; // keep special-ed class strictly lower than non-special if possible

          const candidates = current[maxSpecialId].remarkIds
            .map(id => workingStudents.find(s => s.id === id))
            .filter(Boolean) as Student[];
          let studentToMove = candidates.find(s => s.category !== StudentCategory.SpecialEd);
          if (!studentToMove) studentToMove = candidates[0];
          if (!studentToMove) break;

          let targetDest = '';
          for (const dest of nonSpecialTargets) {
              if (dest === maxSpecialId) continue;
              const given = getGivenName(studentToMove.name);
              if (!current[dest].givenNames.has(given)) {
                  targetDest = dest;
                  break;
              }
          }
          if (!targetDest) break;

          studentToMove.assignedClassId = targetDest;
          moved = true;
      }
  };

  rebalanceRemarksAwayFromSpecialEd();

  // --- Post-step: Allow -1 student adjustment for classes with high remark count ---
  const adjustHighRemarkClassCounts = () => {
      const isRemark = (s: Student) =>
        !EXCLUDED_CATEGORIES.includes(s.category) &&
        s.category !== StudentCategory.Normal &&
        s.category !== StudentCategory.Twin;
      const getGivenName = (name: string) => (name.length > 1 ? name.substring(1) : name);

      const summarize = () => {
          const summary: Record<string, {
              remarkIds: string[];
              normalIds: string[];
              givenNames: Set<string>;
              activeCount: number;
              remarkCount: number;
          }> = {};
          classIds.forEach(id => {
              summary[id] = { remarkIds: [], normalIds: [], givenNames: new Set(), activeCount: 0, remarkCount: 0 };
          });
          workingStudents.forEach(s => {
              const cid = s.assignedClassId;
              if (!cid || !summary[cid]) return;
              if (!EXCLUDED_CATEGORIES.includes(s.category)) {
                  summary[cid].activeCount += 1;
                  if (s.category === StudentCategory.Normal) {
                      summary[cid].normalIds.push(s.id);
                  }
              }
              if (isRemark(s)) {
                  summary[cid].remarkIds.push(s.id);
                  summary[cid].remarkCount += 1;
              }
              summary[cid].givenNames.add(getGivenName(s.name));
          });
          return summary;
      };

      const current = summarize();

      // Calculate average remark count
      const totalRemarks = classIds.reduce((sum, id) => sum + current[id].remarkCount, 0);
      const avgRemarks = totalRemarks / classIds.length;

      // Calculate average active count
      const totalActive = classIds.reduce((sum, id) => sum + current[id].activeCount, 0);
      const avgActive = totalActive / classIds.length;

      // Find classes with significantly more remark students than average
      const highRemarkClasses = classIds
        .filter(id => {
            const remarkCount = current[id].remarkCount;
            const activeCount = current[id].activeCount;
            // If this class has more remarks than average AND is at or above average student count
            return remarkCount > avgRemarks && activeCount >= Math.floor(avgActive);
        })
        .sort((a, b) => current[b].remarkCount - current[a].remarkCount);

      if (highRemarkClasses.length === 0) return;

      // Find classes with fewer remark students that could accept one more student
      const lowRemarkClasses = classIds
        .filter(id => current[id].remarkCount < avgRemarks)
        .sort((a, b) => current[a].remarkCount - current[b].remarkCount || current[a].activeCount - current[b].activeCount);

      if (lowRemarkClasses.length === 0) return;

      // Try to move one normal (non-remark) student from high-remark class to low-remark class
      for (const highId of highRemarkClasses) {
          const normalStudents = current[highId].normalIds
            .map(id => workingStudents.find(s => s.id === id))
            .filter(Boolean) as Student[];

          if (normalStudents.length === 0) continue;

          const studentToMove = normalStudents[0];

          // Find a suitable destination
          let targetDest = '';
          for (const lowId of lowRemarkClasses) {
              if (lowId === highId) continue;
              const given = getGivenName(studentToMove.name);
              if (!current[lowId].givenNames.has(given)) {
                  targetDest = lowId;
                  break;
              }
          }

          if (targetDest) {
              studentToMove.assignedClassId = targetDest;
              console.log(`📉 Adjusted: Moved normal student from high-remark class ${highId} to ${targetDest}`);
              break; // Only adjust once to avoid over-compensation
          }
      }
  };

  adjustHighRemarkClassCounts();


  // --- Step 2: Assign Targeted Specials (Exclude Twin, Transfer, etc) ---
  const targetedCategories = [
    StudentCategory.LearningDiff,
    StudentCategory.FamilyEnv,
    StudentCategory.PeerRel,
    StudentCategory.Adaptability
  ];
  
  const targetedSpecials = workingStudents.filter(s => targetedCategories.includes(s.category));
  targetedSpecials.sort((a, b) => a.category.localeCompare(b.category));

  const specialsByCategory: Record<string, typeof targetedSpecials> = {};
  targetedSpecials.forEach(s => {
      if(!specialsByCategory[s.category]) specialsByCategory[s.category] = [];
      specialsByCategory[s.category].push(s);
  });

  Object.values(specialsByCategory).forEach(group => {
      group.sort((a, b) => a.currentClass.localeCompare(b.currentClass));

      group.forEach(student => {
          let minVal = Infinity;
          let candidates: string[] = [];

          classIds.forEach(id => {
              const val = classState[id].specialRemarksTotal;
              if (val < minVal) {
                  minVal = val;
                  candidates = [id];
              } else if (val === minVal) {
                  candidates.push(id);
              }
          });

          const targetId = selectBestClass(student, candidates);
          assignToClass(student, targetId, true);
      });
  });


  // --- Step 3: Assign General Pool (Normal + Twin + Excluded) ---
  const assignedIds = new Set(workingStudents.filter(s => s.assignedClassId).map(s => s.id));
  const generalPool = workingStudents.filter(s => !assignedIds.has(s.id));

  // Split by Gender to interleave
  const males = generalPool.filter(s => s.gender === 'M');
  const females = generalPool.filter(s => s.gender === 'F');

  const processGeneralGroup = (group: Student[]) => {
      const byOrigin: Record<string, Student[]> = {};
      group.forEach(s => {
          if (!byOrigin[s.currentClass]) byOrigin[s.currentClass] = [];
          byOrigin[s.currentClass].push(s);
      });

      Object.keys(byOrigin).forEach(k => {
          byOrigin[k].sort((a, b) => a.level.localeCompare(b.level));
      });

      const originKeys = Object.keys(byOrigin).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const arraysToInterleave = originKeys.map(k => byOrigin[k]);
      const queue = interleaveArrays(arraysToInterleave);

      queue.forEach(student => {
          let minOrigin = Infinity;
          let candidates: string[] = [];

          classIds.forEach(id => {
              const oCount = getOriginCount(id, student.currentClass);
              if (oCount < minOrigin) {
                  minOrigin = oCount;
                  candidates = [id];
              } else if (oCount === minOrigin) {
                  candidates.push(id);
              }
          });

          // Enable balance prioritization for general pool
          const targetId = selectBestClass(student, candidates, true);
          assignToClass(student, targetId, false);
      });
  };

  processGeneralGroup(males);
  processGeneralGroup(females);

  // Final logging
  console.log('📊 Final Class Distribution:');
  classIds.forEach(classId => {
      const state = classState[classId];
      const effectiveLoad = getEffectiveLoad(classId);
      console.log(`  ${classId}:`, {
          totalCount: state.count,
          effectiveLoad,
          hasSpecialEd: state.hasSpecialEd,
          specialEdReduction: state.hasSpecialEd ? specialEdReduction : 0,
          gender: state.genderCount,
          levels: state.levelCount,
          origins: state.originStats
      });
  });

  return workingStudents;
};

// --- CSV Parser ---

export const parseCSV = async (file: File): Promise<Student[]> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return resolve([]);
      
      const lines = text.split('\n');
      const students: Student[] = [];
      
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        
        const cols = line.split(',');
        if (cols.length < 5) continue;

        const currentGrade = parseInt(cols[0].trim()) || 0;
        
        const classNumStr = cols[1].trim();
        let currentClass = "0";
        let currentNumber = 0;
        
        if (classNumStr.includes('-')) {
            const parts = classNumStr.split('-');
            currentClass = parts[0].trim();
            currentNumber = parseInt(parts[1].trim()) || 0;
        } else {
            currentClass = classNumStr.replace(/[^0-9]/g, '');
        }

        const name = cols[2].trim();
        const gender = (cols[3].trim().toUpperCase() === 'M' || cols[3].trim() === '남') ? 'M' : 'F';
        let level = cols[4].trim().toUpperCase() as AcademicLevel;
        if (!['A', 'B', 'C'].includes(level)) level = 'B'; 
        
        let category = StudentCategory.Normal;
        const catRaw = cols[5]?.trim();
        
        if (catRaw) {
            if (catRaw.includes('전출')) category = StudentCategory.TransferOut;
            else if (catRaw.includes('유예')) category = StudentCategory.Deferral;
            else if (catRaw.includes('면제')) category = StudentCategory.Exemption;
            else if (catRaw.includes('유급')) category = StudentCategory.Retention;
            else if (catRaw.includes('도움')) category = StudentCategory.SpecialEd;
            else if (catRaw.includes('학습') || catRaw.includes('부진')) category = StudentCategory.LearningDiff;
            else if (catRaw.includes('쌍둥이')) category = StudentCategory.Twin;
            else if (catRaw.includes('가정')) category = StudentCategory.FamilyEnv;
            else if (catRaw.includes('급우') || catRaw.includes('관계')) category = StudentCategory.PeerRel;
            else if (catRaw.includes('적응') || catRaw.includes('환경')) category = StudentCategory.Adaptability;
        }

        students.push({
          id: uuidv4(),
          name,
          gender,
          level,
          category,
          currentGrade,
          currentClass: currentClass || '?',
          currentNumber,
          assignedClassId: null
        });
      }
      resolve(students);
    };
    reader.onerror = (e) => reject(e);
    reader.readAsText(file);
  });
};

// --- Gemini API Assignment ---

export const autoAssignStudentsWithGemini = async (
  students: Student[],
  classrooms: Classroom[],
  specialEdReduction: number = 2,
  apiKey: string,
  model: string = 'gemini-2.0-flash-exp'
): Promise<Student[]> => {
  if (!apiKey) {
    throw new Error('Gemini API 키가 설정되지 않았습니다.');
  }

  if (classrooms.length === 0) return students;

  const genAI = new GoogleGenerativeAI(apiKey);
  const geminiModel = genAI.getGenerativeModel({ model });

  // Prepare student data for AI
  const studentData = students.map(s => ({
    id: s.id,
    name: s.name,
    gender: s.gender,
    level: s.level,
    category: s.category,
    currentClass: s.currentClass,
  }));

  const classData = classrooms.map(c => ({
    id: c.id,
    name: c.name,
  }));

  const prompt = `You are an expert class assignment algorithm. Assign ${students.length} students to ${classrooms.length} classes optimally.

CRITICAL BALANCING REQUIREMENTS (in strict order of priority):

1. **Total Student Count Balance (HIGHEST PRIORITY - MOST IMPORTANT)**:
   - THIS IS THE #1 MOST CRITICAL REQUIREMENT: All classes must have approximately EQUAL total student counts
   - Special education students ("도움반") reduce their class's effective capacity by ${specialEdReduction} students
   - Use formula: effectiveLoad = actualStudentCount + (specialEdCount × ${specialEdReduction})
   - Balance classes by **effectiveLoad** so classes with special ed students end up with ~${specialEdReduction} fewer actual students
   - Example: If the target is 25 students per class, a class with 1 special ed student should have ~23 actual students
   - Variance in total student count across classes must be minimized (max difference ≤ 2 students)
   - This takes absolute priority over all other requirements

2. **Gender and Academic Level Balance (SECOND PRIORITY)**:
   - Each class should have approximately equal numbers of male/female students
   - Each class should have approximately equal numbers of A/B/C level students
   - Maximum difference in gender count between classes should be ≤ 2 students
   - Maximum difference in each level count between classes should be ≤ 2 students
   - These balances work together to ensure fair distribution

3. **Special Remarks Balance (THIRD PRIORITY)**:
   - Distribute remark students evenly across all classes
   - Count ONLY these categories as "remark students": "학습부진", "가정환경", "급우관계", "적응문제", "도움반"
   - DO NOT count these as "remark students": "전출", "유예", "면제", "유급", "쌍둥이"
   - If a class has many remark students, it MAY have 1 fewer total student to compensate
   - Classes with special ed students ("도움반") should preferably have fewer OTHER remark students when possible
   - Special education students ("도움반") MUST be spread evenly across different classes (round-robin distribution)

4. **Name Collision Prevention (ALWAYS ENFORCED)**:
   - Students with the same given name (ignoring surname/first character) must NOT be in the same class
   - Example: "김민준" and "이민준" have the same given name "민준" - must be in different classes

5. **Twin Separation (ALWAYS ENFORCED)**:
   - Twin students (category: "쌍둥이") MUST be assigned to DIFFERENT classes

6. **Excluded Categories**:
   - These categories do NOT count toward class load: "전출", "유예", "면제", "유급"
   - However, they still need to be assigned to a class for record-keeping

**ALL STUDENTS MUST BE ASSIGNED**: Every student in the input MUST appear in the output array. Missing students is a critical error.

Students Data:
${JSON.stringify(studentData, null, 2)}

Classes Data:
${JSON.stringify(classData, null, 2)}

IMPORTANT: Respond with ONLY a valid JSON array where each element has exactly this format:
{"studentId": "string", "assignedClassId": "string"}

Every student from the input MUST appear exactly once in your output.
Do not include any explanatory text before or after the JSON array.

Example format:
[
  {"studentId": "abc-123", "assignedClassId": "class-1"},
  {"studentId": "def-456", "assignedClassId": "class-2"}
]`;

  try {
    const result = await geminiModel.generateContent(prompt);
    const response = await result.response;
    const text = response.text();

    console.log('📥 Gemini API Response:', text.substring(0, 500));

    // Extract JSON from response
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      console.error('❌ No JSON found in response');
      throw new Error('Gemini API가 올바른 형식을 반환하지 않았습니다.');
    }

    const assignments: Array<{ studentId: string; assignedClassId: string }> = JSON.parse(jsonMatch[0]);
    console.log('📋 Parsed assignments:', assignments.length);

    // Apply assignments
    const assignedStudents = students.map(student => {
      const assignment = assignments.find(a => a.studentId === student.id);
      return {
        ...student,
        assignedClassId: assignment ? assignment.assignedClassId : null,
      };
    });

    // Check for unassigned students
    const unassigned = assignedStudents.filter(s => !s.assignedClassId);
    console.log('⚠️ Unassigned students after AI:', unassigned.length);

    if (unassigned.length > 0) {
      console.log('🔧 Assigning remaining students using fallback...');

      // Use local algorithm as fallback for unassigned students
      const classIds = classrooms.map(c => c.id);

      unassigned.forEach(student => {
        // Find class with minimum load
        const classCounts = classIds.map(classId => {
          const count = assignedStudents.filter(s => s.assignedClassId === classId).length;
          return { classId, count };
        });

        classCounts.sort((a, b) => a.count - b.count);
        const targetClassId = classCounts[0].classId;

        student.assignedClassId = targetClassId;
        console.log(`  ✓ Assigned ${student.name} to ${targetClassId}`);
      });
    }

    const finalUnassigned = assignedStudents.filter(s => !s.assignedClassId);
    console.log('✅ Final unassigned count:', finalUnassigned.length);

    return assignedStudents;
  } catch (error) {
    console.error('Gemini API Error:', error);
    throw new Error(`Gemini API 오류: ${error instanceof Error ? error.message : '알 수 없는 오류'}`);
  }
};
