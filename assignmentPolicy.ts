import { StudentCategory, type Student } from './types';

// Kept in the roster for record keeping, but never counted in the promoted class.
export const EXCLUDED_CATEGORIES: StudentCategory[] = [
  StudentCategory.TransferOut, StudentCategory.Deferral, StudentCategory.Exemption, StudentCategory.Retention,
];
export const BALANCED_REMARK_CATEGORIES: StudentCategory[] = [
  StudentCategory.SpecialEd, StudentCategory.LearningDiff, StudentCategory.FamilyEnv,
  StudentCategory.PeerRel, StudentCategory.Adaptability,
];
export const isCountedStudent = (student: Student): boolean => !EXCLUDED_CATEGORIES.includes(student.category);
export const isBalancedRemark = (student: Student): boolean => BALANCED_REMARK_CATEGORIES.includes(student.category);
export const originClassKey = (student: Pick<Student, 'currentGrade' | 'currentClass'>): string => `${student.currentGrade}:${student.currentClass}`;
