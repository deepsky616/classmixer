import { Student, Classroom, StudentCategory, Gender, AcademicLevel } from './types';
import { v4 as uuidv4 } from 'uuid';
import { KOREAN_CLASS_LABELS } from './constants';
import { BALANCED_REMARK_CATEGORIES, hasCategory, isCountedStudent as isActive, originClassKey } from './assignmentPolicy';
export { parseCSV } from './csv';
import { lockedPlacementError } from './placements';
import { normalizedReduction, requireFeasibleSupportQuota, remainingSupportCapacity, supportQuotaStatus, SupportQuotaError } from './supportQuota';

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
      currentClass: String(i % 4 + 1),
      currentNumber: Math.floor(i / 4) + 1,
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

// Browser-only deterministic optimizer. No credentials or network APIs.
const givenName = (s: Student) => s.name.length > 1 ? s.name.slice(1) : s.name;
interface Bucket {
  total: number;
  load: number;
  originGender: Map<string, number>;
  originLevel: Map<string, number>;
  gender: Map<string, number>;
  level: Map<string, number>;
  origin: Map<string, number>;
  remarkTotal: number;
  remark: Map<string, number>;
  names: Map<string, number>;
  groups: Map<string, number>;
}
const bucket = (): Bucket => ({
  total: 0, load: 0, originGender: new Map(), originLevel: new Map(), gender: new Map(), level: new Map(),
  origin: new Map(), remarkTotal: 0, remark: new Map(), names: new Map(), groups: new Map(),
});
const count = (map: Map<string, number>, key: string) => map.get(key) ?? 0;
const increment = (map: Map<string, number>, key: string, amount: number) => map.set(key, count(map, key) + amount);
const squareDelta = (value: number, amount: number) => (value + amount) ** 2 - value ** 2;

// At fixed totals, minimizing the sum of squares minimizes imbalance.
// Compare the user's priorities lexicographically: effective load, remark totals
// and types, gender within each origin class, then levels within each origin.
// Overall gender/level totals are only tie-breakers after those priorities.
export const ASSIGNMENT_WEIGHTS = { load: 1000, gender: 25, level: 15, origin: 3, remark: 10, total: 1 } as const;

export function autoAssignStudents(students: Student[], classrooms: Classroom[], specialEdReduction = 2): Student[] {
  const lockedError = lockedPlacementError(students, classrooms);
  if (lockedError) throw new Error(lockedError);
  if (!classrooms.length) return students.map(s => ({ ...s, assignedClassId: null }));
  if (new Set(students.map(s => s.id)).size !== students.length) throw new Error('Duplicate student IDs');
  if (new Set(classrooms.map(c => c.id)).size !== classrooms.length) throw new Error('Duplicate class IDs');
  const reduction = normalizedReduction(specialEdReduction);
  const result = students.map(s => ({ ...s, assignedClassId: s.placementLocked ? s.assignedClassId : null }));
  const active = result.filter(isActive);
  const balancedRemarks = new Map(active.map(student => [
    student.id, BALANCED_REMARK_CATEGORIES.filter(category => hasCategory(student, category)),
  ]));
  const remarksOf = (student: Student) => balancedRemarks.get(student.id)!;
  const isRemark = (student: Student) => remarksOf(student).length > 0;
  const isSupport = (student: Student) => hasCategory(student, StudentCategory.SpecialEd);
  const quota = requireFeasibleSupportQuota(result, classrooms, reduction);
  const states = new Map(classrooms.map(c => [c.id, bucket()]));
  const weights = ASSIGNMENT_WEIGHTS;
  const loadOf = (s: Student) => 1 + (isSupport(s) ? reduction : 0);
  type Score = [number, number, number, number, number, number];
  const zero: Score = [0, 0, 0, 0, 0, 0];
  const sum = (...scores: Score[]): Score => scores.reduce<Score>((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3], a[4] + b[4], a[5] + b[5]], [0, 0, 0, 0, 0, 0]);
  const less = (a: Score, b: Score): boolean => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
    return false;
  };
  const delta = (state: Bucket, s: Student, direction: number): Score => [
    weights.load * squareDelta(state.load, direction * loadOf(s)),
    isRemark(s) ? squareDelta(state.remarkTotal, direction) : 0,
    weights.remark * remarksOf(s).reduce((total, category) => total + squareDelta(count(state.remark, category), direction), 0),
    squareDelta(count(state.originGender, originClassKey(s) + ':' + s.gender), direction),
    squareDelta(count(state.originLevel, originClassKey(s) + ':' + s.level), direction),
    weights.total * squareDelta(state.total, direction) +
      weights.origin * squareDelta(count(state.origin, originClassKey(s)), direction) +
      weights.gender * squareDelta(count(state.gender, s.gender), direction) +
      weights.level * squareDelta(count(state.level, s.level), direction),
  ];
  const add = (state: Bucket, s: Student, direction: number) => {
    state.total += direction;
    state.load += direction * loadOf(s);
    increment(state.origin, originClassKey(s), direction);
    increment(state.names, givenName(s), direction);
    if (s.separationGroup) increment(state.groups, s.separationGroup, direction);
    increment(state.originGender, originClassKey(s) + ':' + s.gender, direction);
    increment(state.originLevel, originClassKey(s) + ':' + s.level, direction);
    increment(state.gender, s.gender, direction);
    increment(state.level, s.level, direction);
    if (isRemark(s)) state.remarkTotal += direction;
    for (const category of remarksOf(s)) increment(state.remark, category, direction);
  };
  const groupSafe = (state: Bucket, s: Student) => !s.separationGroup || count(state.groups, s.separationGroup) === 0;
  const safe = (state: Bucket, s: Student) => groupSafe(state, s) && count(state.names, givenName(s)) === 0;
  const frequency = new Map<string, number>();
  const groupFrequency = new Map<string, number>();
  active.forEach(s => {
    increment(frequency, givenName(s), 1);
    if (s.separationGroup) increment(groupFrequency, s.separationGroup, 1);
    if (s.placementLocked) add(states.get(s.assignedClassId!)!, s, 1);
  });
  // Place support students and students with more separation constraints first.
  const ordered = active.filter(s => !s.placementLocked).sort((a, b) =>
    Number(isSupport(b)) - Number(isSupport(a)) ||
    (count(groupFrequency, b.separationGroup ?? '') + count(frequency, givenName(b))) -
    (count(groupFrequency, a.separationGroup ?? '') + count(frequency, givenName(a))) ||
    Number(isRemark(b)) - Number(isRemark(a)) ||
    a.level.localeCompare(b.level) ||
    a.currentClass.localeCompare(b.currentClass, 'ko', { numeric: true }) ||
    a.currentNumber - b.currentNumber || a.name.localeCompare(b.name, 'ko'));
  let remainingSupport = ordered.filter(isSupport).length;
  for (const student of ordered) {
    const nextSupport = remainingSupport - Number(isSupport(student));
    const available = classrooms.filter(candidate => remainingSupportCapacity(classrooms.map(c => states.get(c.id)!.load + (c.id === candidate.id ? loadOf(student) : 0)), quota) >= nextSupport);
    if (!available.length) throw new SupportQuotaError('no-feasible-slot');
    let candidates = available.filter(c => safe(states.get(c.id)!, student));
    if (!candidates.length) candidates = available.filter(c => groupSafe(states.get(c.id)!, student));
    // Infeasible constraints are reported by validateAssignment, never silently certified.
    if (!candidates.length) candidates = available;
    const target = candidates.reduce((best, next) =>
      less(delta(states.get(next.id)!, student, 1), delta(states.get(best.id)!, student, 1)) ? next : best);
    student.assignedClassId = target.id;
    add(states.get(target.id)!, student, 1);
    remainingSupport = nextSupport;
  }

  const swapFitsQuota = (stateA: Bucket, stateB: Bucket, a: Student, b: Student): boolean => {
    const difference = loadOf(b) - loadOf(a);
    const nextA = stateA.load + difference;
    const nextB = stateB.load - difference;
    return nextA >= quota.minimum && nextA <= quota.maximum && nextB >= quota.minimum && nextB <= quota.maximum;
  };

  const trySwap = (a: Student, b: Student): boolean => {
    if (a.placementLocked || b.placementLocked || a.assignedClassId === b.assignedClassId) return false;
    const stateA = states.get(a.assignedClassId!)!, stateB = states.get(b.assignedClassId!)!;
    if (!swapFitsQuota(stateA, stateB, a, b)) return false;
    const removeDelta = sum(delta(stateA, a, -1), delta(stateB, b, -1));
    add(stateA, a, -1); add(stateB, b, -1);
    const improve = safe(stateA, b) && safe(stateB, a) &&
      less(sum(removeDelta, delta(stateA, b, 1), delta(stateB, a, 1)), zero);
    if (improve) {
      add(stateA, b, 1); add(stateB, a, 1);
      [a.assignedClassId, b.assignedClassId] = [b.assignedClassId, a.assignedClassId];
    } else { add(stateA, a, 1); add(stateB, b, 1); }
    return improve;
  };
  const mapNeedsBalancing = (a: Map<string, number>, b: Map<string, number>) =>
    [...new Set([...a.keys(), ...b.keys()])].some(key => Math.abs(count(a, key) - count(b, key)) > 1);
  const mapSwapDelta = (a: Map<string, number>, b: Map<string, number>, from: string, to: string) => from === to ? 0 :
    squareDelta(count(a, from), -1) + squareDelta(count(a, to), 1) +
    squareDelta(count(b, to), -1) + squareDelta(count(b, from), 1);
  // Search across class boundaries for remark and origin-specific swaps rather
  // than only nearby input rows. Both classes must still meet their quota.
  const improveDistributions = (): boolean => {
    let swaps = 0;
    for (let i = 0; i < classrooms.length; i++) {
      for (let j = i + 1; j < classrooms.length; j++) {
        let changed = true;
        while (changed && swaps < active.length) {
          changed = false;
          const source = states.get(classrooms[i].id)!, target = states.get(classrooms[j].id)!;
          if (Math.abs(source.remarkTotal - target.remarkTotal) <= 1 &&
              !mapNeedsBalancing(source.remark, target.remark) &&
              !mapNeedsBalancing(source.originGender, target.originGender) &&
              !mapNeedsBalancing(source.originLevel, target.originLevel)) break;
          const left = ordered.filter(s => s.assignedClassId === classrooms[i].id);
          const right = ordered.filter(s => s.assignedClassId === classrooms[j].id);
          search: for (const a of left) for (const b of right) {
            if (!swapFitsQuota(source, target, a, b)) continue;
            const change = Number(isRemark(b)) - Number(isRemark(a));
            const totalDelta = squareDelta(source.remarkTotal, change) + squareDelta(target.remarkTotal, -change);
            if (totalDelta > 0) continue;
            let categoryDelta = 0;
            const remarksA = remarksOf(a), remarksB = remarksOf(b);
            for (const category of BALANCED_REMARK_CATEGORIES) {
              const amount = Number(remarksB.includes(category)) - Number(remarksA.includes(category));
              if (amount === 0) continue;
              categoryDelta += squareDelta(count(source.remark, category), amount) + squareDelta(count(target.remark, category), -amount);
            }
            let improves = totalDelta < 0 || (totalDelta === 0 && categoryDelta < 0);
            if (totalDelta === 0 && categoryDelta === 0) {
              const genderDelta = mapSwapDelta(source.originGender, target.originGender, originClassKey(a) + ':' + a.gender, originClassKey(b) + ':' + b.gender);
              improves = genderDelta < 0 || (genderDelta === 0 && mapSwapDelta(source.originLevel, target.originLevel, originClassKey(a) + ':' + a.level, originClassKey(b) + ':' + b.level) < 0);
            }
            if (improves && trySwap(a, b)) {
              swaps++; changed = true; break search;
            }
          }
        }
      }
    }
    return swaps > 0;
  };

  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const student of ordered) {
      const source = states.get(student.assignedClassId!)!;
      let bestId = student.assignedClassId!, bestDelta: Score = zero;
      const removeDelta = delta(source, student, -1);
      for (const cls of classrooms) {
        const destination = states.get(cls.id)!;
        if (destination === source || source.load - loadOf(student) < quota.minimum ||
            destination.load + loadOf(student) > quota.maximum || !safe(destination, student)) continue;
        const candidateDelta = sum(removeDelta, delta(destination, student, 1));
        if (less(candidateDelta, bestDelta)) { bestDelta = candidateDelta; bestId = cls.id; }
      }
      if (bestId !== student.assignedClassId) {
        add(source, student, -1);
        add(states.get(bestId)!, student, 1);
        student.assignedClassId = bestId;
        changed = true;
      }
    }
    changed = improveDistributions() || changed;
    const reach = Math.min(32, active.length - 1);
    for (let i = 0; i < active.length; i++) {
      for (let offset = 1; offset <= reach && i + offset < active.length; offset++) {
        changed = trySwap(active[i], active[i + offset]) || changed;
      }
    }
    if (!changed) break;
  }

  // Excluded records are assigned only after counted students. They contribute
  // no load, remark, name, origin or separation constraints to the calculation.
  const excluded = result.filter(s => !isActive(s));
  const recordCounts = new Map(classrooms.map(c => [c.id, excluded.filter(s => s.placementLocked && s.assignedClassId === c.id).length]));
  for (const student of excluded.filter(s => !s.placementLocked)) {
    const target = classrooms.reduce((best, next) => recordCounts.get(next.id)! < recordCounts.get(best.id)! ? next : best);
    student.assignedClassId = target.id;
    recordCounts.set(target.id, recordCounts.get(target.id)! + 1);
  }
  if (!supportQuotaStatus(result, classrooms, reduction).satisfied) throw new SupportQuotaError('invalid-result');
  return result;
}



