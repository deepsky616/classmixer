import { v4 as uuidv4 } from 'uuid';
import { StudentCategory, type Student } from './types';
import { KOREAN_CLASS_LABELS } from './constants';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_STUDENTS = 3000;

// RFC 4180-style parser: escaped quotes, embedded newlines, CRLF and BOM.
export function parseCSVRows(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, closed = false;
  const pushField = () => { row.push(field); field = ''; closed = false; };
  const pushRow = () => { pushField(); if (row.some(value => value.trim())) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else field += char;
    } else if (char === ',' ) pushField();
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      pushRow();
    } else if (char === '"' && !field && !closed) quoted = true;
    else {
      if (closed || char === '"') throw new Error('CSV 따옴표 형식이 올바르지 않습니다.');
      field += char;
    }
  }
  if (quoted) throw new Error('CSV 따옴표가 닫히지 않았습니다.');
  if (field || row.length || closed) pushRow();
  return rows;
}

const categories: Record<string, StudentCategory> = {
  '': StudentCategory.Normal, '일반': StudentCategory.Normal,
  '전출': StudentCategory.TransferOut, '유예': StudentCategory.Deferral,
  '면제': StudentCategory.Exemption, '유급': StudentCategory.Retention,
  '도움': StudentCategory.SpecialEd, '도움반': StudentCategory.SpecialEd,
  '학습': StudentCategory.LearningDiff, '학습부진': StudentCategory.LearningDiff,
  '쌍둥이': StudentCategory.Twin, '가정': StudentCategory.FamilyEnv,
  '가정환경': StudentCategory.FamilyEnv, '관계': StudentCategory.PeerRel,
  '급우관계': StudentCategory.PeerRel, '적응': StudentCategory.Adaptability,
  '환경적응': StudentCategory.Adaptability, '환경적응력': StudentCategory.Adaptability,
  '학생선수': StudentCategory.Athlete, '학생 선수': StudentCategory.Athlete,
};

const ROSTER_FIELDS = ['학년', '학급', '번호', '이름', '성별(남/여)', '그룹(A/B/C)'];
const REMARK_LABELS = '전출/유예/면제/유급/도움/학습/쌍둥이/가정/관계/적응';
export const LEGACY_STUDENT_CSV_HEADER = [...ROSTER_FIELDS, `비고(${REMARK_LABELS})`];
export const STUDENT_CSV_HEADER = [...ROSTER_FIELDS, `비고(${REMARK_LABELS}/학생선수)`];

function priorityClass(value: string): string | null {
  if (!value) return null;
  const label = value.replace(/반$/, '');
  const labels = KOREAN_CLASS_LABELS;
  const number = labels.includes(label) ? labels.indexOf(label) + 1 : /^\d{1,2}$/.test(label) ? Number(label) : 0;
  return number >= 1 && number <= 30 ? 'class-' + number : null;
}

export function parseStudentCSV(text: string): Student[] {
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) throw new Error('CSV 파일은 2MB 이하여야 합니다.');
  const rows = parseCSVRows(text);
  const header = rows.shift()?.map(value => value.trim());
  const split = !!header && ['학년', '현학년'].includes(header[0]) &&
    ['학급', '현학급'].includes(header[1]) && ['번호', '현번호'].includes(header[2]);
  const nameIndex = split ? 3 : 2;
  const optionalIndex = nameIndex + 3;
  if (!header || (!split && !(header[0] === '현학년' && header[1] === '현학급-현번호')) ||
      header.length < optionalIndex || header.length > optionalIndex + 3 ||
      header[nameIndex] !== '이름' || !header[nameIndex + 1]?.startsWith('성별') ||
      !header[nameIndex + 2]?.startsWith('그룹') ||
      (header[optionalIndex] !== undefined && !header[optionalIndex].startsWith('비고')) ||
      (header[optionalIndex + 1] !== undefined && header[optionalIndex + 1] !== '분리그룹') ||
      (header[optionalIndex + 2] !== undefined && header[optionalIndex + 2] !== '우선배치반')) {
    throw new Error('CSV 열 제목이 양식과 다릅니다. 학년·학급·번호가 구분된 새 양식 또는 기존 양식을 사용하세요.');
  }
  if (!rows.length) throw new Error('CSV에 학생이 없습니다.');
  if (rows.length > MAX_STUDENTS) throw new Error('학생은 최대 3,000명까지 불러올 수 있습니다.');
  const positions = new Set<string>();
  return rows.map((row, index) => {
    const fail = (reason: string): never => { throw new Error(`학생 ${index + 1}행: ${reason}`); };
    if (row.length !== header.length) fail('열 수가 양식과 다릅니다.');
    const values = row.map(value => value.trim());
    const grade = values[0];
    const name = values[nameIndex], rawGender = values[nameIndex + 1], rawLevel = values[nameIndex + 2];
    const rawRemarks = values[optionalIndex] ?? '', separationGroup = values[optionalIndex + 1] ?? '';
    const rawPriority = values[optionalIndex + 2] ?? '';
    if (!/^(?:[1-9]|1[0-2])$/.test(grade)) fail('학년은 1~12 숫자로 입력하세요.');
    let classText: string, numberText: string;
    if (split) {
      classText = values[1]; numberText = values[2];
      if (!/^\d{1,2}$/.test(classText) || Number(classText) < 1) fail('학급은 1~99 숫자로 입력하세요.');
      if (!/^\d{1,3}$/.test(numberText) || Number(numberText) < 1) fail('번호는 1~999 숫자로 입력하세요.');
    } else {
      const position = /^(\d{1,2})-(\d{1,3})$/.exec(values[1]);
      if (!position || Number(position[1]) < 1 || Number(position[2]) < 1) fail('현학급-현번호 형식을 확인하세요.');
      classText = position![1]; numberText = position![2];
    }
    if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/u.test(name) || /^[=+\-@＝＋－＠]/u.test(name)) fail('이름이 비어 있거나 사용할 수 없는 문자가 있습니다.');
    const gender = rawGender === '남' || rawGender.toUpperCase() === 'M' ? 'M'
      : rawGender === '여' || rawGender.toUpperCase() === 'F' ? 'F' : null;
    if (!gender) fail('성별은 남/여 또는 M/F로 입력하세요.');
    const level = rawLevel.toUpperCase();
    if (!['A', 'B', 'C'].includes(level)) fail('그룹은 A/B/C로 입력하세요.');
    const remarks = new Set<StudentCategory>();
    for (const token of rawRemarks.split(/[,，/／·、;；\r\n]+/u)) {
      const label = token.trim();
      if (!Object.hasOwn(categories, label)) fail('비고는 양식에 있는 분류만 쉼표 등으로 구분해 입력하세요. 예: 쌍둥이, 학습부진. 상담 내용 등 상세 사유는 입력하지 마세요.');
      const category = categories[label];
      if (category !== StudentCategory.Normal) remarks.add(category);
    }
    const [category = StudentCategory.Normal, ...additionalCategories] = remarks;
    if (separationGroup && !/^[A-Za-z0-9_-]{1,32}$/.test(separationGroup)) fail('분리그룹은 영문·숫자·밑줄·하이픈으로 32자 이내의 임의 코드를 사용하세요.');
    const assignedClassId = priorityClass(rawPriority);
    if (rawPriority && !assignedClassId) fail('우선배치반은 1~30 또는 가반·나반 같은 표시를 사용하세요.');
    const currentClass = String(Number(classText));
    const currentNumber = Number(numberText);
    const key = `${grade}:${currentClass}:${currentNumber}`;
    if (positions.has(key)) fail('같은 학년·반·번호가 중복됩니다.');
    positions.add(key);
    return {
      id: uuidv4(), name, gender: gender!, level: level as Student['level'],
      category, currentGrade: Number(grade),
      currentClass, currentNumber, assignedClassId,
      ...(additionalCategories.length ? { additionalCategories } : {}),
      ...(rawPriority ? { placementLocked: true } : {}),
      ...(separationGroup ? { separationGroup } : {}),
    };
  });
}

export async function parseCSV(file: File): Promise<Student[]> {
  if (file.size > MAX_FILE_BYTES) throw new Error('CSV 파일은 2MB 이하여야 합니다.');
  return parseStudentCSV(await file.text());
}


