export type Gender = 'M' | 'F';
export type AcademicLevel = 'A' | 'B' | 'C';

export enum StudentCategory {
  Normal = 'NORMAL',
  // SameName removed - logic handled dynamically via UI
  Twin = 'TWIN', // 쌍둥이
  LearningDiff = 'LEARNING_DIFF', // 학습부진
  SpecialEd = 'SPECIAL_ED', // 도움반
  TransferOut = 'TRANSFER_OUT', // 전출
  Deferral = 'DEFERRAL', // 유예
  Exemption = 'EXEMPTION', // 면제
  Retention = 'RETENTION', // 유급
  FamilyEnv = 'FAMILY_ENV', // 가정환경
  PeerRel = 'PEER_REL', // 급우관계
  Adaptability = 'ADAPTABILITY', // 환경적응력
  Athlete = 'ATHLETE' // 학생선수
}

export interface Student {
  id: string;
  name: string;
  gender: Gender;
  level: AcademicLevel; // Renamed to 'Group' in UI, keeping 'level' in code for consistency
  category: StudentCategory;
  additionalCategories?: StudentCategory[];
  currentGrade: number; // 현학년
  currentClass: string; // 현학급
  currentNumber: number; // 현번호
  assignedClassId: string | null;
  placementLocked?: boolean; // Manually placed students stay in this class during automatic assignment.
  separationGroup?: string; // Optional arbitrary code: members must be in different classes.
}

export interface Classroom {
  id: string;
  name: string;
}

export interface ClassStats {
  total: number;
  male: number;
  female: number;
  transferOut: number;
  categories: Record<StudentCategory, number>;
}
