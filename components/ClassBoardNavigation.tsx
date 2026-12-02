import { useCallback, useEffect, useState, type RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Classroom } from '../types';

interface Props {
  boardRef: RefObject<HTMLElement | null>;
  rowRef: RefObject<HTMLDivElement | null>;
  classrooms: Classroom[];
}

const tolerance = 1;

function measureBoard(board: HTMLElement, row: HTMLDivElement) {
  const maximum = Math.max(0, board.scrollWidth - board.clientWidth);
  const boardLeft = board.getBoundingClientRect().left + board.clientLeft;
  const paddingLeft = parseFloat(getComputedStyle(board).paddingLeft) || 0;
  const positions = Array.from(row.children, column => {
    const left = board.scrollLeft + column.getBoundingClientRect().left - boardLeft - paddingLeft;
    return Math.max(0, Math.min(maximum, left));
  });
  return { maximum, positions };
}

export function ClassBoardNavigation({ boardRef, rowRef, classrooms }: Props) {
  const [view, setView] = useState({ index: 0, overflow: false, atStart: true, atEnd: true });

  const sync = useCallback((board: HTMLElement, row: HTMLDivElement, selected?: number) => {
    const { maximum, positions } = measureBoard(board, row);
    const left = board.scrollLeft;
    const overflow = maximum > tolerance;
    const atStart = !positions.some(position => position < left - tolerance);
    const atEnd = !positions.some(position => position > left + tolerance);
    setView(previous => {
      // Several columns can share the rightmost offset on a wide screen.
      // Keep the one chosen in the list while it remains at its target.
      let index = selected ?? previous.index;
      if (selected === undefined && Math.abs((positions[index] ?? Infinity) - left) > tolerance) {
        index = positions.reduce((nearest, position, i) =>
          Math.abs(position - left) < Math.abs(positions[nearest] - left) ? i : nearest, 0);
      }
      return index === previous.index && overflow === previous.overflow && atStart === previous.atStart && atEnd === previous.atEnd
        ? previous : { index, overflow, atStart, atEnd };
    });
  }, []);

  useEffect(() => {
    const board = boardRef.current;
    const row = rowRef.current;
    if (!board || !row) return;
    const update = () => sync(board, row);
    update();
    board.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(board);
    observer.observe(row);
    return () => {
      observer.disconnect();
      board.removeEventListener('scroll', update);
    };
  }, [boardRef, rowRef, classrooms.length, sync]);

  const move = (target: { index: number } | { step: -1 | 1 }) => {
    const board = boardRef.current;
    const row = rowRef.current;
    if (!board || !row) return;
    const { positions } = measureBoard(board, row);
    let index: number;
    if ('index' in target) {
      index = target.index;
    } else if (target.step === 1) {
      index = positions.findIndex(left => left > board.scrollLeft + tolerance);
    } else {
      const left = board.scrollLeft - tolerance;
      index = positions.length - 1;
      while (index >= 0 && positions[index] >= left) index--;
    }
    if (positions[index] === undefined) return;
    board.scrollTo({ left: positions[index] });
    sync(board, row, index);
  };

  if (!view.overflow) return null;
  return (
    <div className="h-16 shrink-0 no-print">
      <nav aria-label="반 편성 화면 이동"
        className="fixed right-[max(0.75rem,env(safe-area-inset-right))] bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white p-1.5 shadow-lg max-w-[calc(100vw-1.5rem)]">
        <button type="button" className="control min-h-11 min-w-11 px-2 hover:bg-slate-100" aria-label="이전 반"
          aria-controls="class-board" disabled={view.atStart} onClick={() => move({ step: -1 })}>
          <ChevronLeft size={18} aria-hidden="true" /><span className="hidden sm:inline">이전 반</span>
        </button>
        <select className="control min-h-11 w-28 bg-white sm:w-32" aria-label="이동할 반" aria-controls="class-board"
          value={classrooms[view.index]?.id ?? classrooms[0].id}
          onChange={event => move({ index: classrooms.findIndex(room => room.id === event.target.value) })}>
          {classrooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
        </select>
        <button type="button" className="control min-h-11 min-w-11 px-2 hover:bg-slate-100" aria-label="다음 반"
          aria-controls="class-board" disabled={view.atEnd} onClick={() => move({ step: 1 })}>
          <span className="hidden sm:inline">다음 반</span><ChevronRight size={18} aria-hidden="true" />
        </button>
      </nav>
    </div>
  );
}
