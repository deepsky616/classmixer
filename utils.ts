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
  
  // --- Class State Tracking ---
  interface ClassTracker {
      count: number;         // Active students (Total - Excluded)
      penalty: number;       // Load adjustment (e.g., +2 for Help Class)
      specialRemarksTotal: number; // For balancing "Remarks" count
      originStats: Record<string, number>; // Tracks ALL students assigned (Active + Excluded)
      assignedGivenNames: Set<string>; // Tracks GIVEN names (substring(1)) to prevent duplication
  }

  const classState: Record<string, ClassTracker> = classIds.reduce((acc, id) => {
    acc[id] = { 
        count: 0, 
        penalty: 0, 
        specialRemarksTotal: 0,
        originStats: {},
        assignedGivenNames: new Set()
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

  const assignToClass = (student: any, classId: string, isSpecialRemark: boolean) => {
      student.assignedClassId = classId;
      
      // IMPORTANT: Excluded categories (Transfer, Deferral, etc.) do NOT count towards the Active Load.
      if (!EXCLUDED_CATEGORIES.includes(student.category)) {
          classState[classId].count += 1;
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


  // --- Helper to Select Best Class ---
  const selectBestClass = (student: Student, candidateIds: string[] = classIds): string => {
      // 1. Filter out collisions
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

      // Priority 1: Origin Count
      let minOrigin = Infinity;
      safeCandidates.forEach(id => {
          const o = getOriginCount(id, student.currentClass);
          if (o < minOrigin) minOrigin = o;
      });

      const bestOriginCandidates = safeCandidates.filter(id => getOriginCount(id, student.currentClass) === minOrigin);

      // Priority 2: Effective Load
      let minLoad = Infinity;
      bestOriginCandidates.forEach(id => {
          const l = getEffectiveLoad(id);
          if (l < minLoad) minLoad = l;
      });

      const bestLoadCandidates = bestOriginCandidates.filter(id => getEffectiveLoad(id) === minLoad);

      return bestLoadCandidates[Math.floor(Math.random() * bestLoadCandidates.length)];
  };


  // --- Step 1: Assign Special Ed (Help Class) ---
  const specialEdStudents = workingStudents.filter(s => s.category === StudentCategory.SpecialEd);
  specialEdStudents.forEach((student) => {
      const targetId = selectBestClass(student, classIds);
      assignToClass(student, targetId, true);
      classState[targetId].penalty += specialEdReduction; 
  });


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

          const targetId = selectBestClass(student, candidates);
          assignToClass(student, targetId, false);
      });
  };

  processGeneralGroup(males);
  processGeneralGroup(females);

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

Rules:
1. Balance gender distribution across classes
2. Balance academic levels (A, B, C) across classes
3. Students with the same given name (ignoring surname/first character) should NOT be in the same class
4. Distribute students from the same current class evenly across new classes
5. Special education students (category: "도움반") count as ${specialEdReduction} regular students for load balancing
6. Categories to distribute evenly: "학습부진", "가정환경", "급우관계", "적응문제"
7. Excluded categories (do NOT count in load): "전출", "유예", "면제", "유급"
8. Twin students ("쌍둥이") should be in DIFFERENT classes

Students:
${JSON.stringify(studentData, null, 2)}

Classes:
${JSON.stringify(classData, null, 2)}

Respond with ONLY a JSON array where each element is {studentId: string, assignedClassId: string}.
Example: [{"studentId": "abc-123", "assignedClassId": "class-1"}, ...]`;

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