import type { JSX } from 'react';
import { ShortThenMore } from './DiscussionAnswer';
import { Markdown } from './Markdown';
import { Inline } from './review-code';

/** A step's "Why it matters", read as base text before any Show more. */
export function WhyItMatters({ why, title, origin }: { readonly why: string; readonly title: string; readonly origin: string }): JSX.Element | null {
  if (why === '') return null;
  return (
    <>
      <div className="rv-section-title">{title}</div>
      <div className="rv-explanation rv-reading rv-prepared" data-ev="step-why" data-quote-source="explanation" data-quote-origin={origin}>
        <Markdown text={why} />
      </div>
    </>
  );
}

/**
 * A walk step's prepared explanation, laid out as the walk shows it (DSP-232: Peek shows the
 * same layout): the summary, the body with "Why it matters" before Show more, and the details.
 */
export function PreparedStepExplanation({
  summary,
  body,
  why,
  details,
  whyTitle,
  origin,
  walkPresentation,
}: {
  readonly summary: string;
  readonly body: string;
  readonly why: string;
  readonly details: string;
  readonly whyTitle: string;
  readonly origin: string;
  readonly walkPresentation?: { readonly profile: string; readonly version: number } | undefined;
}): JSX.Element {
  // DSP-199: an Essentials walk from instruction version 12 on has no summary above its short part: the body is the summary.
  const showSummary = summary !== '' && !(walkPresentation?.profile === 'essens' && walkPresentation.version >= 12);
  return (
    <div className="rv-walk-explanation" data-ev="step-prepared-explanation">
      {showSummary && (
        <p className="rv-summary" data-quote-source="explanation" data-quote-origin={origin}>
          <Inline text={summary} />
        </p>
      )}
      {/* DSP-181: a walk prepared in a profile may carry a deepening, read behind Show more as an answer's is.
          DSP-195: "Why it matters" is base text, so it is read before the Show more control, not after it. */}
      {details !== '' ? (
        <div className="rv-explanation rv-reading rv-prepared" data-quote-source="explanation" data-quote-origin={origin}>
          <ShortThenMore short={body} base={<WhyItMatters why={why} title={whyTitle} origin={origin} />} details={details} />
        </div>
      ) : (
        <>
          <div className="rv-explanation rv-reading rv-prepared" data-quote-source="explanation" data-quote-origin={origin}>
            <Markdown text={body} />
          </div>
          <WhyItMatters why={why} title={whyTitle} origin={origin} />
        </>
      )}
    </div>
  );
}
