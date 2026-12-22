export type Progress = (done: number, total: number) => void;
/** A load that several visits to a page can follow. A late joiner gets the latest count at once. */
export function follow<T>(work: (report: Progress) => Promise<T>): { done: Promise<T>; watch: (fn: Progress) => void } {
  const fns = new Set<Progress>();
  let last: [number, number] | null = null;
  const done = work((a, b) => { last = [a, b]; for (const fn of fns) fn(a, b); });
  return { done, watch: (fn) => { fns.add(fn); if (last) fn(...last); } };
}
