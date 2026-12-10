import type { JSX } from 'react';

export interface ExplanationActionsRowProps {
  readonly waiting: boolean;
  readonly selectedText: string;
  readonly moreLabel: string;
  readonly simplerLabel: string;
  readonly explainThisLabel: string;
  readonly askLabel: string;
  readonly askTitle?: string;
  readonly selectFirstTitle: string;
  readonly onMore: () => void;
  readonly onSimpler: () => void;
  readonly onExplainThis: (text: string) => void;
  readonly onAsk: () => void;
}

/** Reused deepening actions row for walk/peek explanation surfaces. */
export function ExplanationActionsRow({
  waiting,
  selectedText,
  moreLabel,
  simplerLabel,
  explainThisLabel,
  askLabel,
  askTitle,
  selectFirstTitle,
  onMore,
  onSimpler,
  onExplainThis,
  onAsk,
}: ExplanationActionsRowProps): JSX.Element {
  return (
    <div className="rv-deepen">
      <div className="rv-deepen-actions">
        <button type="button" data-ev="step-tell-more" disabled={waiting} onClick={onMore}>
          {moreLabel}
        </button>
        <button type="button" data-ev="step-explain-simpler" disabled={waiting} onClick={onSimpler}>
          {simplerLabel}
        </button>
        <button
          type="button"
          data-ev="step-explain-this"
          disabled={waiting || selectedText.trim() === ''}
          title={selectedText.trim() === '' ? selectFirstTitle : `${explainThisLabel}: "${selectedText.slice(0, 80)}"`}
          onClick={() => onExplainThis(selectedText.trim())}
        >
          {explainThisLabel}
        </button>
        <button type="button" className="rv-quiet" data-ev="step-continue-discussion" title={askTitle} onClick={onAsk}>
          {askLabel}
        </button>
      </div>
    </div>
  );
}
