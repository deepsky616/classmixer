import { StudentCategory } from './types';
import { User, Users, BookOpen, UserMinus, Home, HeartHandshake, Sprout, Heart, Clock, FileX, RotateCcw, Medal } from 'lucide-react';
import React from 'react';

export { EXCLUDED_CATEGORIES } from './assignmentPolicy';

export const CATEGORY_CONFIG: Record<StudentCategory, { label: string; color: string; icon: React.ReactNode }> = {
  [StudentCategory.Normal]: { 
    label: '일반', 
    color: 'bg-white border-gray-200 text-gray-700',
    icon: <User className="w-3 h-3" />
  },
  [StudentCategory.Twin]: { 
    label: '쌍둥이', 
    color: 'bg-purple-50 border-purple-200 text-purple-700',
    icon: <Users className="w-3 h-3" />
  },
  [StudentCategory.LearningDiff]: { 
    label: '학습부진', 
    color: 'bg-yellow-50 border-yellow-200 text-yellow-700',
    icon: <BookOpen className="w-3 h-3" />
  },
  [StudentCategory.SpecialEd]: { 
    label: '도움반', 
    color: 'bg-rose-50 border-rose-200 text-rose-700',
    icon: <Heart className="w-3 h-3" />
  },
  [StudentCategory.TransferOut]: { 
    label: '전출', 
    color: 'bg-gray-100 border-gray-300 text-gray-400 dashed-border',
    icon: <UserMinus className="w-3 h-3" />
  },
  [StudentCategory.Deferral]: { 
    label: '유예', 
    color: 'bg-stone-100 border-stone-300 text-stone-400 dashed-border',
    icon: <Clock className="w-3 h-3" />
  },
  [StudentCategory.Exemption]: { 
    label: '면제', 
    color: 'bg-zinc-100 border-zinc-300 text-zinc-400 dashed-border',
    icon: <FileX className="w-3 h-3" />
  },
  [StudentCategory.Retention]: { 
    label: '유급', 
    color: 'bg-slate-100 border-slate-300 text-slate-400 dashed-border',
    icon: <RotateCcw className="w-3 h-3" />
  },
  [StudentCategory.FamilyEnv]: { 
    label: '가정환경', 
    color: 'bg-lime-50 border-lime-200 text-lime-700',
    icon: <Home className="w-3 h-3" />
  },
  [StudentCategory.PeerRel]: { 
    label: '급우관계', 
    color: 'bg-indigo-50 border-indigo-200 text-indigo-700',
    icon: <HeartHandshake className="w-3 h-3" />
  },
  [StudentCategory.Adaptability]: { 
    label: '환경적응', 
    color: 'bg-orange-50 border-orange-200 text-orange-700',
    icon: <Sprout className="w-3 h-3" />
  },
  [StudentCategory.Athlete]: {
    label: '학생선수',
    color: 'bg-cyan-50 border-cyan-200 text-cyan-700',
    icon: <Medal className="w-3 h-3" />
  },
};

export const DUPLICATE_COLORS = [
  { border: 'border-red-500', text: 'text-red-700', ring: 'ring-red-200' },
  { border: 'border-blue-500', text: 'text-blue-700', ring: 'ring-blue-200' },
  { border: 'border-emerald-500', text: 'text-emerald-700', ring: 'ring-emerald-200' },
  { border: 'border-amber-500', text: 'text-amber-700', ring: 'ring-amber-200' },
  { border: 'border-violet-500', text: 'text-violet-700', ring: 'ring-violet-200' },
  { border: 'border-pink-500', text: 'text-pink-700', ring: 'ring-pink-200' },
  { border: 'border-cyan-500', text: 'text-cyan-700', ring: 'ring-cyan-200' },
  { border: 'border-fuchsia-500', text: 'text-fuchsia-700', ring: 'ring-fuchsia-200' },
];

export const TOTAL_CLASSES = 4;
export const TOTAL_STUDENTS_MOCK = 100;
export const KOREAN_CLASS_LABELS = ['가', '나', '다', '라', '마', '바', '사', '아', '자', '차'];
