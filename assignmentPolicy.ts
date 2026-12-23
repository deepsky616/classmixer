import { StudentCategory, type Student } from './types';

// Kept in the roster for record keeping, but never counted in the promoted class.
export const EXCLUDED_CATEGORIES: StudentCategory[] = [
  StudentCategory.TransferOut, StudentCategory.Deferral, StudentCategory.Exemption, StudentCategory.Retention,
];
export const BALANCED_REMARK_CATEGORIES: StudentCategory[] = [
  StudentCategory.SpecialEd, StudentCategory.LearningDiff, StudentCategory.FamilyEnv,
  StudentCategory.PeerRel, StudentCategory.Adaptability, StudentCategory.Athlete,
];
export const hasCategory = (student: Student, category: StudentCategory): boolean =>
  student.category === category || (student.additionalCategories?.includes(category) ?? false);
export const studentCategories = (student: Student): StudentCategory[] =>
  [student.category, ...(student.additionalCategories ?? [])];
export const isCountedStudent = (student: Student): boolean =>
  !EXCLUDED_CATEGORIES.some(category => hasCategory(student, category));

export const isRetainedStudent = (student: Student) => hasCategory(student, StudentCategory.Retention);
const receivesLastNumber = (student: Student) =>
  hasCategory(student, StudentCategory.TransferOut) ||
  hasCategory(student, StudentCategory.Deferral) ||
  hasCategory(student, StudentCategory.Exemption);
export const compareStudentNames = (a: Student, b: Student) =>
  a.name.localeCompare(b.name, 'ko') || a.id.localeCompare(b.id);
export const comparePromotionOrder = (a: Student, b: Student) =>
  Number(receivesLastNumber(a)) - Number(receivesLastNumber(b)) || compareStudentNames(a, b);

export const isBalancedRemark = (student: Student): boolean =>
  isCountedStudent(student) && BALANCED_REMARK_CATEGORIES.some(category => hasCategory(student, category));
export const originClassKey = (student: Pick<Student, 'currentGrade' | 'currentClass'>): string => `${student.currentGrade}:${student.currentClass}`;
