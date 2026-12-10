import type { ReviewPeekStart } from '../shared/review-model';

export type PeekStepText = NonNullable<ReviewPeekStart['walkSteps']>[number];

/** A walk step that covers the definition Peek shows. */
export interface CoveringStep {
  readonly id: string;
  readonly title: string;
  readonly walkId: string;
  readonly start: number;
  readonly end: number;
  readonly placeIndex: number;
  readonly ranges: readonly (readonly [number, number])[];
  /** The definition is one of the step's places, not only evidence of it. */
  readonly place: boolean;
  /** One of those places covers the definition's first line. */
  readonly header: boolean;
  readonly text: PeekStepText | null;
}

/**
 * The walk steps that cover the definition Peek shows (`start.line` to `end`), most relevant
 * first. A step that has the definition as one of its places comes before one that only cites
 * it as evidence; one covering its first line before one pointing into its body; one in the
 * walk the peek came from before another walk's; then the walks' own order.
 */
export function coveringStepsOf(start: ReviewPeekStart, end: number): CoveringStep[] {
  const texts = new Map((start.walkSteps ?? []).map((step) => [step.stepId, step]));
  const steps = new Map<string, CoveringStep>();
  for (const ref of start.walkRefs ?? []) {
    if (ref.side !== start.side || ref.path !== start.path || ref.start > end || ref.end < start.line) {
      continue;
    }
    const id = ref.stepId ?? '?';
    const kept = steps.get(id);
    const place = ref.evidence !== true;
    const header = place && ref.start <= start.line && ref.end >= start.line;
    steps.set(
      id,
      kept === undefined
        ? {
            id,
            title: ref.stepTitle ?? '',
            walkId: ref.walkId ?? texts.get(id)?.walkId ?? '',
            start: ref.start,
            end: ref.end,
            placeIndex: ref.placeIndex ?? 0,
            ranges: [[ref.start, ref.end]],
            place,
            header,
            text: texts.get(id) ?? null,
          }
        : {
            ...kept,
            start: Math.min(kept.start, ref.start),
            end: Math.max(kept.end, ref.end),
            ranges: [...kept.ranges, [ref.start, ref.end]],
            place: kept.place || place,
            header: kept.header || header,
          },
    );
  }
  const walkOrder = new Map<string, number>();
  for (const step of start.walkSteps ?? []) {
    if (!walkOrder.has(step.walkId)) {
      walkOrder.set(step.walkId, walkOrder.size);
    }
  }
  const rank = (step: CoveringStep): number[] => [
    step.place ? 0 : 1,
    step.header ? 0 : 1,
    start.walkId !== undefined && step.walkId === start.walkId ? 0 : 1,
    walkOrder.get(step.walkId) ?? 999,
    step.text?.index ?? 999,
  ];
  const compare = (a: CoveringStep, b: CoveringStep): number => {
    const left = rank(a);
    const right = rank(b);
    for (let index = 0; index < left.length; index += 1) {
      const difference = (left[index] ?? 0) - (right[index] ?? 0);
      if (difference !== 0) {
        return difference;
      }
    }
    return a.id.localeCompare(b.id, undefined, { numeric: true });
  };
  return [...steps.values()].sort(compare);
}
