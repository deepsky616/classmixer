import { Student, Classroom, StudentCategory, Gender, AcademicLevel } from './types';
import { v4 as uuidv4 } from 'uuid';
import { KOREAN_CLASS_LABELS, EXCLUDED_CATEGORIES } from './constants';
export { parseCSV } from './csv';
import { lockedPlacementError } from './placements';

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

// Browser-only deterministic optimizer. No credentials or network APIs.
const givenName = (s: Student) => s.name.length > 1 ? s.name.slice(1) : s.name;
const isActive = (s: Student) => !EXCLUDED_CATEGORIES.includes(s.category);
const isRemark = (s: Student) => [
  StudentCategory.SpecialEd, StudentCategory.LearningDiff, StudentCategory.FamilyEnv,
  StudentCategory.PeerRel, StudentCategory.Adaptability,
].includes(s.category);

interface Bucket {
  total: number;
  load: number;
  special: number;
  gender: Map<string, number>;
  level: Map<string, number>;
  origin: Map<string, number>;
  remark: Map<string, number>;
  names: Map<string, number>;
  groups: Map<string, number>;
}
const bucket = (): Bucket => ({
  total: 0, load: 0, special: 0, gender: new Map(), level: new Map(),
  origin: new Map(), remark: new Map(), names: new Map(), groups: new Map(),
});
const count = (map: Map<string, number>, key: string) => map.get(key) ?? 0;
const increment = (map: Map<string, number>, key: string, amount: number) => map.set(key, count(map, key) + amount);
const squareDelta = (value: number, amount: number) => (value + amount) ** 2 - value ** 2;

// At fixed totals, minimizing the sum of squares minimizes imbalance.
// The highest soft priority is effective load (active + support × reduction).
export const ASSIGNMENT_WEIGHTS = { load: 1000, special: 5000, gender: 25, level: 15, origin: 3, remark: 10, total: 1 } as const;

export function autoAssignStudents(students: Student[], classrooms: Classroom[], specialEdReduction = 2): Student[] {
  const lockedError = lockedPlacementError(students, classrooms);
  if (lockedError) throw new Error(lockedError);
  if (!classrooms.length) return students.map(s => ({ ...s, assignedClassId: null }));
  if (new Set(students.map(s => s.id)).size !== students.length) throw new Error('Duplicate student IDs');
  if (new Set(classrooms.map(c => c.id)).size !== classrooms.length) throw new Error('Duplicate class IDs');
  const reduction = Math.max(0, Math.min(10, Math.floor(specialEdReduction) || 0));
  const result = students.map(s => ({ ...s, assignedClassId: s.placementLocked ? s.assignedClassId : null }));
  const states = new Map(classrooms.map(c => [c.id, bucket()]));
  const weights = ASSIGNMENT_WEIGHTS;
  const loadOf = (s: Student) => isActive(s) ? 1 + (s.category === StudentCategory.SpecialEd ? reduction : 0) : 0;
  const delta = (state: Bucket, s: Student, direction: number) => {
    let score = weights.total * squareDelta(state.total, direction);
    score += weights.origin * squareDelta(count(state.origin, s.currentClass), direction);
    if (isActive(s)) {
      score += weights.load * squareDelta(state.load, direction * loadOf(s));
      score += weights.gender * squareDelta(count(state.gender, s.gender), direction);
      score += weights.level * squareDelta(count(state.level, s.level), direction);
    }
    if (s.category === StudentCategory.SpecialEd) score += weights.special * squareDelta(state.special, direction);
    if (isRemark(s)) score += weights.remark * squareDelta(count(state.remark, s.category), direction);
    return score;
  };
  const add = (state: Bucket, s: Student, direction: number) => {
    state.total += direction;
    state.load += direction * loadOf(s);
    increment(state.origin, s.currentClass, direction);
    increment(state.names, givenName(s), direction);
    if (s.separationGroup) increment(state.groups, s.separationGroup, direction);
    if (isActive(s)) {
      increment(state.gender, s.gender, direction);
      increment(state.level, s.level, direction);
    }
    if (s.category === StudentCategory.SpecialEd) state.special += direction;
    if (isRemark(s)) increment(state.remark, s.category, direction);
  };
  const groupSafe = (state: Bucket, s: Student) => !s.separationGroup || count(state.groups, s.separationGroup) === 0;
  const safe = (state: Bucket, s: Student) => groupSafe(state, s) && count(state.names, givenName(s)) === 0;
  const frequency = new Map<string, number>();
  const groupFrequency = new Map<string, number>();
  result.forEach(s => {
    increment(frequency, givenName(s), 1);
    if (s.separationGroup) increment(groupFrequency, s.separationGroup, 1);
    if (s.placementLocked) add(states.get(s.assignedClassId!)!, s, 1);
  });
  // Place support students and students with more separation constraints first.
  const ordered = result.filter(s => !s.placementLocked).sort((a, b) =>
    Number(b.category === StudentCategory.SpecialEd) - Number(a.category === StudentCategory.SpecialEd) ||
    (count(groupFrequency, b.separationGroup ?? '') + count(frequency, givenName(b))) -
    (count(groupFrequency, a.separationGroup ?? '') + count(frequency, givenName(a))) ||
    a.level.localeCompare(b.level) ||
    a.currentClass.localeCompare(b.currentClass, 'ko', { numeric: true }) ||
    a.currentNumber - b.currentNumber || a.name.localeCompare(b.name, 'ko'));
  for (const student of ordered) {
    let candidates = classrooms.filter(c => safe(states.get(c.id)!, student));
    if (!candidates.length) candidates = classrooms.filter(c => groupSafe(states.get(c.id)!, student));
    // Infeasible constraints are reported by validateAssignment, never silently certified.
    if (!candidates.length) candidates = classrooms;
    const target = candidates.reduce((best, next) =>
      delta(states.get(next.id)!, student, 1) < delta(states.get(best.id)!, student, 1) ? next : best);
    student.assignedClassId = target.id;
    add(states.get(target.id)!, student, 1);
  }

  // Bounded local improvement: moves optimize load; swaps improve gender/group/origin balance.
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const student of ordered) {
      const source = states.get(student.assignedClassId!)!;
      let bestId = student.assignedClassId!, bestDelta = 0;
      const removeDelta = delta(source, student, -1);
      for (const cls of classrooms) {
        const destination = states.get(cls.id)!;
        if (destination === source || !safe(destination, student)) continue;
        const candidateDelta = removeDelta + delta(destination, student, 1);
        if (candidateDelta < bestDelta) { bestDelta = candidateDelta; bestId = cls.id; }
      }
      if (bestId !== student.assignedClassId) {
        add(source, student, -1);
        add(states.get(bestId)!, student, 1);
        student.assignedClassId = bestId;
        changed = true;
      }
    }
    const reach = Math.min(32, result.length - 1);
    for (let i = 0; i < result.length; i++) {
      for (let offset = 1; offset <= reach && i + offset < result.length; offset++) {
        const a = result[i], b = result[i + offset];
        if (a.placementLocked || b.placementLocked || a.assignedClassId === b.assignedClassId || isActive(a) !== isActive(b) ||
            (a.category === StudentCategory.SpecialEd) !== (b.category === StudentCategory.SpecialEd)) continue;
        const stateA = states.get(a.assignedClassId!)!, stateB = states.get(b.assignedClassId!)!;
        const removeDelta = delta(stateA, a, -1) + delta(stateB, b, -1);
        add(stateA, a, -1); add(stateB, b, -1);
        const improve = safe(stateA, b) && safe(stateB, a) &&
          removeDelta + delta(stateA, b, 1) + delta(stateB, a, 1) < 0;
        if (improve) {
          add(stateA, b, 1); add(stateB, a, 1);
          [a.assignedClassId, b.assignedClassId] = [b.assignedClassId, a.assignedClassId];
          changed = true;
        } else { add(stateA, a, 1); add(stateB, b, 1); }
      }
    }
    if (!changed) break;
  }
  return result;
}



