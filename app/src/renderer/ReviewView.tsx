import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { walkDelegationAction } from '../shared/walk-delegation-action';
import type { CSSProperties, JSX, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { DiscussionActivity, DiscussionAnswer, PendingLine, ShortThenMore } from './DiscussionAnswer';
import { Markdown } from './Markdown';
import { PreparedStepExplanation } from './prepared-explanation';
import { ReviewDiscussion } from './ReviewDiscussion';
import { AgentPicker } from './AgentPicker';
import { AgentReviewResult, attemptLabel, isRunning, JobLine, JobNote, requestFailure } from './PairReview';
import { Inline, LineGutter, TokensView, asLocation, fileName, lineDigits, rangeText, useFiles, useRows, type Files } from './review-code';
import { FileTree, WalkTimeline, stationsOf, unitLabel, unitTitle } from './ReviewTimeline';
import { WORDS, pick, type ReviewWords } from './review-i18n';
import { paneOfStation, panesOf, stopsOf } from './walk-panes';
import {
  stepsWalks,
  type CheckKind,
  type CheckPoint,
  DEFAULT_PREFERENCES,
  EXPLANATION_WIDTH,
  NAVIGATION_WIDTH,
  isProsePath,
  wrapsLines,
  computeCoverage,
  changedLineKey,
  currentLineDecisions,
  heldOf,
  lineCount,
  undecidedLines,
  walkChangedLines,
  markedChangedLines,
  markedChangedRows,
  changesOutsideWalks,
  diffSkeletonRows,
  lineCoverage,
  type LineCoverage,
  type OutsideChange,
  type MarkedLines,
  placeDecisionView,
  scopeLocations,
  stillHeld,
  type DecisionOrigin,
  type DecisionRange,
  type HeldDecision,
  type HoldsAt,
  placeKey,
  referenceRows,
  reviewIdentityLabel,
  type CodeLevel,
  type CodeLocation,
  type CoverageSummary,
  type DiffFile,
  type DiffHunk,
  type DiffRow,
  type Lang,
  type LocalText,
  type ReviewPreferences,
  type Place,
  type ReviewBridge,
  type ReviewBundle,
  type ReviewDecision,
  type ReviewNote,
  type ReviewOpenOutcome,
  type ReviewSearchHit,
  type ReviewState,
  type RevisionSide,
  type Walk,
  type WalkStep,
} from '../shared/review-model';
import { inPreferenceOrder, stepContentHash } from '../shared/review-model';

/** DSP-200: what went wrong with the window's own language and widths, which are not the review. */
type PrefsProblem = 'read' | 'save';
import { changedPathsOf } from '../shared/reference-links';
import { PRESENTATION_INSTRUCTION_VERSION, PUBLIC_PROFILES, isPublicProfile, walkOutlineOf, type PresentationProfile, type PublicProfile, type WalkOutline } from '../shared/presentation-profiles';
import {
  WALK_TEXT,
  historyOf,
  shownItem,
  slotKey,
  wantsExplanation,
  type ExplanationAction,
  type ExplanationHistory,
  type ExplanationSlot,
  type StepExplanation,
  type StepExplanationOutcome,
} from '../shared/step-explanations';
import { usePresentationProfile, useStepExplanations } from './presentation-choice';
import type { DeepenRequest, DiscussionMessage, DiscussionRequest, SelectionQuote } from '../shared/review-discussion';
import { quoteRanges, readQuote } from './walk-selection';
import { delegationDecisionOf, generationStale, isPairError, type AgentJob, type DelegationBasis, type DelegationScope, type LineRange, type PairFile, type PairRecord, type PairWalk, type PanelFollow, type PanelState, type PeekWalkStep, type ReviewPairBridge, type ReviewPanelBridge } from '../shared/review-pair';
import { lineDecisionsFromPair, pairAgentBeside, pairHolds, pairOpFor, pairRanges } from '../shared/review-pair-walk';
import { KIND_WORDS, STATUS_WORDS, reviewThreadsOf, threadOfPoint, type ReviewThread } from '../shared/review-threads';
import { PairKeyContext, ReferenceLinksContext, type ReferenceLinks } from './DiscussionAnswer';
import { WalkContextPlaces } from './WalkContextPlaces';
import { MAX_CHARS_LIMIT, parseMaxChars, usePaneMaxChars } from './walk-pane-width';
import { STATUS_MARK, ThreadCard, ThreadContext, exchangesByThread, replyCountOf, type ThreadActions } from './ReviewThreads';
import { ExplanationActionsRow } from './ExplanationActionsRow';
import { definitionChoicesOf, definitionSitesOf, describeDefinitions, type DefinitionChoice, type DefinitionLookup, type DefinitionSite } from './definition-sites';
import { DefinitionPicker } from './definition-picker';
import { usePeekHint, type PeekHintHit } from './peek-hint';

declare global {
  interface Window {
    readonly dspatchReview?: ReviewBridge;
    /** The review's panel, Step and Discussion (30 October 2026). */
    readonly dspatchReviewPanel?: ReviewPanelBridge;
    /**
     * Save whatever the open review has not saved yet, and say when it is done. The
     * main process calls it before a review window closes (`review-windows.ts`).
     */
    __dspatchReviewFlush?: () => Promise<string>;
    /** What the scripted `review-window` scenario reads and drives, from the main process. */
    __dspatchReviewCheck?: ReviewCheck;
  }
}

/**
 * This page is the review's panel (Niclas's decision of 30 October 2026): the whole right
 * panel, Step and Discussion, belonging to the review, in its own window or docked in a code
 * window of it. It shows no walk of its own: Step follows the walk window, and what it asks
 * of the code (a step, a place, a reference) is done there. It keeps no record of its own.
 */
const PANEL_MODE = new URLSearchParams(window.location.search).get('view') === 'panel';

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function firstSymbolOf(text: string): string | null {
  const found = text.match(/[A-Za-z_][A-Za-z0-9_]*/);
  return found === null ? null : found[0];
}

function definitionPatternsOf(path: string, symbol: string): readonly RegExp[] {
  const escaped = escapeRegex(symbol);
  const lower = path.toLowerCase();
  if (lower.endsWith('.py')) {
    return [new RegExp(`^\\s*(?:async\\s+)?def\\s+${escaped}\\b`), new RegExp(`^\\s*class\\s+${escaped}\\b`)];
  }
  if (lower.endsWith('.rs')) {
    return [new RegExp(`^\\s*(?:pub\\s+)?(?:async\\s+)?fn\\s+${escaped}\\b`), new RegExp(`^\\s*(?:pub\\s+)?(?:struct|enum|trait|impl)\\s+${escaped}\\b`)];
  }
  if (lower.endsWith('.sh') || lower.endsWith('.bash')) {
    return [new RegExp(`^\\s*(?:function\\s+)?${escaped}\\s*\\(\\)\\s*\\{`)];
  }
  return [
    new RegExp(`^\\s*(?:template\\s*<[^>]+>\\s*)?(?:[A-Za-z_][\\w:<>,*&\\s]+\\s+)?${escaped}\\s*\\([^;]*\\)\\s*(?:const\\s*)?(?:\\{|$)`),
    new RegExp(`^\\s*(?:class|struct|enum)\\s+${escaped}\\b`),
  ];
}

function symbolAtOffset(text: string, offset: number): string | null {
  const found = [...text.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)];
  for (const match of found) {
    const start = match.index ?? -1;
    const symbol = match[0] ?? '';
    const end = start + symbol.length;
    if (offset >= start && offset <= end) {
      return symbol;
    }
  }
  return null;
}

function symbolPointInCode(
  root: HTMLElement,
  at: { readonly x: number; readonly y: number },
): { readonly side: RevisionSide; readonly path: string; readonly line: number; readonly symbol: string } | null {
  const document = root.ownerDocument;
  const withCaret = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { readonly offsetNode: Node; readonly offset: number } | null;
  };
  let node: Node | null = null;
  let offset = 0;
  if (typeof withCaret.caretRangeFromPoint === 'function') {
    const range = withCaret.caretRangeFromPoint(at.x, at.y);
    if (range !== null) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  } else if (typeof withCaret.caretPositionFromPoint === 'function') {
    const position = withCaret.caretPositionFromPoint(at.x, at.y);
    if (position !== null) {
      node = position.offsetNode;
      offset = position.offset;
    }
  }
  if (!(node instanceof Text)) {
    return null;
  }
  const row = node.parentElement?.closest('[data-sel-side][data-sel-path][data-sel-line]');
  if (!(row instanceof HTMLElement) || !root.contains(row)) {
    return null;
  }
  const sideRaw = row.dataset.selSide;
  const path = row.dataset.selPath ?? '';
  const lineRaw = Number.parseInt(row.dataset.selLine ?? '', 10);
  if ((sideRaw !== 'base' && sideRaw !== 'target') || path === '' || !Number.isFinite(lineRaw) || lineRaw <= 0) {
    return null;
  }
  const text = node.data;
  const local = Math.max(0, Math.min(offset, text.length));
  const symbol = symbolAtOffset(text, local) ?? (local > 0 ? symbolAtOffset(text, local - 1) : null);
  if (symbol === null) {
    return null;
  }
  return { side: sideRaw, path, line: lineRaw, symbol };
}

function quoteFromSymbol(hit: { readonly side: RevisionSide; readonly path: string; readonly line: number; readonly symbol: string }): Extract<SelectionQuote, { readonly kind: 'code' }> {
  return {
    kind: 'code',
    text: hit.symbol,
    segments: [{ side: hit.side, path: hit.path, start: hit.line, end: hit.line, from: 0, to: hit.symbol.length }],
  };
}

function functionLineOf(path: string, lines: readonly string[], symbol: string, fromLine: number): number | null {
  if (lines.length === 0) {
    return null;
  }
  const patterns = definitionPatternsOf(path, symbol);
  const inRange = Math.max(1, Math.min(fromLine, lines.length));
  const from = inRange - 1;
  const scan = (indexes: readonly number[]): number => {
    for (const index of indexes) {
      const line = lines[index] ?? '';
      if (patterns.some((pattern) => pattern.test(line))) {
        return index + 1;
      }
    }
    return -1;
  };
  const upward = scan(Array.from({ length: from + 1 }, (_value, offset) => from - offset));
  if (upward > 0) {
    return upward;
  }
  const downward = scan(Array.from({ length: lines.length - from - 1 }, (_value, offset) => from + 1 + offset));
  if (downward > 0) {
    return downward;
  }
  return null;
}

function overlapsRange(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return Math.max(aStart, bStart) <= Math.min(aEnd, bEnd);
}

function walkCoverageContext(bundle: ReviewBundle, quote: Extract<SelectionQuote, { readonly kind: 'code' }>, lang: Lang): { readonly inWalk: boolean; readonly context: string } {
  const matches: { readonly walkIndex: number; readonly walkTitle: string; readonly stepId: string; readonly stepTitle: string }[] = [];
  for (const [walkIndex, walk] of bundle.definition.walks.entries()) {
    for (const step of walk.steps) {
      const hit = step.refs.some((ref) =>
        quote.segments.some((segment) => segment.path === ref.path && segment.side === ref.side && overlapsRange(segment.start, segment.end, ref.start, ref.end)),
      );
      if (hit) {
        matches.push({
          walkIndex,
          walkTitle: pick(walk.title, lang),
          stepId: step.id,
          stepTitle: pick(step.title, lang),
        });
      }
    }
  }
  if (matches.length === 0) {
    return { inWalk: false, context: '' };
  }
  const lines = matches
    .slice(0, 5)
    .map((match) => `- Walk ${String(match.walkIndex + 1)} "${match.walkTitle}", step ${match.stepId} "${match.stepTitle}"`)
    .join('\n');
  return {
    inWalk: true,
    context: `Related walk steps for this symbol:\n${lines}`,
  };
}

/** Every code range the walks of this review reference, with the step that references it. */
function walkRefsOf(
  bundle: ReviewBundle,
  lang: Lang,
): readonly {
  readonly side: RevisionSide;
  readonly path: string;
  readonly start: number;
  readonly end: number;
  readonly stepId: string;
  readonly stepTitle: string;
  readonly walkId: string;
  readonly evidence: boolean;
  readonly placeIndex: number;
}[] {
  return bundle.definition.walks.flatMap((walk) =>
    walk.steps.flatMap((step) =>
      // `refs` lists the step's places first, in order; the rest is evidence, shown at its first place.
      step.refs.map((ref, index) => ({
        side: ref.side,
        path: ref.path,
        start: ref.start,
        end: ref.end,
        stepId: step.id,
        stepTitle: pick(step.title, lang),
        walkId: walk.id,
        evidence: ref.role === 'evidence',
        placeIndex: index < step.places.length ? index : 0,
      })),
    ),
  );
}

/** Every walk step's prepared explanation in `lang`, for Peek to show beside a definition. */
function walkStepsOf(bundle: ReviewBundle, lang: Lang): PeekWalkStep[] {
  return bundle.definition.walks.flatMap((walk) =>
    walk.steps.map((step, index) => ({
      walkId: walk.id,
      walkTitle: pick(walk.title, lang),
      stepId: step.id,
      index: index + 1,
      count: walk.steps.length,
      title: pick(step.title, lang),
      summary: pick(step.summary, lang),
      body: pick(step.body, lang),
      why: pick(step.why, lang),
      details: step.details === undefined ? '' : pick(step.details, lang),
    })),
  );
}

/**
 * Where an opened code location is (Niclas's trial, 30 October 2026): the file by name and
 * its folder, which revision and commit, and the lines; and the way back to where it was
 * opened from.
 */
function AwayBar({
  away,
  sha,
  back,
  onBack,
}: {
  readonly away: CodeLocation;
  readonly sha: string;
  /** What Back returns to: a step id or a location, or nothing to return to. */
  readonly back: string | null;
  readonly onBack: () => void;
}): JSX.Element {
  const folder = away.path.includes('/') ? away.path.slice(0, away.path.lastIndexOf('/') + 1) : '';
  return (
    <div className="rv-away" data-ev="away-bar">
      <span className="rv-away-where">
        <span className="rv-away-file" title={away.path}>
          {fileName(away.path)}
        </span>
        {folder !== '' && <span className="rv-away-folder">{folder}</span>}
        <span className={`rv-away-side rv-away-side-${away.side}`} data-ev="away-side">
          {away.side === 'base' ? 'From' : 'To'} · {sha.slice(0, 7)}
        </span>
        <span className="rv-away-lines">{away.start === away.end ? `line ${String(away.start)}` : `lines ${String(away.start)}–${String(away.end)}`}</span>
      </span>
      {back !== null && (
        <button type="button" className="rv-away-back" data-ev="away-back" onClick={onBack}>
          ← Back to {back}
        </button>
      )}
    </div>
  );
}

/** The scenario's view of a review window: readings, and the two gestures it makes. */
export interface ReviewCheckReading {
  readonly kind: 'opening' | 'chooser' | 'opened' | 'failed';
  readonly emptyText: string;
  readonly chooseNote: string | null;
  readonly title: string;
  readonly identity: string;
  readonly repository: string | null;
  readonly base: string | null;
  readonly target: string | null;
  readonly position: { readonly walkId: string | null; readonly stepId: string | null; readonly refIndex: number } | null;
  readonly stepIds: readonly string[];
  readonly saveText: string;
  readonly lang: Lang;
  /** Whether the chat's bridge reached this window. It must not. */
  readonly hasChatBridge: boolean;
  readonly hasReviewBridge: boolean;
  readonly overflowX: boolean;
  readonly documentWidth: number;
}

interface ReviewCheck {
  read(): ReviewCheckReading;
  /** Press the view's own "Open a review definition…" button. */
  choose(): boolean;
  /** Go to a step, as choosing it in the walk list does. */
  goToStep(stepId: string): boolean;
}

/** What the open review lends the scenario hook; empty while none is open. */
const openReviewHooks: {
  goToStep: ((stepId: string) => boolean) | null;
  position: (() => ReviewCheckReading['position']) | null;
  stepIds: (() => readonly string[]) | null;
} = { goToStep: null, position: null, stepIds: null };

/**
 * DSpatch's own review surface: a fixed revision pair, its complete diff, prepared
 * walks through it, and the reviewer's record — without Monaco, a loop, the graph
 * editor or an agent.
 *
 * Design rule since the first user observation (23 October 2026): help the reviewer
 * understand the current step, and let them open more when they need it. So the code
 * pane shows the precise lines a step explains — old and new, labelled, in soft
 * colours — with neutral context around them; the step panel leads with what the
 * step is about; detail, notes and decisions open on request.
 *
 * What the screen must never blur (REVIEW_COVERAGE_AND_CODE_WALKS.md §3): a walk's
 * plan, what has been opened, what the reviewer marked walked through, and what they
 * decided. Before/after colours mean old and new code, never accepted or rejected.
 */

// Around a place opened on its own, the code that surrounds it is shown at once (30 October 2026).
const FOCUS_MARGIN = 10;
const MORE_LINES = 20;
const GAP_CONTEXT = 3;

type CodeView = 'before' | 'both' | 'after';
type CodeScope = 'focus' | 'file';

/** How long a place must be on screen before it counts as opened. Longer than the arrival animation. */
const OPENED_AFTER_MS = 900;
type LeftTab = 'walks' | 'coverage' | 'notes' | 'search';

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function timeOf(iso: string, lang: Lang): string {
  if (iso === '') {
    return '';
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(lang === 'sv' ? 'sv-SE' : 'en-GB');
}

function short(sha: string): string {
  return sha.slice(0, 7);
}

/** Where a hunk is, in the reader's words rather than its internal id. */
function hunkWhere(hunk: DiffHunk, words: ReviewWords): string {
  const parts: string[] = [];
  if (hunk.targetCount > 0) {
    parts.push(words.newLines(rangeText({ start: hunk.targetStart, end: hunk.targetStart + hunk.targetCount - 1 })));
  } else {
    parts.push(words.removedAfter(hunk.targetStart));
  }
  if (hunk.baseCount > 0) {
    parts.push(words.oldLines(rangeText({ start: hunk.baseStart, end: hunk.baseStart + hunk.baseCount - 1 })));
  }
  return words.changeAt(fileName(hunk.path), parts.join(', '));
}

/** A change's exact lines as a place's marking (DSP-207). */
function exactMarked(locations: readonly CodeLocation[]): MarkedLines {
  return { path: locations[0]?.path ?? '', ranges: locations.map((location) => ({ side: location.side, start: location.start, end: location.end })), lines: lineCount(locations) };
}

/** The rows of exactly these changed lines: removed rows for `base` lines, added rows for `target` lines. */
function exactRows(rows: readonly DiffRow[], locations: readonly CodeLocation[]): number[] {
  const within = (side: RevisionSide, line: number | null): boolean => line !== null && locations.some((location) => location.side === side && location.start <= line && line <= location.end);
  return rows.flatMap((row, index) => ((row.kind === 'deleted' && within('base', row.baseLine)) || (row.kind === 'added' && within('target', row.targetLine)) ? [index] : []));
}

/** DSP-207: what is left of the review, line by line. */
interface Remaining {
  /** Every changed line of the diff, and those on which a decision or an accepted assessment holds. */
  readonly total: number;
  readonly decided: number;
  /** Changes no walk place covers, each with how much of it is decided. */
  readonly outside: readonly { readonly entry: OutsideChange; readonly lines: number; readonly decided: number; readonly outcome: 'accepted' | 'exempted' | null }[];
  /** Walk places with marked lines on which nothing holds yet. */
  readonly undecided: readonly { readonly stepId: string; readonly placeIndex: number; readonly label: LocalText; readonly where: readonly CodeLocation[]; readonly lines: number; readonly undecided: number }[];
}

function remainingOf(bundle: ReviewBundle, outside: readonly OutsideChange[], holds: HoldsAt, counts: LineCoverage): Remaining {
  const held = (location: CodeLocation): { decided: number; outcomes: Set<string> } => {
    const outcomes = new Set<string>();
    let decided = 0;
    for (let line = location.start; line <= location.end; line += 1) {
      const decision = holds(location.path, location.side, line);
      if (decision !== null) {
        decided += 1;
        outcomes.add(decision.outcome);
      }
    }
    return { decided, outcomes };
  };
  const { total, decided } = counts;
  const byPath = new Map(bundle.files.map((file) => [file.path, file] as const));
  const undecided: Remaining['undecided'][number][] = [];
  for (const walk of bundle.definition.walks) {
    for (const step of walk.steps) {
      step.places.forEach((place, placeIndex) => {
        const file = byPath.get(place.focus.path);
        if (file === undefined || file.binary) {
          return;
        }
        const rows = diffSkeletonRows(file.hunks, place.focus.side === 'base' ? place.focus.end : 0, place.focus.side === 'target' ? place.focus.end : 0);
        const marked = markedChangedLines(rows, place.focus);
        const where = marked.ranges.map((range) => ({ path: marked.path, ...range }));
        const open = lineCount(undecidedLines(where, holds));
        if (open > 0) {
          undecided.push({ stepId: step.id, placeIndex, label: place.label, where, lines: marked.lines, undecided: open });
        }
      });
    }
  }
  return {
    total,
    decided,
    outside: outside.map((entry) => {
      const { decided: done, outcomes } = held(entry);
      const lines = entry.end - entry.start + 1;
      const outcome = done === lines && outcomes.size === 1 ? ([...outcomes][0] as 'accepted' | 'exempted') : null;
      return { entry, lines, decided: done, outcome };
    }),
    undecided,
  };
}

/** The Walks tab's pointer to what no walk covers (DSP-207); nothing when every changed line is in a walk. */
function OutsidePointer({ remaining, words, onShow }: { readonly remaining: Remaining; readonly words: ReviewWords; readonly onShow: () => void }): JSX.Element | null {
  const lines = remaining.outside.reduce((sum, item) => sum + item.lines, 0);
  const open = remaining.outside.reduce((sum, item) => sum + item.lines - item.decided, 0);
  if (lines === 0) {
    return null;
  }
  return (
    <p className="rv-outside-pointer" data-ev="walks-outside" data-lines={lines} data-open={open}>
      {words.remaining.pointer(lines, open)}{' '}
      <button type="button" className="rv-link" data-ev="walks-outside-show" onClick={onShow}>
        {words.remaining.pointerOpen}
      </button>
    </p>
  );
}

/**
 * DSP-207: What is left, at the top of the coverage tab. The changed lines decided out of all of
 * them (never rounded up); the changes no walk place covers, each opened beside its code where
 * the Review section decides about exactly its lines; and the walk places whose marked lines are
 * not decided yet, each opened in its walk. Listing decides nothing.
 */
function RemainingChanges({
  remaining,
  words,
  lang,
  onOutside,
  onPlace,
}: {
  readonly remaining: Remaining;
  readonly words: ReviewWords;
  readonly lang: Lang;
  readonly onOutside: (entry: OutsideChange) => void;
  readonly onPlace: (stepId: string, placeIndex: number) => void;
}): JSX.Element {
  const r = words.remaining;
  const percent = remaining.total === 0 ? 100 : Math.floor((remaining.decided * 100) / remaining.total);
  const outsideLines = remaining.outside.reduce((sum, item) => sum + item.lines, 0);
  const undecidedLines = remaining.undecided.reduce((sum, item) => sum + item.undecided, 0);
  return (
    <section className="rv-remaining" data-ev="coverage-remaining" data-total={remaining.total} data-decided={remaining.decided}>
      <h2>{r.title}</h2>
      <p data-ev="coverage-remaining-summary">{r.summary(remaining.decided, remaining.total, percent)}</p>
      <h3>{r.outsideTitle(outsideLines)}</h3>
      {remaining.outside.length === 0 ? (
        <p className="rv-sub">{r.outsideNone}</p>
      ) : (
        <>
          <p className="rv-sub">{r.outsideIntro}</p>
          <ul className="rv-remaining-list">
            {remaining.outside.map((item) => (
              <li key={`${item.entry.hunkId}:${item.entry.side}:${String(item.entry.start)}`}>
                <button
                  type="button"
                  className="rv-link"
                  data-ev="coverage-outside"
                  data-side={item.entry.side}
                  data-start={item.entry.start}
                  data-end={item.entry.end}
                  data-path={item.entry.path}
                  data-decided={item.decided}
                  onClick={() => onOutside(item.entry)}
                >
                  {linesWhere([item.entry], words)}
                </button>
                {item.entry.blank && <span className="rv-sub"> · {r.blankOnly}</span>}
                <span className="rv-sub">
                  {' '}
                  · {item.outcome === 'accepted' ? r.accepted : item.outcome === 'exempted' ? r.exempted : item.decided === 0 ? r.open : r.partly(item.decided, item.lines)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>{r.undecidedTitle(undecidedLines)}</h3>
      {remaining.undecided.length === 0 ? (
        <p className="rv-sub">{r.undecidedNone}</p>
      ) : (
        <ul className="rv-remaining-list">
          {remaining.undecided.map((item) => (
            <li key={`${item.stepId}:${String(item.placeIndex)}`}>
              <button type="button" className="rv-link" data-ev="coverage-undecided" data-step={item.stepId} data-undecided={item.undecided} onClick={() => onPlace(item.stepId, item.placeIndex)}>
                {item.stepId} · {pick(item.label, lang)}
              </button>
              <span className="rv-sub">
                {' '}
                · {linesWhere(item.where, words)} · {r.partly(item.lines - item.undecided, item.lines)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function hunkLocation(hunk: DiffHunk): CodeLocation {
  return hunk.targetCount > 0
    ? { path: hunk.path, side: 'target', start: hunk.targetStart, end: hunk.targetStart + hunk.targetCount - 1 }
    : { path: hunk.path, side: 'base', start: hunk.baseStart, end: hunk.baseStart + hunk.baseCount - 1 };
}

interface StepStop {
  readonly index: number;
  readonly placeIndexes: readonly number[];
  readonly merged: boolean;
}

function placeIndexesFor(
  stepId: string,
  stations: ReadonlyArray<ReturnType<typeof stationsOf>[number]>,
  stop: { readonly stations: readonly number[] },
): number[] {
  const indexes: number[] = [];
  for (const stationIndex of stop.stations) {
    const station = stations[stationIndex];
    if (station?.stepId === stepId) {
      indexes.push(station.placeIndex);
    }
  }
  return indexes;
}

function stopLabel(step: WalkStep, stop: StepStop, lang: Lang): string {
  if (stop.placeIndexes.length <= 1) {
    return pick(step.places[stop.placeIndexes[0] ?? 0]?.label ?? { sv: '', en: '' }, lang);
  }
  const places = stop.placeIndexes.map((index) => step.places[index]).filter((place): place is Place => place !== undefined);
  const path = fileName(places[0]?.focus.path ?? '');
  const base = places.filter((place) => place.focus.side === 'base').map((place) => rangeText(place.focus)).join(', ');
  const target = places.filter((place) => place.focus.side === 'target').map((place) => rangeText(place.focus)).join(', ');
  const from = base === '' ? '' : `${lang === 'sv' ? 'Från' : 'From'} ${base}`;
  const to = target === '' ? '' : `${lang === 'sv' ? 'Till' : 'To'} ${target}`;
  const where = [from, to].filter((part) => part !== '').join(' → ');
  return where === '' ? path : `${path} (${where})`;
}

function findStep(bundle: ReviewBundle, stepId: string | null): { walk: Walk; step: WalkStep; index: number } | null {
  if (stepId === null) {
    return null;
  }
  for (const walk of stepsWalks(bundle.definition)) {
    const index = walk.steps.findIndex((step) => step.id === stepId);
    const step = walk.steps[index];
    if (step !== undefined) {
      return { walk, step, index };
    }
  }
  return null;
}

// --- The view ----------------------------------------------------------------------

export function ReviewView(): JSX.Element {
  const bridge = window.dspatchReview;
  const [outcome, setOutcome] = useState<ReviewOpenOutcome | null>(null);
  const [lang, setLangState] = useState<Lang>(DEFAULT_PREFERENCES.language);
  const [width, setWidthState] = useState<number>(EXPLANATION_WIDTH.initial);
  const [navWidth, setNavWidthState] = useState<number>(NAVIGATION_WIDTH.initial);
  // DSP-200: the window's own language and widths could not be read or saved; the review is not concerned.
  const [prefsProblem, setPrefsProblem] = useState<PrefsProblem | null>(null);

  useEffect(() => {
    if (bridge === undefined) {
      setOutcome({ kind: 'failed', error: 'The review bridge is missing from this window (preload).' });
      return;
    }
    void bridge.getPreferences().then(
      (preferences) => {
        setLangState(preferences.language);
        setWidthState(preferences.explanationWidth ?? EXPLANATION_WIDTH.initial);
        setNavWidthState(preferences.navigationWidth ?? NAVIGATION_WIDTH.initial);
      },
      () => {
        setPrefsProblem('read');
      },
    );
    void bridge.initial().then(setOutcome);
  }, [bridge]);

  /*
   * The preferences are saved whole, so this window's own are put into what is kept now:
   * where the review's panel is and its window's place are kept by the main process
   * (`review-windows.ts`), and a language or a width chosen here must not undo them.
   */
  const savePreferences = useCallback(
    (next: { readonly language: Lang; readonly explanationWidth: number; readonly navigationWidth: number }): Promise<void> => {
      if (bridge === undefined) {
        return Promise.resolve();
      }
      return bridge
        .getPreferences()
        .catch(() => ({}))
        .then((kept) => {
          // The explanation's own window of earlier is gone; its choice means nothing now.
          const { explanationDetached: _gone, ...rest } = kept as ReviewPreferences;
          // DSP-200: in the order the host writes them, which a host from before the fix compares.
          return bridge.setPreferences(inPreferenceOrder({ ...rest, ...next }) as unknown as ReviewPreferences);
        })
        .then(
          (result) => {
            // The cause is in the log; the window says what was not saved.
            setPrefsProblem(result.saved ? null : 'save');
          },
          () => {
            setPrefsProblem('save');
          },
        );
    },
    [bridge],
  );

  const setLang = useCallback(
    (next: Lang) => {
      setLangState(next);
      void savePreferences({ language: next, explanationWidth: width, navigationWidth: navWidth });
    },
    [savePreferences, width, navWidth],
  );

  // DSP-152: the explanation column's width, as the reviewer left it.
  const setWidth = useCallback(
    (next: number) => {
      const clamped = Math.round(Math.min(EXPLANATION_WIDTH.max, Math.max(EXPLANATION_WIDTH.min, next)));
      setWidthState(clamped);
      void savePreferences({ language: lang, explanationWidth: clamped, navigationWidth: navWidth });
    },
    [savePreferences, lang, navWidth],
  );

  // The left column's width, as the reviewer left it (Niclas's trial feedback, 29 October 2026).
  const setNavWidth = useCallback(
    (next: number) => {
      const clamped = Math.round(Math.min(NAVIGATION_WIDTH.max, Math.max(NAVIGATION_WIDTH.min, next)));
      setNavWidthState(clamped);
      void savePreferences({ language: lang, explanationWidth: width, navigationWidth: clamped });
    },
    [savePreferences, lang, width],
  );



  // What the last choice said when it opened nothing here: dismissed, or already
  // open in another window (which was brought to the front instead).
  const [chooseNote, setChooseNote] = useState<string | null>(null);
  const choose = useCallback(() => {
    if (bridge !== undefined) {
      void bridge.choose().then(
        (next) => {
          if (next.kind !== 'none') {
            setChooseNote(null);
            setOutcome(next);
          } else {
            setChooseNote(next.note);
          }
        },
        (error: unknown) => {
          setChooseNote(String(error));
        },
      );
    }
  }, [bridge]);

  const latestOutcome = useRef(outcome);
  latestOutcome.current = outcome;
  const latestNote = useRef(chooseNote);
  latestNote.current = chooseNote;
  const latestLang = useRef(lang);
  latestLang.current = lang;
  useEffect(() => {
    const text = (selector: string): string =>
      (document.querySelector(selector)?.textContent ?? '').replace(/\s+/g, ' ').trim();
    window.__dspatchReviewCheck = {
      read: () => {
        const current = latestOutcome.current;
        const bundle = current?.kind === 'opened' ? current.bundle : null;
        return {
          kind: current === null ? 'opening' : current.kind === 'opened' ? 'opened' : current.kind === 'none' ? 'chooser' : 'failed',
          emptyText: text('.rv-empty'),
          chooseNote: latestNote.current,
          title: text('.rv-header h1'),
          identity: text('[data-ev="review-identity"]'),
          repository: bundle?.repository ?? (current?.kind === 'none' ? (current.repository ?? null) : null),
          base: bundle?.base.sha ?? null,
          target: bundle?.target.sha ?? null,
          position: openReviewHooks.position?.() ?? null,
          stepIds: openReviewHooks.stepIds?.() ?? [],
          saveText: text('.rv-save'),
          lang: latestLang.current,
          hasChatBridge: typeof (window as { dspatch?: unknown }).dspatch !== 'undefined',
          hasReviewBridge: window.dspatchReview !== undefined,
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          documentWidth: document.documentElement.clientWidth,
        };
      },
      choose: () => {
        const button = document.querySelector<HTMLButtonElement>('[data-ev="review-choose"]');
        if (button === null) {
          return false;
        }
        button.click();
        return true;
      },
      goToStep: (stepId) => openReviewHooks.goToStep?.(stepId) ?? false,
    };
    return () => {
      delete window.__dspatchReviewCheck;
    };
  }, []);

  const words = WORDS[lang];
  if (outcome === null) {
    return <div className="rv-empty">{words.opening}</div>;
  }
  if (outcome.kind !== 'opened') {
    const folder = outcome.kind === 'none' ? (outcome.repository ?? null) : null;
    return (
      <div className="rv-empty">
        <p className={outcome.kind === 'failed' ? 'rv-error' : ''}>
          {outcome.kind === 'failed' ? outcome.error : folder === null ? words.noDefinition : words.chooseFor(folder)}
        </p>
        {outcome.kind === 'failed' && outcome.detail !== undefined && (
          // Diagnostics behind a closed disclosure (DSP-129): the message above says what
          // to do; git's own words are here for whoever needs them, never opened for you.
          <details className="rv-sub" data-ev="review-failed-detail">
            <summary>{words.details}</summary>
            <pre>{outcome.detail}</pre>
          </details>
        )}
        {outcome.kind === 'none' && outcome.problem !== undefined && <p className="rv-error">{outcome.problem}</p>}
        <button type="button" data-ev="review-choose" onClick={choose}>
          {words.openDefinition}
        </button>
        {chooseNote !== null && (
          <p className="rv-sub" role="status" data-ev="review-choose-note">
            {chooseNote}
          </p>
        )}
      </div>
    );
  }
  return (
    <OpenReview
      key={outcome.bundle.definitionPath + outcome.bundle.target.sha}
      bundle={outcome.bundle}
      bridge={bridge}
      onChoose={choose}
      lang={lang}
      onLang={setLang}
      prefsProblem={prefsProblem}
      explanationWidth={width}
      onExplanationWidth={setWidth}
      navigationWidth={navWidth}
      onNavigationWidth={setNavWidth}
      onReread={() => {
        if (bridge !== undefined) {
          void bridge.reread().then((next) => {
            if (next.kind === 'opened') {
              setOutcome(next);
            }
          });
        }
      }}
    />
  );
}

function OpenReview({
  bundle,
  bridge,
  onChoose,
  lang,
  onLang,
  prefsProblem,
  explanationWidth,
  onExplanationWidth,
  navigationWidth,
  onNavigationWidth,
  onReread,
}: {
  readonly bundle: ReviewBundle;
  readonly bridge: ReviewBridge | undefined;
  readonly onChoose: () => void;
  readonly lang: Lang;
  readonly onLang: (lang: Lang) => void;
  readonly prefsProblem: PrefsProblem | null;
  readonly explanationWidth: number;
  readonly onExplanationWidth: (width: number) => void;
  readonly navigationWidth: number;
  readonly onNavigationWidth: (width: number) => void;
  /** Read this review again as it is on disk: the points worth checking, once found. */
  readonly onReread: () => void;
}): JSX.Element {
  const words = WORDS[lang];
  const [state, setState] = useState<ReviewState>(bundle.state);
  const [save, setSave] = useState<{ at: string; error?: string } | null>(
    bundle.state.savedAt === '' ? null : { at: bundle.state.savedAt },
  );
  const [tab, setTab] = useState<LeftTab>('walks');
  /** The right column: the step's own text, or the discussion about the code (DSP-127). */
  const [rightTab, setRightTab] = useState<'step' | 'discussion'>('step');
  const [selection, setSelection] = useState<CodeLocation | null>(null);
  const [view, setView] = useState<CodeView>('both');
  const [scope, setScope] = useState<CodeScope>('focus');
  const scopeNow = useRef(scope);
  scopeNow.current = scope;
  const [noticeOpen, setNoticeOpen] = useState(bundle.stateNotice !== null);
  const files = useFiles(bridge);
  const [treePaths, setTreePaths] = useState<readonly string[]>([]);
  useEffect(() => {
    if (bridge === undefined) {
      return;
    }
    void bridge.listFiles('target').then((paths) => {
      const deleted = bundle.files.filter((file) => file.status === 'deleted').map((file) => file.path);
      setTreePaths([...paths, ...deleted.filter((path) => !paths.includes(path))]);
    });
  }, [bridge, bundle]);
  const changedFiles = useMemo(() => new Map(bundle.files.map((file) => [file.path, file])), [bundle]);

  // Persist every change. Decisions, notes and walked marks are written at once;
  // moving around and arranging the view shortly after. Whatever is still unsaved
  // is written when the view goes away or the window unloads, and a failed save is
  // shown, never swallowed.
  const latest = useRef(state);
  latest.current = state;
  /** How the current walk was entered, so its timeline slides in from that side. */
  const entryDirection = useRef<'forward' | 'backward'>('forward');
  const dirty = useRef(false);
  const urgent = useRef(false);
  const [saving, setSaving] = useState(false);
  /** The save on its way, so a flush asked for while one runs waits for it too. */
  const inFlight = useRef<Promise<string> | null>(null);
  const flush = useCallback((): Promise<string> => {
    if (PANEL_MODE) {
      return Promise.resolve('the review panel keeps no record of its own');
    }
    if (!dirty.current || bridge === undefined) {
      return inFlight.current ?? Promise.resolve('nothing unsaved');
    }
    dirty.current = false;
    const pending = bridge.saveState(latest.current).then(
      (result) => {
        if (!result.saved) {
          // Still unsaved: the next change, closing the view or unloading tries again.
          dirty.current = true;
        }
        setSaving(result.saved && dirty.current);
        setSave(result.saved ? { at: result.at } : { at: result.at, error: result.error ?? 'not saved' });
        return result.saved ? `saved at ${result.at}` : `not saved: ${result.error ?? 'no reason given'}`;
      },
      (error: unknown) => {
        dirty.current = true;
        setSaving(false);
        setSave({ at: new Date().toISOString(), error: String(error) });
        return `not saved: ${String(error)}`;
      },
    );
    inFlight.current = pending;
    void pending.finally(() => {
      if (inFlight.current === pending) {
        inFlight.current = null;
      }
    });
    return pending;
  }, [bridge]);

  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    dirty.current = true;
    setSaving(true);
    const timer = setTimeout(flush, urgent.current ? 0 : 250);
    urgent.current = false;
    return () => {
      clearTimeout(timer);
    };
  }, [state, flush]);

  useEffect(() => {
    const onUnload = (): void => {
      void flush();
    };
    window.addEventListener('beforeunload', onUnload);
    // Asked for by the main process before the window closes, and awaited there.
    window.__dspatchReviewFlush = flush;
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      if (window.__dspatchReviewFlush === flush) {
        delete window.__dspatchReviewFlush;
      }
      void flush();
    };
  }, [flush]);

  const update = useCallback((change: (current: ReviewState) => ReviewState) => {
    setState((current) => change(current));
  }, []);

  /** For the reviewer's own record — decisions, notes, walked marks: save at once. */
  const record = useCallback((change: (current: ReviewState) => ReviewState) => {
    urgent.current = true;
    setState((current) => change(current));
  }, []);

  /*
   * DSP-150: the pair this walk is over, and the decisions kept for it. The diff window and
   * every walk over the same two commits read and write that one record, so a change two
   * walks pass counts once and a mark made in one window is seen in the others. Without a
   * pair connection (a window that has none) the walk keeps its own decisions as before.
   */
  const pairBridge = window.dspatchReviewPair;
  const [pair, setPair] = useState<{ readonly key: string; readonly record: PairRecord; readonly files: readonly PairFile[] } | null>(null);
  useEffect(() => {
    if (pairBridge === undefined) {
      return;
    }
    let live = true;
    void pairBridge.forWalk().then((answer) => {
      if (live && !isPairError(answer)) {
        setPair({ key: answer.key, record: answer.record, files: answer.files });
      }
    });
    const stop = pairBridge.onChanged((event) => {
      setPair((current) => (current !== null && current.key === event.key ? { ...current, record: event.record } : current));
    });
    return () => {
      live = false;
      stop();
    };
  }, [pairBridge]);
  const shownState = useMemo(
    () => (pair === null ? state : { ...state, decisions: lineDecisionsFromPair(bundle.files, pair.record, state.revisions) }),
    [pair, state, bundle],
  );
  // DSP-201: what holds on each changed line, from the pair record or the walk's own decisions.
  const holds = useMemo((): HoldsAt => {
    if (pair !== null) {
      return pairHolds(pair.record);
    }
    const current = currentLineDecisions(state.decisions, bundle.files);
    return (path, side, line) => {
      const decision = current.get(changedLineKey(path, side, line));
      return decision === undefined ? null : heldOf(decision, bundle.files);
    };
  }, [pair, state.decisions, bundle.files]);
  const agentBeside = useMemo((): AgentBeside => (pair === null ? () => null : pairAgentBeside(pair.record)), [pair]);
  const [diffNote, setDiffNote] = useState('');

  /*
   * The review's discussion, as its component reports it: threads and a point worth checking
   * show their exchanges from it. DSP-184: a step's own explanations are not in it; they are
   * in the step explanations' store (`useStepExplanations`).
   */
  const [discussionMessages, setDiscussionMessages] = useState<readonly DiscussionMessage[]>([]);
  // DSP-181: the profile the walk's own explanations were written in, when it was prepared in one; a
  // walk opens in it unless the person chose otherwise for this walk, and reads in it with no call.
  const walkProfile = bundle.definition.presentation?.profile ?? null;
  // Before any walk exists the choice is the computer's, the one the next preparation uses (an empty scope).
  const [profile, rememberLatestProfile] = usePresentationProfile(bundle.definition.walks.length === 0 ? '' : bundle.definitionPath, state.ui.presentationProfile ?? walkProfile);
  // DSP-175: the review's threads, from the pair record every window of the review shares.
  const threads = useMemo(() => (pair === null ? [] : reviewThreadsOf(pair.record)), [pair]);
  const threadExchanges = useMemo(() => exchangesByThread(discussionMessages), [discussionMessages]);
  const [selectedThread, setSelectedThread] = useState<string | null>(null);
  const showThreadInDiff = useCallback(
    (thread: ReviewThread, range: LineRange | null): void => {
      if (pairBridge === undefined) {
        return;
      }
      setSelectedThread(thread.id);
      const at = range ?? thread.anchors[0] ?? null;
      const location = at !== null ? { side: at.side, path: at.path, line: at.start } : thread.file !== null ? { side: thread.file.side, path: thread.file.path, line: 1 } : { side: 'target' as const, path: '', line: 1 };
      void pairBridge.showInDiff({ ...location, threadId: thread.id }).then((answer) => setDiffNote(answer.ok ? '' : answer.note));
    },
    [pairBridge],
  );
  const threadActions: ThreadActions = useMemo(
    () => ({
      selectedId: selectedThread,
      // Choosing a thread here shows its code in this window, its lines marked (DSP-175):
      // the place the agent named, at its side and commit. A thread with no place that
      // could be found opens with that said, and nothing else is marked as if it were it.
      select: (thread) => {
        setSelectedThread(thread.id);
        const at = thread.anchors[0];
        if (at !== undefined) {
          goAway({ side: at.side, path: at.path, start: at.start, end: at.end });
        }
      },
      show: (range) => {
        const thread = threads.find((entry) => entry.anchors.includes(range));
        if (thread !== undefined) {
          setSelectedThread(thread.id);
        }
        goAway({ side: range.side, path: range.path, start: range.start, end: range.end });
      },
      showInDiff: (thread) => showThreadInDiff(thread, null),
      act: async (thread, kind, text) => {
        if (pairBridge === undefined || pair === null) {
          return 'This walk is not tied to a revision pair, so its threads cannot be changed here.';
        }
        try {
          const answer = await pairBridge.thread(pair.key, { threadId: thread.id, kind, text });
          if (isPairError(answer)) {
            return answer.error;
          }
          setPair((current) => (current === null ? current : { ...current, record: answer }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      },
      ask: async (thread, question, quoted) => {
        const discussion = window.dspatchReviewDiscussion;
        if (discussion === undefined) {
          return 'The review discussion is not available in this window.';
        }
        try {
          // DSP-184: asked in the thread; it stays in the thread. No profile: the conversation is the person's.
          const outcome = await discussion.send({ question, subject: { kind: 'thread', threadId: thread.id }, selection: null, quote: quoted, language: lang });
          return outcome.kind === 'sent' ? null : outcome.error;
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      },
      exchanges: (threadId) => threadExchanges.get(threadId) ?? [],
      openLocation: (location) => goAway(location),
    }),
    // goAway is stable over a window's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedThread, showThreadInDiff, threads, pairBridge, pair, threadExchanges, lang],
  );
  const [discussionActivity, setDiscussionActivity] = useState<{ readonly questionId: string; readonly text: string } | null>(null);
  const [deepenError, setDeepenError] = useState<string | null>(null);
  /*
   * A point worth checking that is open (30 October 2026), and the position it was opened
   * from, to go back to. Opening one moves to its step or its own tour; it marks, approves
   * and resolves nothing.
   */
  const [openCheckId, setOpenCheckId] = useState<string | null>(null);
  /*
   * What the person selected to ask about (30 October 2026): code in a code pane, or text of
   * an explanation or an answer. Kept when the focus moves to the action or the question field
   * (the window's own selection is gone by then); a new selection replaces it, and moving to
   * another step or place clears it, so nothing old goes along unseen. It is not a choice of
   * lines for review and decides nothing.
   */
  const [quote, setQuote] = useState<SelectionQuote | null>(null);
  /**
   * One selection to ask about for the whole review (30 October 2026): chosen here, it is
   * what the next question is about in every window of the review, the diff's included.
   */
  const shareQuote = useCallback((next: SelectionQuote | null) => {
    setQuote(next);
    void window.dspatchReviewDiscussion?.setQuote(next).catch(() => undefined);
  }, []);
  /** Where the offer is drawn, beside the selection or in place of the context menu. */
  const [quoteOffer, setQuoteOffer] = useState<{ readonly x: number; readonly y: number; readonly menu: boolean } | null>(null);
  /** Several places a peeked symbol is defined or declared: the person chooses where Peek goes. */
  const [definitionPick, setDefinitionPick] = useState<{
    readonly at: { readonly x: number; readonly y: number };
    readonly symbol: string;
    readonly choices: readonly DefinitionChoice[];
    readonly open: (site: DefinitionSite) => void;
  } | null>(null);
  const closeDefinitionPick = useCallback(() => setDefinitionPick(null), []);
  const viewRoot = useRef<HTMLDivElement | null>(null);
  /*
   * The walk window shows no discussion of its own, but hears the review's (30 October 2026):
   * a quote chosen, sent or removed in another window takes this window's selection and its
   * mark away, as in the diff window. The panel hears it through its discussion.
   */
  useEffect(() => {
    const discussion = window.dspatchReviewDiscussion;
    if (PANEL_MODE || discussion === undefined) {
      return;
    }
    const unsubscribe = discussion.onEvent((event) => {
      if (event.kind === 'quote') {
        quoteMark.current = null;
        setQuote(null);
        setQuoteOffer(null);
        // Left selected, the next drag over it would move the text instead of selecting.
        window.getSelection()?.removeAllRanges();
      }
    });
    void discussion.load(null).catch(() => undefined);
    return unsubscribe;
  }, []);
  /** A selection of prose as it was made, to keep it marked (code is found again by its place). */
  const quoteMark = useRef<Range | null>(null);
  /*
   * The right panel's element, rendered through a portal into the review panel's page
   * (30 October 2026). The page itself is what moves between windows (`review-windows.ts`).
   */
  const panelHost = useMemo(() => {
    const node = document.createElement('div');
    node.className = 'rv-right-host';
    return node;
  }, []);
  const dockSlot = useRef<HTMLDivElement | null>(null);
  const [checkReturn, setCheckReturn] = useState<{ readonly stepId: string | null; readonly refIndex: number; readonly away: CodeLocation | null } | null>(null);
  const [delegatingWalk, setDelegatingWalk] = useState(false);
  // A start asked for and not yet answered: the button says so and a second press starts nothing.
  const [startingWalk, setStartingWalk] = useState(false);
  const startingWalkRef = useRef(false);
  const [liveWidth, setLiveWidth] = useState(explanationWidth);
  useEffect(() => {
    setLiveWidth(explanationWidth);
  }, [explanationWidth]);
  const [liveNavWidth, setLiveNavWidth] = useState(navigationWidth);
  useEffect(() => {
    setLiveNavWidth(navigationWidth);
  }, [navigationWidth]);

  /*
   * The other walk definitions over this review's pair (several preparations): chosen here,
   * and opened in this same window, which is the review's one walk window.
   */
  const [pairWalks, setPairWalks] = useState<readonly PairWalk[]>([]);
  useEffect(() => {
    if (pairBridge === undefined || pair === null) {
      return;
    }
    let live = true;
    void pairBridge
      .walks(pair.key)
      .catch(() => [])
      .then((answer) => {
        if (live) {
          setPairWalks(isPairError(answer) ? [] : answer);
        }
      });
    return () => {
      live = false;
    };
  }, [pairBridge, pair?.key]);

  // Long lines wrap within the code panes: Markdown by default, code when asked for.
  const wrapProse = state.ui.wrap?.markdown ?? true;
  const wrapCode = state.ui.wrap?.code ?? false;
  // DSP-216: the widest a code pane is made for its lines, the person's choice on this computer.
  const [paneMaxChars, setPaneMaxChars] = usePaneMaxChars();
  const setWrap = useCallback(
    (path: string, on: boolean) => {
      update((value) => {
        const current = value.ui.wrap ?? { markdown: true, code: false };
        return { ...value, ui: { ...value.ui, wrap: isProsePath(path) ? { ...current, markdown: on } : { ...current, code: on } } };
      });
    },
    [update],
  );

  const coverage = useMemo(() => computeCoverage(bundle.definition, bundle.files, shownState), [bundle, shownState]);
  // DSP-207: what is left — the changes no walk place covers, and the walk places not yet decided.
  const outside = useMemo(() => changesOutsideWalks(bundle.definition.walks, bundle.files), [bundle]);
  // The one line-by-line count of the coverage tab and What is left (DSP-207).
  const lineCounts = useMemo(() => lineCoverage(bundle.definition.walks, bundle.files, holds), [bundle, holds]);
  const remaining = useMemo(() => remainingOf(bundle, outside, holds, lineCounts), [bundle, outside, holds, lineCounts]);
  // What the active place's mark names besides its file and lines (DSP-175).
  const focusRevision = useMemo(() => ({ repository: bundle.repository, base: bundle.base.sha, target: bundle.target.sha }), [bundle.repository, bundle.base.sha, bundle.target.sha]);

  const current = findStep(bundle, state.position.stepId);
  const away = state.position.away;
  const placeIndex =
    current === null ? 0 : Math.max(0, Math.min(state.position.refIndex, current.step.places.length - 1));
  const place: Place | null = current === null ? null : (current.step.places[placeIndex] ?? null);
  const placeProblem =
    current === null || place === null || away !== null
      ? null
      : (bundle.referenceProblems.find(
          (problem) =>
            problem.stepId === current.step.id &&
            (problem.refId === place.focus.id || problem.refId === `${place.id}.unit` || problem.refId === `${place.id}.from`),
        )?.problem ?? null);
  const level: CodeLevel = state.ui.level ?? 'unit';
  const stations = useMemo(() => (current === null ? [] : stationsOf(current.walk)), [current?.walk]);
  const walkStops = useMemo(() => {
    const panes = panesOf(stations.map((station) => station.place.focus), (path) => changedFiles.get(path) ?? null);
    const paneByStation = paneOfStation(panes);
    return stopsOf(stations.map((station) => ({ stepId: station.stepId, placeIndex: station.placeIndex, focus: station.place.focus })), paneByStation);
  }, [stations, changedFiles]);
  const stepStops = useMemo(() => {
    if (current === null) {
      return [] as StepStop[];
    }
    return walkStops
      .filter((stop) => stop.stepId === current.step.id)
      .map((stop) => ({ index: stop.index, placeIndexes: placeIndexesFor(current.step.id, stations, stop), merged: stop.merged }))
      .filter((stop) => stop.placeIndexes.length > 0);
  }, [current?.step.id, walkStops, stations]);
  const stopByPlace = useMemo(() => {
    const map = new Map<number, number>();
    stepStops.forEach((stop, index) => {
      stop.placeIndexes.forEach((place) => map.set(place, index));
    });
    return map;
  }, [stepStops]);
  const activeStop = stepStops[stopByPlace.get(placeIndex) ?? 0] ?? null;
  const activeStopIndex = activeStop === null ? 0 : (stopByPlace.get(placeIndex) ?? 0);
  const activeStation = current === null ? -1 : stations.findIndex((entry) => entry.stepId === current.step.id && entry.placeIndex === placeIndex);
  const activeWalkStop = activeStation < 0 ? -1 : walkStops.findIndex((stop) => stop.stations.includes(activeStation));
  const focus: CodeLocation | null = away ?? (place === null ? null : asLocation(place.focus));
  /*
   * DSP-201: what the Review section decides about — the place on screen, or every place of a
   * stop that marks several at once, each with its own Accept; or a location opened outside
   * the walk. Each is its marking's own lines, never merged with another's.
   */
  const decisionPlaces = useMemo((): readonly DecisionPlace[] => {
    if (away !== null) {
      // DSP-207: a change no walk covers, opened from What is left, is decided about exactly its lines.
      const exact = outside.find((entry) => entry.path === away.path && entry.side === away.side && entry.start === away.start && entry.end === away.end);
      return [{ key: 'opened', label: null, focus: away, origin: { kind: 'opened' }, exact: exact === undefined ? null : [exact] }];
    }
    if (current === null) {
      return [];
    }
    const indexes = activeStop !== null && activeStop.merged ? activeStop.placeIndexes : [placeIndex];
    return indexes.flatMap((index) => {
      const entry = current.step.places[index];
      return entry === undefined
        ? []
        : [{ key: entry.id, label: indexes.length > 1 ? entry.label : null, focus: asLocation(entry.focus), origin: { kind: 'walk', stepId: current.step.id, placeId: entry.id } as const }];
    });
  }, [away, current, activeStop, placeIndex, outside]);
  /*
   * DSP-193: the threads relevant to the step, by code place: a thread anchored in any of the
   * step's places, or about one of their files with no line named. Shown once, in the step's
   * Review section; the walk's other threads stay reachable in the report there, and a thread
   * with no place at all (about the review as a whole) is read in the report, never dropped.
   */
  const stepThreads = useMemo(() => {
    // Outside the walk, at a place opened from a thread or a reference: the threads at that place,
    // so a thread chosen in the report is read beside its code (DSP-175).
    const places: readonly { readonly side: LineRange['side']; readonly path: string; readonly start: number; readonly end: number }[] =
      away !== null ? [away] : current === null ? [] : current.step.places.map((entry) => entry.focus);
    if (places.length === 0) {
      return [];
    }
    const paths = new Set(places.map((entry) => entry.path));
    return threads.filter(
      (thread) =>
        thread.anchors.some((anchor) => places.some((place) => anchor.side === place.side && anchor.path === place.path && anchor.start <= place.end && anchor.end >= place.start)) ||
        (thread.anchors.length === 0 && thread.file !== null && paths.has(thread.file.path)),
    );
  }, [threads, current, away]);
  const contexts: readonly CodeLocation[] = away === null && place !== null ? place.context.map(asLocation) : [];

  // Opening a place records that it was opened — and only that.
  const shownKey = current === null || place === null ? null : placeKey(current.step.id, place.id);
  useEffect(() => {
    if (current === null || away !== null || shownKey === null) {
      return;
    }
    if (state.shownSteps[current.step.id] !== undefined && state.shownRefs[shownKey] !== undefined) {
      return;
    }
    const stepId = current.step.id;
    // Only a place the view has settled on counts: code passed on the way while the
    // reader wheels or drags through the timeline is not opened.
    const timer = window.setTimeout(() => {
      const at = new Date().toISOString();
      update((value) => ({
        ...value,
        shownSteps: value.shownSteps[stepId] === undefined ? { ...value.shownSteps, [stepId]: at } : value.shownSteps,
        shownRefs: value.shownRefs[shownKey] === undefined ? { ...value.shownRefs, [shownKey]: at } : value.shownRefs,
      }));
    }, OPENED_AFTER_MS);
    return () => window.clearTimeout(timer);
    // The step id, not the step object: a re-render for any other reason must not restart the wait.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.step.id, away, shownKey, state.shownSteps, state.shownRefs, update]);

  // Explicit choices of a step or place in the lists: each one shows its place in the map.
  const [navRequest, setNavRequest] = useState(0);
  const goToStep = useCallback(
    (stepId: string, placeIndex = 0) => {
      if (PANEL_MODE) {
        window.dspatchReviewPanel?.action({ kind: 'goToStep', stepId, placeIndex });
        return;
      }
      const found = findStep(bundle, stepId);
      if (found === null) {
        return;
      }
      // Entering another walk: it slides in from the side it lies on.
      const here = findStep(bundle, latest.current.position.stepId);
      if (here !== null && here.walk !== found.walk) {
        const walks = bundle.definition.walks;
        entryDirection.current = walks.indexOf(found.walk) > walks.indexOf(here.walk) ? 'forward' : 'backward';
      }
      setSelection(null);
      setScope('focus');
      update((value) => ({
        ...value,
        position: { ...value.position, walkId: found.walk.id, stepId, refIndex: placeIndex, away: null },
      }));
    },
    [bundle, update],
  );

  /*
   * DSP-185: a reference to code the walk shows leads to its step. The step it was followed from
   * is kept, so the person can go back to it; any other move lets it go.
   */
  const [stepLinkBack, setStepLinkBack] = useState<{ readonly stepId: string; readonly refIndex: number; readonly to: string } | null>(null);
  const followStepLink = useCallback(
    (stepId: string, placeIndex: number) => {
      const here = latest.current.position;
      setStepLinkBack(here.away === null && here.stepId !== null && here.stepId !== stepId ? { stepId: here.stepId, refIndex: here.refIndex, to: stepId } : null);
      goToStep(stepId, placeIndex);
      setNavRequest((count) => count + 1);
    },
    [goToStep],
  );
  const referenceLinks: ReferenceLinks = useMemo(
    () => ({
      scope: { walks: bundle.definition.walks, changedPaths: changedPathsOf(bundle.files, pair?.files ?? []), currentStepId: current?.step.id ?? null },
      lang,
      goToStep: followStepLink,
    }),
    [bundle, pair?.files, current?.step.id, lang, followStepLink],
  );
  /*
   * Peek asked this window to show a step: where the person was is kept, a chain of them when
   * Peek asks again, so the way back is one click per jump and never lost to a second jump.
   */
  const [peekBack, setPeekBack] = useState<readonly { readonly stepId: string; readonly refIndex: number; readonly to: string; readonly from: string }[]>([]);
  useEffect(() => {
    if (pairBridge === undefined || typeof pairBridge.onWalkStep !== 'function' || PANEL_MODE) {
      return;
    }
    return pairBridge.onWalkStep((request) => {
      if (findStep(bundle, request.stepId) === null) {
        return;
      }
      const here = latest.current.position;
      if (here.stepId !== null && here.stepId !== request.stepId) {
        const back = { stepId: here.stepId, refIndex: here.refIndex, to: request.stepId, from: request.from };
        setPeekBack((stack) => (stack.length > 0 && stack[stack.length - 1]?.to === here.stepId ? [...stack, back] : [back]));
      }
      setStepLinkBack(null);
      goToStep(request.stepId, request.placeIndex);
      setNavRequest((count) => count + 1);
    });
  }, [pairBridge, bundle, goToStep]);
  const peekBackTop = peekBack.length === 0 ? null : (peekBack[peekBack.length - 1] ?? null);
  const peekBackHere = peekBackTop !== null && current?.step.id === peekBackTop.to ? peekBackTop : null;
  // Moving on from the step Peek showed, any other way than Back, lets the way back go. Only
  // once that step has been shown: the jump itself may take a render or two to arrive.
  const peekBackArrived = useRef(false);
  useEffect(() => {
    if (peekBackTop === null || current === null) {
      peekBackArrived.current = false;
      return;
    }
    if (current.step.id === peekBackTop.to) {
      peekBackArrived.current = true;
    } else if (peekBackArrived.current) {
      peekBackArrived.current = false;
      setPeekBack([]);
    }
  }, [peekBackTop, current]);
  const stepLinkBackHere = stepLinkBack !== null && current?.step.id === stepLinkBack.to && state.position.away === null ? stepLinkBack : null;

  // Lent to the scenario hook in `ReviewView`; gone with this review.
  useEffect(() => {
    openReviewHooks.goToStep = (stepId) => {
      if (findStep(bundle, stepId) === null) {
        return false;
      }
      goToStep(stepId);
      return true;
    };
    openReviewHooks.position = () => ({
      walkId: latest.current.position.walkId,
      stepId: latest.current.position.stepId,
      refIndex: latest.current.position.refIndex,
    });
    openReviewHooks.stepIds = () => bundle.definition.walks.flatMap((walk) => walk.steps.map((step) => step.id));
    return () => {
      openReviewHooks.goToStep = null;
      openReviewHooks.position = null;
      openReviewHooks.stepIds = null;
    };
  }, [bundle, goToStep]);

  /*
   * Where each code location was opened from (Niclas's trial, 30 October 2026): a reference
   * followed from an answer, a point or the files, and the one before it. *Back* returns to
   * exactly that place, and the walk keeps its own reading position meanwhile. Following a
   * reference changes nothing about the review's status.
   */
  const cameFrom = useRef<{ readonly stepId: string | null; readonly refIndex: number; readonly away: CodeLocation | null; readonly scope: CodeScope }[]>([]);
  /*
   * How each opened location was left (30 October 2026): its lines opened and where it was
   * scrolled, and where the walk's own panes were. Back restores them as they were.
   */
  const paneMemory = useRef(new Map<string, PaneMemory>());
  const stageScroll = useRef<{ readonly element: Element; readonly top: number; readonly left: number }[]>([]);
  const stage = useRef<HTMLDivElement | null>(null);
  const goAway = useCallback(
    (location: CodeLocation, scope: CodeScope = 'focus') => {
      if (PANEL_MODE) {
        window.dspatchReviewPanel?.action({ kind: 'openLocation', location: { side: location.side, path: location.path, start: location.start, end: location.end } });
        return;
      }
      const here = latest.current.position;
      const last = cameFrom.current.at(-1);
      if (here.away === null && stage.current !== null) {
        stageScroll.current = [stage.current, ...stage.current.querySelectorAll('*')]
          .filter((element) => element.scrollTop > 0 || element.scrollLeft > 0)
          .map((element) => ({ element, top: element.scrollTop, left: element.scrollLeft }));
      }
      if (here.away === null || JSON.stringify(here.away) !== JSON.stringify(location)) {
        const from = { stepId: here.stepId, refIndex: here.refIndex, away: here.away, scope: scopeNow.current };
        if (last === undefined || JSON.stringify({ ...last, scope: null }) !== JSON.stringify({ ...from, scope: null })) {
          cameFrom.current = [...cameFrom.current.slice(-19), from];
        }
      }
      setSelection(null);
      setScope(scope);
      update((value) => ({ ...value, position: { ...value.position, away: location } }));
    },
    [update],
  );

  const returnToWalk = useCallback(() => {
    setSelection(null);
    setScope('focus');
    cameFrom.current = [];
    update((value) => ({ ...value, position: { ...value.position, away: null } }));
  }, [update]);

  // Back in the walk: its panes where they were scrolled, whatever showing them again did.
  const awayNow = state.position.away;
  useLayoutEffect(() => {
    if (awayNow !== null) {
      return;
    }
    for (const entry of stageScroll.current) {
      if (entry.element.isConnected) {
        entry.element.scrollTop = entry.top;
        entry.element.scrollLeft = entry.left;
      }
    }
    stageScroll.current = [];
  }, [awayNow]);

  /** Back to where this location was opened from: another location, or the walk where it was. */
  const goBack = useCallback(() => {
    const back = cameFrom.current.at(-1);
    cameFrom.current = cameFrom.current.slice(0, -1);
    setSelection(null);
    setScope(back?.away != null ? back.scope : 'focus');
    update((value) =>
      back === undefined
        ? { ...value, position: { ...value.position, away: null } }
        : { ...value, position: { ...value.position, stepId: back.stepId ?? value.position.stepId, refIndex: back.refIndex, away: back.away } },
    );
  }, [update]);

  const toggleWalk = useCallback(
    (walkId: string) => {
      update((value) => {
        const open = new Set(value.ui.openWalks);
        if (open.has(walkId)) {
          open.delete(walkId);
        } else {
          open.add(walkId);
        }
        return { ...value, ui: { ...value.ui, openWalks: [...open] } };
      });
    },
    [update],
  );

  const setLevel = useCallback(
    (next: CodeLevel) => {
      update((value) => ({ ...value, ui: { ...value.ui, level: next } }));
    },
    [update],
  );

  /** One station forward or back; past the end of a walk, into the next or previous walk. */
  const moveStation = useCallback(
    (delta: number) => {
      if (current === null || activeStation < 0) {
        return;
      }
      const stopAt = walkStops.findIndex((stop) => stop.stations.includes(activeStation));
      const targetStop = walkStops[stopAt + delta];
      if (targetStop !== undefined) {
        const station = stations[targetStop.stations[0] ?? -1];
        if (station !== undefined) {
          goToStep(station.stepId, station.placeIndex);
        }
        return;
      }
      // A point's own tour is not one of the walks: its ends are its own.
      if (current.walk.kind === 'check') {
        return;
      }
      const walks = bundle.definition.walks;
      const walkIndex = walks.indexOf(current.walk);
      const neighbour = walks[walkIndex + delta];
      if (neighbour === undefined) {
        return;
      }
      const neighbourStations = stationsOf(neighbour);
      const neighbourPanes = panesOf(neighbourStations.map((station) => station.place.focus), (path) => changedFiles.get(path) ?? null);
      const neighbourStops = stopsOf(
        neighbourStations.map((station) => ({ stepId: station.stepId, placeIndex: station.placeIndex, focus: station.place.focus })),
        paneOfStation(neighbourPanes),
      );
      const boundary = delta > 0 ? neighbourStops[0] : neighbourStops[neighbourStops.length - 1];
      const entry = boundary === undefined ? undefined : neighbourStations[boundary.stations[delta > 0 ? 0 : boundary.stations.length - 1] ?? -1];
      if (entry !== undefined) {
        goToStep(entry.stepId, entry.placeIndex);
      }
    },
    [current, activeStation, stations, walkStops, bundle, goToStep, changedFiles],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!event.altKey || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target !== null && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        return;
      }
      event.preventDefault();
      moveStation(event.key === 'ArrowRight' ? 1 : -1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moveStation]);

  const toggleWalked = useCallback(
    (stepId: string) => {
      record((value) => {
        const walked = { ...value.walkedSteps };
        if (walked[stepId] === undefined) {
          walked[stepId] = new Date().toISOString();
        } else {
          delete walked[stepId];
        }
        return { ...value, walkedSteps: walked };
      });
    },
    [record],
  );

  /*
   * DSP-201: a decision names exactly its lines — a place's marked changed lines, or the
   * lines an earlier decision still holds on when the person keeps or withdraws it — and
   * where it was made. Nothing here widens them to a hunk or a file.
   */
  const decide = useCallback(
    (request: WalkDecision) => {
      if (request.locations.length === 0) {
        return;
      }
      if (pair !== null && pairBridge !== undefined) {
        void pairBridge
          .mark(pair.key, { op: pairOpFor(request.outcome), scopes: pairRanges(request.locations), reason: request.reason, origin: request.origin })
          .catch((error: unknown) => ({ error: requestFailure(error) }))
          .then((answer) => {
            if (isPairError(answer)) {
              setDiffNote(`The decision could not be recorded: ${answer.error}`);
            } else {
              setPair((current) => (current === null ? current : { ...current, record: answer }));
            }
          });
        return;
      }
      const byPath = new Map<string, DecisionRange[]>();
      for (const location of request.locations) {
        byPath.set(location.path, [...(byPath.get(location.path) ?? []), { side: location.side, start: location.start, end: location.end }]);
      }
      const at = new Date().toISOString();
      record((value) => ({
        ...value,
        decisions: [
          ...value.decisions,
          ...[...byPath].map(
            ([path, ranges]): ReviewDecision => ({
              id: newId(),
              scope: { kind: 'lines', path, ranges },
              outcome: request.outcome,
              reason: request.reason,
              by: { kind: 'human' },
              at,
              revisions: value.revisions,
              origin: request.origin,
            }),
          ),
        ],
      }));
    },
    [record, pair, pairBridge],
  );

  const setNoteStatus = useCallback(
    (id: string, status: 'open' | 'resolved', resolution: string) => {
      record((value) => ({
        ...value,
        notes: value.notes.map((note) =>
          note.id === id ? { ...note, status, resolution, updatedAt: new Date().toISOString() } : note,
        ),
      }));
    },
    [record],
  );

  // Open on the first step if the record has no position yet.
  useEffect(() => {
    if (state.position.stepId === null && state.position.away === null) {
      const first = bundle.definition.walks[0]?.steps[0];
      if (first !== undefined) {
        goToStep(first.id);
      }
    }
  }, [bundle, state.position.stepId, state.position.away, goToStep]);

  const diffFile = focus === null ? null : (bundle.files.find((file) => file.path === focus.path) ?? null);


  const revisionText = `${short(bundle.base.sha)}→${short(bundle.target.sha)}`;

  // What a question asked now would be about: the place on screen, a location away
  // from the walk, or the review as a whole; and the lines selected, if any.
  const openCheck = openCheckId === null ? null : (bundle.definition.checks.find((check) => check.id === openCheckId) ?? null);
  // DSP-175: the review thread a point worth checking is, from the pair record; shown with the point.
  const checkThreadOf = useCallback((check: CheckPoint): ReviewThread | null => threadOfPoint(threads, bundle.definitionPath, check.id), [threads, bundle.definitionPath]);
  const openCheckThread = openCheck === null ? null : checkThreadOf(openCheck);
  const discussionRequest: DiscussionRequest = useMemo(
    () => ({
      subject:
        away !== null
          ? { kind: 'away', location: away }
          : current !== null && place !== null
            ? { kind: 'point', walkId: current.walk.id, stepId: current.step.id, placeIndex, ...(openCheck === null ? {} : { checkId: openCheck.id }) }
            : { kind: 'review' },
      selection,
      language: lang,
      quote,
    }),
    [away, current?.walk.id, current?.step.id, place, placeIndex, selection, lang, openCheck, quote],
  );

  /** Let go of the selection: the kept quote and the window's own, which would otherwise be read again. */
  const dropQuote = useCallback(() => {
    shareQuote(null);
    setQuoteOffer(null);
    quoteMark.current = null;
    window.getSelection()?.removeAllRanges();
  }, []);

  /*
   * The kept selection stays marked where it is, quietly, when the window's own selection is
   * gone: the focus in the question field, another window, rows drawn again. Code is found by
   * its file, side, lines and characters; prose is the range as it was selected.
   */
  useEffect(() => {
    const root = viewRoot.current;
    if (root === null) {
      return;
    }
    const clearQuoteBlocks = (): void => {
      for (const row of root.querySelectorAll<HTMLElement>('.rv-quote-line, .rv-quote-line-start, .rv-quote-line-end')) {
        row.classList.remove('rv-quote-line', 'rv-quote-line-start', 'rv-quote-line-end');
      }
    };
    clearQuoteBlocks();
    window.CSS.highlights?.delete('rv-quote');
    if (quote === null) {
      return;
    }
    if (quote.kind === 'code') {
      for (const segment of quote.segments) {
        for (let line = segment.start; line <= segment.end; line += 1) {
          const selector = `[data-sel-side="${segment.side}"][data-sel-path="${CSS.escape(segment.path)}"][data-sel-line="${String(line)}"]`;
          for (const row of root.querySelectorAll<HTMLElement>(selector)) {
            row.classList.add('rv-quote-line');
            if (line === segment.start) {
              row.classList.add('rv-quote-line-start');
            }
            if (line === segment.end) {
              row.classList.add('rv-quote-line-end');
            }
          }
        }
      }
      return clearQuoteBlocks;
    }
    const prose = quoteMark.current;
    const view = (prose?.startContainer.ownerDocument?.defaultView ?? window) as Window & typeof globalThis;
    const registry = view.CSS.highlights;
    if (registry === undefined || prose === null || prose.collapsed) {
      return;
    }
    let frame = 0;
    const paint = (): void => {
      registry.set('rv-quote', new view.Highlight(prose));
    };
    paint();
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(paint);
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      clearQuoteBlocks();
      registry.delete('rv-quote');
    };
  }, [quote]);

  // Another step, place or location: a selection made for the last one does not go along.
  // Not on opening, and not in the review's panel, which only follows the walk window: the
  // quote is the review's, and a window opening must not take it away from the others.
  const placeSeen = useRef(false);
  useEffect(() => {
    if (!placeSeen.current || PANEL_MODE) {
      placeSeen.current = true;
      return;
    }
    dropQuote();
  }, [dropQuote, current?.step.id, placeIndex, away?.path, away?.side, away?.start, away?.end]);

  // A point stays open while its step or tour is shown; moving elsewhere closes it.
  useEffect(() => {
    if (openCheck === null) {
      return;
    }
    const own = openCheck.stepId ?? openCheck.tour?.steps[0]?.id ?? null;
    const inTour = openCheck.tour?.steps.some((step) => step.id === current?.step.id) === true;
    if (own !== null && away === null && current?.step.id !== own && !inTour) {
      setOpenCheckId(null);
    }
  }, [openCheck, current?.step.id, away]);

  const openPoint = useCallback(
    (check: CheckPoint) => {
      const here = latest.current.position;
      // Where it was opened from, unless that is already a point being looked at.
      setCheckReturn((before) => (openCheckId !== null && before !== null ? before : { stepId: here.stepId, refIndex: here.refIndex, away: here.away }));
      setOpenCheckId(check.id);
      setRightTab('step');
      // Its reasoning is shown in the review's panel, on the step; shown if it is not.
      if (!PANEL_MODE) {
        void window.dspatchReviewPanel?.show(null, false, 'step');
      }
      const target = check.stepId ?? check.tour?.steps[0]?.id ?? null;
      if (target !== null) {
        goToStep(target);
        setNavRequest((count) => count + 1);
      }
    },
    [goToStep, openCheckId],
  );

  const closePoint = useCallback(() => {
    const back = checkReturn;
    setOpenCheckId(null);
    setCheckReturn(null);
    if (back === null) {
      return;
    }
    if (back.away !== null) {
      goAway(back.away);
    } else if (back.stepId !== null) {
      goToStep(back.stepId, back.refIndex);
      setNavRequest((count) => count + 1);
    }
  }, [checkReturn, goAway, goToStep]);

  /*
   * The review's panel (30 October 2026). Here in the panel: Step follows the walk window.
   * In the walk window: where it is goes to the panel, and what the panel asks is done here.
   */
  const panelBridge = window.dspatchReviewPanel;
  /*
   * Whether this page shows the review's panel itself (the panel page, or a walk window with no
   * panel bridge, which keeps the panel in its own window). Only such a page hears the discussion
   * and may ask for a step's explanation on its own: a walk window whose panel is a view of its
   * own or another window's renders no discussion, so it must never ask (DSP-181: it asked again
   * after every answer, blind to them).
   */
  const [panelHere, setPanelHere] = useState(!PANEL_MODE && panelBridge === undefined);
  const showsPanel = PANEL_MODE || panelHere;
  // The way back from an open point: the walk window's, named here and in the panel.
  const pointBack = checkReturn === null ? null : checkReturn.away !== null ? words.backToCode : checkReturn.stepId === null ? null : words.backTo(checkReturn.stepId);
  const [followedBack, setFollowedBack] = useState<string | null>(null);
  const rereadFor = useRef<string | null>(null);
  const [panelState, setPanelState] = useState<PanelState | null>(null);
  useEffect(() => {
    if (panelBridge === undefined) {
      return;
    }
    void panelBridge.state().then((known) => {
      if (known !== null) {
        setPanelState(known);
      }
    });
    return panelBridge.onState(setPanelState);
  }, [panelBridge]);
  useEffect(() => {
    if (!PANEL_MODE || panelBridge === undefined) {
      return;
    }
    const follow = (position: PanelFollow): void => {
      if (position.definitionPath.toLowerCase() !== bundle.definitionPath.toLowerCase()) {
        return;
      }
      const found = position.stepId === null ? null : findStep(bundle, position.stepId);
      update((value) => ({
        ...value,
        // DSP-207: a location the walk window opened outside the walk is decided about here too.
        position: { ...value.position, walkId: found?.walk.id ?? value.position.walkId, stepId: position.stepId ?? value.position.stepId, refIndex: position.refIndex, away: position.away ?? null },
      }));
      setOpenCheckId(position.checkId);
      setFollowedBack(position.checkBack);
      // A point found after this panel opened: the review is read again, once for each.
      if (position.checkId !== null && !bundle.definition.checks.some((entry) => entry.id === position.checkId) && rereadFor.current !== position.checkId) {
        rereadFor.current = position.checkId;
        onReread();
      }
    };
    void panelBridge.lastFollow().then((position) => {
      if (position !== null) {
        follow(position);
      }
    });
    return panelBridge.onFollow(follow);
  }, [panelBridge, bundle, update, onReread]);
  useEffect(() => {
    if (PANEL_MODE || panelBridge === undefined) {
      return;
    }
    const away = state.position.away;
    panelBridge.follow({
      definitionPath: bundle.definitionPath,
      stepId: state.position.stepId,
      placeIndex: state.position.refIndex,
      refIndex: state.position.refIndex,
      checkId: openCheckId,
      checkBack: pointBack,
      away: away === null ? null : { side: away.side, path: away.path, start: away.start, end: away.end },
    });
  }, [panelBridge, bundle.definitionPath, state.position.stepId, state.position.refIndex, state.position.away, openCheckId, pointBack]);
  const panelAsks = useRef({ goToStep, goAway, openPoint, closePoint });
  panelAsks.current = { goToStep, goAway, openPoint, closePoint };
  useEffect(() => {
    if (PANEL_MODE || panelBridge === undefined) {
      return;
    }
    return panelBridge.onAction((action) => {
      if (action.kind === 'goToStep') {
        panelAsks.current.goToStep(action.stepId, action.placeIndex);
        setNavRequest((count) => count + 1);
      } else if (action.kind === 'openLocation') {
        panelAsks.current.goAway(action.location);
      } else if (action.kind === 'closeCheck') {
        panelAsks.current.closePoint();
      } else {
        const check = bundle.definition.checks.find((entry) => entry.id === action.checkId);
        if (check !== undefined) {
          panelAsks.current.openPoint(check);
        }
      }
    });
  }, [panelBridge, bundle]);
  /** Show the review's panel, from this window; `ask` puts the cursor in the discussion's question. */
  const showPanel = useCallback(
    (ask: boolean) => {
      void window.dspatchReviewPanel?.show(null, ask);
    },
    [],
  );

  /** A deepening of the open point worth checking: a question in the discussion, as before (DSP-152). */
  const deepen = useCallback(
    async (request: DeepenRequest, fromPoint = false, explained: SelectionQuote | null = null): Promise<void> => {
      const discussion = window.dspatchReviewDiscussion;
      if (discussion === undefined) {
        return;
      }
      setDeepenError(null);
      // The review's own save first, as the discussion does before any question.
      await flush();
      const outcome = await discussion.send({
        question: deepenQuestion(request, lang, fromPoint),
        subject: discussionRequest.subject,
        selection: discussionRequest.selection,
        language: lang,
        deepen: request,
        ...(request.action === 'explain' && explained !== null ? { quote: explained } : {}),
      });
      if (outcome.kind !== 'sent') {
        setDeepenError(outcome.error);
      }
      // Away from the walk an answer has no step to stand under: it is in the discussion.
      if (outcome.kind === 'sent' && discussionRequest.subject.kind !== 'point') {
        setRightTab('discussion');
      }
    },
    [discussionRequest, flush, lang],
  );

  /*
   * DSP-184: the step's explanations, in their own channel and store, apart from the discussion.
   * A profile's explanation, Regenerate, Tell me more, Explain more simply and Explain this from
   * Step write there and are shown in Step, each profile with its own history; nothing of them
   * is a discussion entry. What is shown is the latest unless the person went back (`navAt`,
   * this window's own, never stored).
   */
  const explanationState = useStepExplanations(bundle.definitionPath);
  const [navAt, setNavAt] = useState<Readonly<Record<string, string>>>({});
  const [explanationError, setExplanationError] = useState<{ readonly key: string; readonly error: string } | null>(null);
  const slotOf = useCallback((walkId: string, step: WalkStep, asProfile: PublicProfile): ExplanationSlot => ({ walkId, stepId: step.id, basis: stepContentHash(step), profile: asProfile }), []);
  const outlineOf = useCallback(
    (walk: Walk, stepId: string): WalkOutline =>
      // DSP-185: one builder, with the review's other walks, so an explanation can point at their steps.
      walkOutlineOf(bundle.definition.walks, walk.id, stepId, lang) ?? walkOutlineOf([walk], walk.id, stepId, lang) ?? { walkTitle: pick(walk.title, lang), steps: [], current: 0 },
    [bundle, lang],
  );

  /** Ask for a step explanation in its own channel. */
  const askExplanation = useCallback(
    async (
      walk: Walk,
      step: WalkStep,
      asProfile: PublicProfile,
      action: ExplanationAction,
      options: { readonly parent: string | null; readonly selection?: string; readonly quote?: SelectionQuote | null; readonly trigger: 'auto' | 'person' },
    ): Promise<StepExplanationOutcome | null> => {
      const bridge = window.dspatchReviewDiscussion;
      if (bridge?.explain === undefined) {
        return null;
      }
      const slot = slotOf(walk.id, step, asProfile);
      const key = slotKey(slot);
      if (options.trigger === 'person') {
        // What the person asks for is what they want to read when it arrives.
        setNavAt((before) => {
          const { [key]: _gone, ...rest } = before;
          return rest;
        });
      }
      await flush();
      const outcome = await bridge
        .explain({
          ...slot,
          action,
          parent: options.parent,
          ...(options.selection === undefined ? {} : { selection: options.selection }),
          ...(options.quote === undefined || options.quote === null ? {} : { quote: options.quote }),
          trigger: options.trigger,
          language: lang,
          outline: outlineOf(walk, step.id),
        })
        .catch((error: unknown): StepExplanationOutcome => ({ kind: 'refused', error: error instanceof Error ? error.message : String(error) }));
      if (outcome.kind === 'sent') {
        setExplanationError(null);
      } else if (options.trigger === 'person' || outcome.kind !== 'refused' || outcome.busy !== true) {
        setExplanationError({ key, error: outcome.error });
      }
      return outcome;
    },
    [flush, lang, outlineOf, slotOf],
  );

  /** The current step's explanation in the profile chosen: its history and what is shown. */
  const stepExplanation = useMemo(() => {
    if (current === null) {
      return null;
    }
    const slot = slotOf(current.walk.id, current.step, profile);
    const history = historyOf(explanationState.entries, slot);
    const key = slotKey(slot);
    return { slot, key, history, shown: shownItem(history, navAt[key]) };
  }, [current, profile, explanationState.entries, navAt, slotOf]);

  // Asking on arrival (DSP-180, DSP-181, kept): only the page that shows the panel asks, only for
  // the current step and profile, 500 ms after the person settles, the latest step winning; never on
  // open or load, never when there is one, and never after an attempt ended without one.
  const autoArmed = useRef(false);
  const autoInFlight = useRef(false);
  const autoWanted = useRef<{ readonly walk: Walk; readonly step: WalkStep; readonly profile: PublicProfile } | null>(null);
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nowShown = useRef<{ readonly stepId: string | null; readonly profile: PublicProfile }>({ stepId: null, profile });
  nowShown.current = { stepId: away === null ? (current?.step.id ?? null) : null, profile };
  const busyRef = useRef(explanationState.busy);
  busyRef.current = explanationState.busy;

  const runWanted = useCallback(() => {
    const next = autoWanted.current;
    if (next === null || autoInFlight.current || busyRef.current !== null) {
      return;
    }
    autoWanted.current = null;
    // The latest step wins: a wish for a step the person has left is dropped.
    if (nowShown.current.stepId !== next.step.id || nowShown.current.profile !== next.profile) {
      return;
    }
    autoInFlight.current = true;
    void askExplanation(next.walk, next.step, next.profile, 'present', { parent: null, trigger: 'auto' }).then((outcome) => {
      autoInFlight.current = false;
      if (outcome !== null && outcome.kind === 'refused' && outcome.busy === true && autoWanted.current === null) {
        autoWanted.current = next;
      }
    });
  }, [askExplanation]);

  useEffect(() => {
    // The channel became free: a wish that waited for it goes now.
    if (explanationState.busy === null) {
      runWanted();
    }
  }, [explanationState.busy, runWanted]);

  const lastAutoStep = useRef<string | null>(current?.step.id ?? null);
  useEffect(() => {
    const stepId = current?.step.id ?? null;
    if (lastAutoStep.current === null) {
      lastAutoStep.current = stepId;
      return;
    }
    if (stepId !== null && stepId !== lastAutoStep.current) {
      autoArmed.current = true;
    }
    lastAutoStep.current = stepId;
  }, [current?.step.id]);

  useEffect(() => {
    if (autoTimer.current !== null) {
      clearTimeout(autoTimer.current);
      autoTimer.current = null;
    }
    if (!showsPanel || !autoArmed.current || current === null || away !== null || stepExplanation === null) {
      return;
    }
    if (!wantsExplanation(walkProfile, profile, stepExplanation.history)) {
      return;
    }
    const target = { walk: current.walk, step: current.step, profile } as const;
    autoTimer.current = setTimeout(() => {
      autoWanted.current = target;
      runWanted();
    }, 500);
    return () => {
      if (autoTimer.current !== null) {
        clearTimeout(autoTimer.current);
        autoTimer.current = null;
      }
    };
  }, [showsPanel, current, away, stepExplanation, profile, walkProfile, runWanted]);

  const chooseProfile = useCallback(
    (next: PublicProfile) => {
      rememberLatestProfile(next);
      autoArmed.current = true;
      update((value) => ({ ...value, ui: { ...value.ui, presentationProfile: next } }));
      setExplanationError(null);
    },
    [rememberLatestProfile, update],
  );

  useEffect(() => {
    if (state.ui.presentationProfile === profile) {
      return;
    }
    update((value) => ({ ...value, ui: { ...value.ui, presentationProfile: profile } }));
  }, [profile, state.ui.presentationProfile, update]);

  /**
   * DSP-184: what a question in the discussion about the current step carries of the explanation
   * shown in Step: the generated text, as hidden context. The walk's own text is in the envelope
   * already. No profile goes with it: the conversation is the person's.
   */
  const readingFor = useCallback((): { readonly text: string } | null => {
    if (stepExplanation === null || away !== null || openCheck !== null || discussionRequest.subject.kind !== 'point') {
      return null;
    }
    const entry = stepExplanation.history.entries.get(stepExplanation.shown);
    return entry === undefined ? null : { text: entry.text };
  }, [stepExplanation, away, openCheck, discussionRequest.subject.kind]);

  const askAboutQuote = useCallback(
    (selected: SelectionQuote | null = quote, draft: string | null = null): boolean => {
      setQuoteOffer(null);
      setDeepenError(null);
      if (selected === null) {
        return false;
      }
      shareQuote(selected);
      if (draft !== null) {
        const discussion = window.dspatchReviewDiscussion;
        if (discussion !== undefined) {
          void discussion
            .saveDraft(draft)
            .then((answer) => {
              if (!answer.saved) {
                setDeepenError(`The question could not be prepared: ${answer.error ?? 'Unknown error.'}`);
              }
            })
            .catch((error: unknown) => setDeepenError(`The question could not be prepared: ${error instanceof Error ? error.message : String(error)}`));
        }
      }
      if (PANEL_MODE) {
        setRightTab('discussion');
        setTimeout(() => panelHost.querySelector<HTMLTextAreaElement>('[data-ev="discussion-composer"]')?.focus(), 0);
      } else {
        showPanel(true);
      }
      return true;
    },
    [quote, shareQuote, panelHost, showPanel],
  );

  /** Explain exactly this selection, sent at once as in the discussion chat. */
  const sendExplainQuote = useCallback(
    async (selected: SelectionQuote): Promise<void> => {
      setQuoteOffer(null);
      setDeepenError(null);
      const asked = selected.text.replace(/\s+/g, ' ').trim().slice(0, 300);
      const discussion = window.dspatchReviewDiscussion;
      if (discussion === undefined) {
        setDeepenError('The discussion bridge is missing from this window (preload).');
        return;
      }
      shareQuote(selected);
      await flush();
      const context = readingFor() ?? null;
      const outcome = await discussion
        .send({
          question: `Explain this: "${asked}"`,
          subject: discussionRequest.subject,
          selection: discussionRequest.selection,
          language: lang,
          quote: selected,
          ...(context === null ? {} : { reading: context }),
        })
        .catch((error: unknown) => ({ kind: 'failed' as const, error: error instanceof Error ? error.message : String(error) }));
      if (outcome.kind !== 'sent') {
        setDeepenError(`The question could not be sent: ${outcome.error}`);
        return;
      }
      if (PANEL_MODE) {
        setRightTab('discussion');
      } else {
        showPanel(false);
      }
    },
    [shareQuote, flush, readingFor, discussionRequest.subject, discussionRequest.selection, lang, showPanel],
  );

  /** Explain exactly this selection. */
  const explainQuote = useCallback(
    (selected: SelectionQuote | null = quote): boolean => {
      if (selected === null) {
        return false;
      }
      void sendExplainQuote(selected);
      return true;
    },
    [quote, sendExplainQuote],
  );

  // Where a symbol is defined in the reviewed revision, read from Git through the review's pair.
  const definitionLookup = useMemo((): DefinitionLookup | null => {
    if (pairBridge === undefined || pair === null) {
      return null;
    }
    const { key } = pair;
    const files = new Map<string, Promise<readonly string[] | null>>();
    return {
      searchPair: (side, symbol) => pairBridge.searchPair(key, side, symbol),
      searchWorkspace: (symbol) => pairBridge.searchWorkspaceSymbol(key, symbol),
      readWorkspaceFile: (repository, path) => {
        const at = `workspace\0${repository}\0${path}`;
        let read = files.get(at);
        if (read === undefined) {
          read = pairBridge
            .readWorkspaceFile(repository, path)
            .then((answer) => ('error' in answer || answer.binary || answer.text === null ? null : answer.text.split(/\r?\n/)))
            .catch(() => null);
          files.set(at, read);
        }
        return read;
      },
      readFile: (side, path) => {
        const at = `${side}\0${path}`;
        let read = files.get(at);
        if (read === undefined) {
          read = pairBridge
            .readFile(key, side, path)
            .then((answer) => ('error' in answer || answer.binary || answer.text === null ? null : answer.text.split(/\r?\n/)))
            .catch(() => null);
          files.set(at, read);
        }
        return read;
      },
      librarySearch: (symbol, fromPath) => pairBridge.librarySearch(symbol, fromPath),
    };
  }, [pairBridge, pair]);
  const described = useRef(new Map<string, Promise<readonly string[]>>());
  const describeSymbol = useCallback(
    (hit: PeekHintHit): Promise<readonly string[]> => {
      if (definitionLookup === null) {
        return Promise.resolve([]);
      }
      const at = `${hit.side}\0${hit.path}\0${hit.symbol}`;
      let lines = described.current.get(at);
      if (lines === undefined) {
        lines = describeDefinitions(definitionLookup, hit.side, hit.path, hit.symbol, walkRefsOf(bundle, lang));
        described.current.set(at, lines);
      }
      return lines;
    },
    [definitionLookup, bundle, lang],
  );
  useEffect(() => {
    described.current = new Map();
  }, [definitionLookup, bundle, lang]);

  const peekQuote = useCallback(
    async (selected: SelectionQuote | null = quote, at: { readonly x: number; readonly y: number } | null = null): Promise<boolean> => {
      setQuoteOffer(null);
      setDefinitionPick(null);
      if (selected === null || selected.kind !== 'code') {
        setDiffNote('Select code with a function or symbol first.');
        return false;
      }
      if (pairBridge === undefined || pair === null) {
        setDiffNote('Peek is available only in a review tied to a revision pair.');
        return false;
      }
      const first = selected.segments[0];
      if (first === undefined) {
        setDiffNote('Nothing to peek.');
        return false;
      }
      const symbol = firstSymbolOf(selected.text);
      if (symbol === null) {
        setDiffNote('No symbol was found in the selected code.');
        return false;
      }
      const { key } = pair;
      const covered = walkCoverageContext(bundle, selected, lang);
      const walkRefs = walkRefsOf(bundle, lang);
      const open = async (site: DefinitionSite | null, localLine: number | null): Promise<boolean> => {
        const path = site?.path ?? first.path;
        const line = site?.line ?? localLine ?? first.start;
        const resolved = site !== null || localLine !== null;
        const workspaceRepository = site?.repository;
        // Coverage is of the definition Peek shows, not of the call site the symbol was selected at.
        const definitionInWalk =
          resolved && workspaceRepository === undefined && walkRefs.some((ref) => ref.side === first.side && ref.path === path && line >= ref.start && line <= ref.end);
        const answer = await pairBridge.openPeek(key, {
          side: first.side,
          path,
          line,
          symbol,
          definitionResolved: resolved,
          ...(workspaceRepository === undefined ? {} : { workspaceRepository }),
          docsQuery: symbol,
          inWalk: definitionInWalk,
          walkRefs,
          walkDefinitionPath: bundle.definitionPath,
          walkSteps: walkStepsOf(bundle, lang),
          from: { side: first.side, path: first.path, line: first.start },
          presentation: {
            profile,
            ...(bundle.definition.presentation === undefined ? {} : { walkProfile: bundle.definition.presentation.profile, walkVersion: bundle.definition.presentation.version }),
          },
          walkContext:
            covered.inWalk
              ? covered.context.replace('Related walk steps for this symbol:', `Walk steps that cover the selected call site of "${symbol}" (not its definition):`)
              : current === null
                ? 'The selected call site is not covered by any walk step reference in this review.'
                : `Opened from walk step ${current.step.id} "${pick(current.step.title, lang)}"; the selected call site is not covered by any walk step reference.`,
          ...(current === null ? {} : { walkId: current.walk.id, stepId: current.step.id }),
        });
        setDiffNote(answer.ok ? (resolved ? '' : `Definition for "${symbol}" was not found in reviewed source. Opened the nearest call site.`) : answer.note);
        return answer.ok;
      };
      if (definitionLookup !== null) {
        const sites = await definitionSitesOf(definitionLookup, first.side, first.path, symbol);
        if (sites.length > 1) {
          setDefinitionPick({
            at: at ?? { x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 3) },
            symbol,
            choices: definitionChoicesOf(
              sites,
              first.side,
              first.path,
              walkRefs,
              new Set(current === null ? [] : [current.step.id]),
              new Set(current === null ? [] : current.walk.steps.map((step) => step.id)),
            ),
            open: (site) => {
              setDefinitionPick(null);
              void open(site, null);
            },
          });
          return true;
        }
        if (sites.length === 1) {
          return open(sites[0] ?? null, null);
        }
      }
      let localLine: number | null = null;
      if (window.dspatchReview !== undefined) {
        const content = await window.dspatchReview.readFile(first.side, first.path).catch(() => null);
        if (content !== null && content.kind === 'text') {
          localLine = functionLineOf(first.path, content.lines, symbol, first.start);
        }
      }
      return open(null, localLine);
    },
    [quote, pairBridge, pair, current, bundle, lang, definitionLookup, profile],
  );
  const definitionPickView =
    definitionPick === null ? null : (
      <DefinitionPicker
        at={definitionPick.at}
        symbol={definitionPick.symbol}
        choices={definitionPick.choices}
        onPick={(choice) => definitionPick.open(choice.site)}
        onClose={closeDefinitionPick}
      />
    );

  // Read what is selected now; offer the action beside it, or in place of the context menu.
  const takeSelection = useCallback(
    (menuAt: { readonly x: number; readonly y: number } | null): SelectionQuote | null => {
      const root = viewRoot.current;
      // Text selected in a review thread is asked about in that thread (DSP-175), with its own
      // offer there; the walk's offer would be a second menu for the same selection.
      const anchorNode = root?.ownerDocument.getSelection()?.anchorNode ?? null;
      const anchorElement = anchorNode instanceof Element ? anchorNode : (anchorNode?.parentElement ?? null);
      if (anchorElement?.closest('[data-quote-source="thread"]') != null) {
        setQuoteOffer(null);
        return null;
      }
      const found = root === null ? null : readQuote(root);
      if (found === null) {
        if (menuAt === null && (root?.ownerDocument.getSelection()?.isCollapsed ?? true)) {
          setQuoteOffer(null);
        }
        return null;
      }
      quoteMark.current = found.quote.kind === 'text' ? found.range : null;
      shareQuote(found.quote);
      setQuoteOffer(menuAt === null ? { x: found.rect.right, y: found.rect.bottom, menu: false } : { ...menuAt, menu: true });
      return found.quote;
    },
    [],
  );

  const peekFromPoint = useCallback(
    (at: { readonly x: number; readonly y: number }): boolean => {
      const root = viewRoot.current;
      if (root === null) {
        return false;
      }
      const hit = symbolPointInCode(root, at);
      if (hit === null) {
        return false;
      }
      void peekQuote(quoteFromSymbol(hit), at);
      return true;
    },
    [peekQuote],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.ctrlKey && event.shiftKey && (event.key === 'E' || event.key === 'e')) {
        // What is selected now, if anything; else the selection kept for the question.
        const selected = takeSelection(null) ?? quote;
        if (selected !== null) {
          event.preventDefault();
          explainQuote(selected);
        }
      } else if (event.key === 'Escape') {
        setQuoteOffer(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [explainQuote, takeSelection, quote]);

  // The panel's element goes into the review panel's page before anything is painted.
  useLayoutEffect(() => {
    if (dockSlot.current !== null && panelHost.parentNode !== dockSlot.current) {
      dockSlot.current.appendChild(panelHost);
    }
  });

  /*
   * DSP-203: what delegating the walk mandates — the union of its places' exact changed lines,
   * the lines their Accept decides about (DSP-201), never the hunks around them; and of those,
   * the lines still without a decision of the person's or an accepted delegated assessment.
   * The agent may read far more as context; that never widens the mandate.
   */
  const walkLines = useMemo(() => (current === null ? [] : walkChangedLines(current.walk, bundle.files)), [current, bundle.files]);
  const walkRemaining = useMemo(() => undecidedLines(walkLines, holds), [walkLines, holds]);
  const [walkBasis, setWalkBasis] = useState<DelegationBasis | null>(null);
  const walkScopeOf = (basis: DelegationBasis | null): DelegationScope | null => {
    const locations = basis === 'all' ? walkLines : basis === 'remaining' ? walkRemaining : [];
    return current === null || locations.length === 0
      ? null
      : { kind: 'walk', label: `walk ${current.walk.id} · ${pick(current.walk.title, lang)} · ${basis === 'all' ? 'all' : 'remaining'} lines`, ranges: pairRanges(locations), basis: basis === 'all' ? 'all' : 'remaining' };
  };
  const walkScope = walkScopeOf(walkBasis);
  const walkJob =
    current === null || pair === null
      ? null
      : ([...pair.record.jobs].reverse().find((job) => job.kind === 'review' && job.scope?.kind === 'walk' && job.scope.label.startsWith(`walk ${current.walk.id} `)) ?? null);
  // The delegation action follows the walk of the step shown: choosing is closed when the walk changes.
  const shownWalkId = current?.walk.id ?? null;
  useEffect(() => {
    setDelegatingWalk(false);
  }, [shownWalkId]);
  const walkAction = walkDelegationAction({
    available: pair !== null && pairBridge !== undefined,
    walkTitle: current === null ? '' : pick(current.walk.title, lang),
    lineCount: lineCount(walkLines),
    remainingCount: lineCount(walkRemaining),
    job: walkJob === null || pair === null ? null : { state: walkJob.state, decision: delegationDecisionOf(pair.record, walkJob.id)?.op ?? null },
    otherRunning:
      pair !== null && pair.record.jobs.some((job) => job.kind === 'review' && job.id !== walkJob?.id && (job.state === 'running' || job.state === 'cancelling')),
    starting: startingWalk,
    choosing: delegatingWalk,
  });

  /*
   * What is worth checking, asked for on its own (Niclas's decision of 30 October 2026): the
   * walks come without it, and the person asks for it when they want it, perhaps after walking
   * the change. The points are kept beside the walks; when they arrive the review is read again
   * with them, and nothing else about it changes.
   */
  const checksJob =
    pair === null
      ? null
      : ([...pair.record.jobs].reverse().find((job) => job.kind === 'checks' && (job.definitionPath ?? '').toLowerCase() === bundle.definitionPath.toLowerCase()) ?? null);
  const [askingChecks, setAskingChecks] = useState(false);
  const [checksProblem, setChecksProblem] = useState<string | null>(null);
  const checksState = useRef<string | null>(null);
  useEffect(() => {
    const now = checksJob?.state ?? null;
    const before = checksState.current;
    checksState.current = now;
    if (before !== null && before !== 'done' && now === 'done') {
      void flush().then(onReread);
    }
  }, [checksJob?.state, flush, onReread]);
  const checksOffer =
    pair === null || pairBridge === undefined || bundle.definition.checks.length > 0 ? null : (
      <div className="rv-checks-ask" data-ev="walk-checks-ask">
        {checksJob !== null && (!askingChecks || isRunning(checksJob)) && (
          <JobLine job={checksJob} onStop={() => void pairBridge.cancelJob(pair.key, checksJob.id)} />
        )}
        {checksProblem !== null && <p className="rv-error">{checksProblem}</p>}
        {askingChecks ? (
          <AgentPicker
            pairKey={pair.key}
            action="Find what is worth checking"
            busy={false}
            testId="walk-checks-agent"
            onCancel={() => setAskingChecks(false)}
            onStart={(choice) => {
              void pairBridge
                .startJob(pair.key, { kind: 'checks', ...choice, definitionPath: bundle.definitionPath })
                .catch((error: unknown) => ({ error: requestFailure(error) }))
                .then((answer) => {
                  if (isPairError(answer)) {
                    setChecksProblem(`It could not be started: ${answer.error}`);
                  } else {
                    setChecksProblem(null);
                    setAskingChecks(false);
                  }
                });
            }}
          />
        ) : (
          (checksJob === null || !isRunning(checksJob)) && (
            <>
              <button type="button" className="rv-quiet" data-ev="walk-find-checks" onClick={() => setAskingChecks(true)}>
                Find what is worth checking…
              </button>
              <p className="rv-sub">Questions, uncertainties and findings beyond the walks, from the agent, when you want them.</p>
            </>
          )
        )}
      </div>
    );

  // The divider between the code and the explanation: dragged, or moved with the arrow keys.
  const drag = useRef<{ readonly x: number; readonly width: number } | null>(null);
  const clampWidth = (value: number): number => Math.round(Math.min(EXPLANATION_WIDTH.max, Math.max(EXPLANATION_WIDTH.min, value)));
  const navDrag = useRef<{ readonly x: number; readonly width: number } | null>(null);
  const clampNav = (value: number): number => Math.round(Math.min(NAVIGATION_WIDTH.max, Math.max(NAVIGATION_WIDTH.min, value)));
  const walkKinds = { walks: bundle.definition.walks.filter((walk) => walk.kind === 'walk').length, readings: bundle.definition.walks.filter((walk) => walk.kind === 'reading').length };

  const noWalks = bundle.definition.walks.length === 0;
  useEffect(() => {
    if (noWalks) {
      setRightTab('discussion');
    }
  }, [noWalks]);
  /*
   * A walk is read with its step's explanation, which is in the review's panel. Opening a walk
   * opens the panel on Step, without taking the focus, when the review has none yet; one the
   * person has hidden stays hidden. A walk that belongs to no revision pair has no review
   * panel to show, and keeps the panel here in its own window.
   */
  useEffect(() => {
    if (PANEL_MODE || panelBridge === undefined || noWalks) {
      return;
    }
    void panelBridge.state().then(async (known) => {
      if (known === null && !(await panelBridge.show(null, false, 'step')).ok) {
        setPanelHere(true);
      }
    });
  }, [panelBridge, noWalks]);
  /** The walk window keeps room for the panel while it is docked here, and says where the room is. */
  const dockedHere = !PANEL_MODE && (panelHere || panelState?.dockedHere === true);
  const roomRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const room = roomRef.current;
    if (PANEL_MODE || panelBridge === undefined || room === null || !dockedHere || panelHere) {
      return;
    }
    const tell = (): void => {
      const box = room.getBoundingClientRect();
      panelBridge.slot({ x: box.left, y: box.top, width: box.width, height: box.height });
    };
    tell();
    const observer = new ResizeObserver(tell);
    observer.observe(room);
    window.addEventListener('resize', tell);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', tell);
    };
  }, [panelBridge, dockedHere, panelHere]);
  const rightPanel = (
        <aside className="rv-right">
          <div className="rv-tabs rv-right-tabs" role="tablist">
            {(noWalks ? (['discussion'] as const) : (['step', 'discussion'] as const)).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                data-ev={`right-tab-${key}`}
                aria-selected={rightTab === key}
                className={rightTab === key ? 'rv-tab rv-tab-on' : 'rv-tab'}
                onClick={() => setRightTab(key)}
              >
                {words.rightTabs[key]}
              </button>
            ))}
            {/* DSP-181: before any walk exists, the profile the walks will be prepared in. With walks the
                chooser is the step explanation's, in Step (DSP-184). */}
            {noWalks && (
              <label className="rv-profile-choice" title={words.profiles.description[profile]}>
                <span className="rv-sub">{words.profiles.prepareLabel}</span>{' '}
                <select data-ev="presentation-profile" value={profile} onChange={(event) => chooseProfile(isPublicProfile(event.currentTarget.value) ? event.currentTarget.value : profile)}>
                  {PUBLIC_PROFILES.map((id) => (
                    <option key={id} value={id} title={words.profiles.description[id]}>
                      {words.profiles.name[id]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {/* Where the panel is: its own window, or docked in a code window of the review (30 October 2026). */}
            <span className="rv-panel-places" role="group" aria-label="Where this panel is">
              {panelState !== null && panelState.place !== 'window' && (
                <button type="button" className="rv-panel-window" data-ev="panel-own-window" title="Move this panel to a window of its own" onClick={() => void panelBridge?.dock('window')}>
                  ⧉
                </button>
              )}
              {panelState?.offers.diff === true && panelState.place !== 'diff' && (
                <button type="button" className="rv-panel-window rv-panel-dock" data-ev="panel-dock-diff" title="Dock this panel in the diff window" onClick={() => void panelBridge?.dock('diff')}>
                  Dock in diff
                </button>
              )}
              {panelState?.offers.walk === true && panelState.place !== 'walk' && (
                <button type="button" className="rv-panel-window rv-panel-dock" data-ev="panel-dock-walk" title="Dock this panel in the walk window" onClick={() => void panelBridge?.dock('walk')}>
                  Dock in walk
                </button>
              )}
              {panelState !== null && panelState.place !== 'window' && (
                <button type="button" className="rv-panel-window" data-ev="panel-hide" title="Hide this panel; nothing in it stops" onClick={() => void panelBridge?.hide()}>
                  Hide
                </button>
              )}
            </span>
            {/*
              The walk's delegation, in one fixed place while a walk step is shown: outside the
              scrolling explanation, the same button before, during and after a delegation, its state
              in words, and the scope it delegates, which is the whole walk and never the step alone.
            */}
            {rightTab === 'step' && !noWalks && current !== null && (
              <div className="rv-step-actions" data-ev="walk-delegate-bar">
                <div className="rv-step-actions-row">
                  <button
                    type="button"
                    className="rv-delegate-button"
                    data-ev="walk-delegate"
                    data-state={walkAction.state}
                    disabled={!walkAction.enabled}
                    aria-expanded={delegatingWalk}
                    aria-describedby="walk-delegate-status"
                    onClick={() => {
                      if (delegatingWalk || startingWalkRef.current) {
                        return;
                      }
                      setWalkBasis(walkRemaining.length > 0 ? 'remaining' : null);
                      setDelegatingWalk(true);
                    }}
                  >
                    {walkAction.label}
                  </button>
                  <span className="rv-sub" data-ev="walk-delegate-scope">
                    {walkAction.scope}
                  </span>
                </div>
                {walkAction.status !== null && (
                  <p className="rv-sub rv-step-actions-status" id="walk-delegate-status" data-ev="walk-delegate-status">
                    {walkAction.status}
                  </p>
                )}
                {pair !== null && pairBridge !== undefined && delegatingWalk && (
                  <div className="rv-walk-delegate-choose" data-ev="walk-delegate-choose">
                    {delegatingWalk && (
                      // DSP-203: the two mandates, each with its count, before anything starts; remaining is the default.
                      <fieldset className="rv-walk-basis" data-ev="walk-delegate-basis">
                        <label>
                          <input
                            type="radio"
                            name="walk-basis"
                            data-ev="walk-basis-remaining"
                            data-lines={lineCount(walkRemaining)}
                            checked={walkBasis === 'remaining'}
                            disabled={walkRemaining.length === 0}
                            onChange={() => setWalkBasis('remaining')}
                          />{' '}
                          Review remaining lines in this walk ({lineCount(walkRemaining)} of {lineCount(walkLines)} changed lines)
                        </label>
                        <label>
                          <input type="radio" name="walk-basis" data-ev="walk-basis-all" data-lines={lineCount(walkLines)} checked={walkBasis === 'all'} onChange={() => setWalkBasis('all')} />{' '}
                          Review all lines in this walk ({lineCount(walkLines)} changed lines)
                        </label>
                        <p className="rv-sub" data-ev="walk-basis-note">
                          {walkRemaining.length === 0
                            ? 'Every changed line of this walk already has your decision or an assessment you accepted. Reviewing all lines asks for a complementary review.'
                            : walkBasis === 'all'
                              ? 'A complementary review: your decisions stay as they are, and the agent\'s assessment is kept beside them.'
                              : 'The lines you have not decided, and no assessment you accepted covers.'}{' '}
                          The agent may read whole files, callers and tests; only these lines are its mandate.
                        </p>
                      </fieldset>
                    )}
                    {delegatingWalk && walkScope !== null ? (
                      <AgentPicker
                        pairKey={pair.key}
                        action="Delegate this walk"
                        busy={startingWalk}
                        testId="walk-delegate-agent"
                        onCancel={() => setDelegatingWalk(false)}
                        onStart={(choice) => {
                          // One start per press, however fast the second press comes.
                          if (startingWalkRef.current) {
                            return;
                          }
                          startingWalkRef.current = true;
                          setStartingWalk(true);
                          void pairBridge
                            .startJob(pair.key, { kind: 'review', ...choice, scope: walkScope })
                            .catch((error: unknown) => ({ error: requestFailure(error) }))
                            .then((answer) => {
                              startingWalkRef.current = false;
                              setStartingWalk(false);
                              if (isPairError(answer)) {
                                setDiffNote(`The review could not be started: ${answer.error}`);
                              } else {
                                setDelegatingWalk(false);
                              }
                            });
                        }}
                      />
                    ) : delegatingWalk ? (
                      <button type="button" className="rv-quiet" onClick={() => setDelegatingWalk(false)}>
                        Cancel
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            )}
          </div>
          <ReviewDiscussion
            bundle={bundle}
            request={discussionRequest}
            reading={readingFor}
            lang={lang}
            words={words.discussion}
            shown={rightTab === 'discussion'}
            flush={flush}
            onGoToPoint={(stepId, index) => {
              goToStep(stepId, index);
              setNavRequest((count) => count + 1);
            }}
            onGoToLocation={(location) => goAway(location)}
            onMessages={setDiscussionMessages}
            onActivity={setDiscussionActivity}
            onClearQuote={dropQuote}
            onShow={(quiet, tab) => {
              // Asked for from a window of the review: the discussion, and the cursor in its question;
              // or the step, for a point opened in the walk window.
              setRightTab(tab);
              if (!quiet && tab === 'discussion') {
                setTimeout(() => panelHost.querySelector<HTMLTextAreaElement>('[data-ev="discussion-composer"]')?.focus(), 0);
              }
            }}
            onSharedQuote={(shared) => {
              // Chosen in another window: what the question is about here too, with no mark of
              // its own in this window's code.
              quoteMark.current = null;
              setQuote(shared);
            }}
          />
          {rightTab === 'step' && (
            <>
              {/*
                DSP-186: as in the diff window, said and never acted on: walks are prepared again
                only when the person asks. DSP-190: said only for a real difference of DSpatch's
                instruction version; the profile the walks are read in is the person's choice and
                is never a reason to prepare again (the walk's own text names its profile below).
              */}
              {pair !== null && pair.record.generation !== null && generationStale(pair.record, PRESENTATION_INSTRUCTION_VERSION) && (
                <p className="rv-pair-hint" data-ev="walk-stale">
                  The code walks of this review were prepared with an earlier version of DSpatch's instructions
                  {pair.record.generation.instructionVersion === null ? '' : ` (version ${String(pair.record.generation.instructionVersion)}, now ${String(PRESENTATION_INSTRUCTION_VERSION)})`}. Prepare them again to use
                  the current ones; nothing is prepared again by itself.
                </p>
              )}
              {pair !== null && pairBridge !== undefined && focus !== null && (
                <div className="rv-show-in-diff">
                  <button
                    type="button"
                    data-ev="walk-show-in-diff"
                    onClick={() => {
                      void pairBridge
                        .showInDiff({ side: focus.side, path: focus.path, line: focus.start })
                        .then((answer) => setDiffNote(answer.ok ? '' : answer.note));
                    }}
                  >
                    Show in diff
                  </button>
                  {diffNote !== '' && <span className="rv-sub">{diffNote}</span>}
                </div>
              )}
              {openCheck !== null && (
                <CheckPanel
                  check={openCheck}
                  thread={openCheckThread}
                  inTour={current?.walk.kind === 'check' && current.walk.id === openCheck.id}
                  exchanges={pointExchanges(discussionMessages, openCheck.id)}
                  error={deepenError}
                  backLabel={PANEL_MODE ? followedBack : pointBack}
                  lang={lang}
                  onBack={PANEL_MODE ? () => panelBridge?.action({ kind: 'closeCheck' }) : closePoint}
                  onShow={goAway}
                  onDeepen={(request) => void deepen(request, true)}
                  onAsk={async (question) => {
                    const discussion = window.dspatchReviewDiscussion;
                    if (discussion === undefined) {
                      return 'The discussion is not available in this window.';
                    }
                    await flush();
                    const outcome = await discussion.send({ question, subject: discussionRequest.subject, selection: discussionRequest.selection, language: lang });
                    return outcome.kind === 'sent' ? null : outcome.error;
                  }}
                />
              )}
              {stepLinkBackHere !== null && current !== null && away === null && (
                <div className="rv-step-link-back">
                  <button
                    type="button"
                    className="rv-link rv-quiet-link"
                    data-ev="step-link-back"
                    onClick={() => {
                      setStepLinkBack(null);
                      goToStep(stepLinkBackHere.stepId, stepLinkBackHere.refIndex);
                      setNavRequest((count) => count + 1);
                    }}
                  >
                    ← {words.backTo(stepLinkBackHere.stepId)}
                  </button>
                </div>
              )}
              {current !== null && away === null && place !== null && (
                <StepPanel
                  codeQuestion={
                    pair === null || pairBridge === undefined
                      ? undefined
                      : () => (
                          <StepCodeQuestion
                            pairKey={pair.key}
                            bridge={pairBridge}
                            jobs={pair.record.jobs.filter(
                              (job) => job.kind === 'explain' && job.question?.definitionPath === bundle.definitionPath && job.question.stepId === current.step.id,
                            )}
                            onShow={(range) => goAway({ path: range.path, side: range.side, start: range.start, end: range.end })}
                          />
                        )
                  }
                  explanation={((): StepExplanationView => {
                    const view = stepExplanation;
                    const history = view?.history ?? historyOf([], slotOf(current.walk.id, current.step, profile));
                    const shown = view?.shown ?? WALK_TEXT;
                    const ask = (action: ExplanationAction, parent: string | null, selection?: string): void =>
                      void askExplanation(current.walk, current.step, profile, action, { parent, ...(selection === undefined ? {} : { selection }), trigger: 'person' });
                    const parentOfShown = shown === WALK_TEXT ? null : shown;
                    return {
                      profile,
                      walkProfile,
                      history,
                      shown,
                      busy: explanationState.busy,
                      error: view !== null && explanationError?.key === view.key ? explanationError.error : null,
                      onChoose: chooseProfile,
                      onNavigate: (item) => {
                        if (view !== null) {
                          setNavAt((before) => ({ ...before, [view.key]: item }));
                        }
                      },
                      onPresent: () => ask(history.hasDone || walkProfile === profile ? 'regenerate' : 'present', history.hasDone ? (history.items.at(-1) ?? null) : null),
                      onMore: () => ask('more', parentOfShown),
                      onSimpler: () => ask('simpler', parentOfShown),
                      onExplainThis: (text) => ask('explain', parentOfShown, text),
                      onRetry: () => {
                        const failed = history.failed;
                        if (failed !== null) {
                          ask(failed.action, failed.parent, failed.selection);
                        }
                      },
                      onStop: () => void window.dspatchReviewDiscussion?.stopExplanation?.(),
                      onContinue: () => {
                        setRightTab('discussion');
                        setTimeout(() => panelHost.querySelector<HTMLTextAreaElement>('[data-ev="discussion-composer"]')?.focus(), 0);
                      },
                    };
                  })()}
                  walk={current.walk}
                  step={current.step}
                  index={current.index}
                  stops={stepStops}
                  placeIndex={placeIndex}
                  stopIndex={activeStopIndex}
                  referenceProblems={bundle.referenceProblems}
                  state={state}
                  words={words}
                  lang={lang}
                  onPlace={(index) => {
                    const stop = stepStops[index];
                    const first = stop?.placeIndexes[0];
                    if (first === undefined) {
                      return;
                    }
                    goToStep(current.step.id, first);
                    setNavRequest((count) => count + 1);
                  }}
                  onOpenEvidence={goAway}
                  quoteText={quote?.text ?? ''}
                  walkPresentation={bundle.definition.presentation}
                />
              )}
              {away !== null && current !== null && (
                <section className="rv-step-panel">
                  <div className="rv-walk-title">{words.outsideWalk}</div>
                  <button type="button" onClick={returnToWalk}>
                    {words.backTo(current.step.id)}
                  </button>
                </section>
              )}
              <Collapsible title={words.reviewSection} defaultOpen={false} ev="walk-review-section">
                {current !== null && away === null && (
                  <div className="rv-walked">
                    <button type="button" onClick={() => toggleWalked(current.step.id)}>
                      {state.walkedSteps[current.step.id] === undefined ? words.markWalked : words.walkedUndo}
                    </button>
                    <span className="rv-sub">{words.walkedNote}</span>
                  </div>
                )}
                <PlaceDecisions
                  places={decisionPlaces}
                  diffFiles={bundle.files}
                  files={files}
                  holds={holds}
                  agentBeside={agentBeside}
                  onDecide={decide}
                  revisionText={revisionText}
                  words={words}
                  lang={lang}
                />
                {/*
                  DSP-193: the delegated review of this walk, its report and the person's decision
                  about it, here in Review and folded: the step's explanation stays the main content
                  of Step, the report is in one place for the whole walk, and an arriving result
                  changes no tab, focus or scroll position and opens nothing.
                */}
                {pair !== null && pairBridge !== undefined && current !== null && away === null && walkJob !== null && (
                  <div className="rv-walk-delegate" data-ev="walk-delegation">
                    {walkJob !== null && (!delegatingWalk || isRunning(walkJob)) && (
                      <AgentReviewResult
                        job={walkJob}
                        files={pair.files}
                        threads={threads.filter((thread) => thread.jobId === walkJob.id)}
                        decision={delegationDecisionOf(pair.record, walkJob.id)}
                        onDecide={async (op) => {
                          const answer = await pairBridge.mark(pair.key, { op, scopes: [{ kind: 'job', jobId: walkJob.id }], reason: '' }).catch((error: unknown) => ({ error: requestFailure(error) }));
                          if (isPairError(answer)) {
                            setDiffNote(`The decision could not be recorded: ${answer.error}`);
                          } else {
                            setPair({ ...pair, record: answer });
                          }
                        }}
                        onStop={() => void pairBridge.cancelJob(pair.key, walkJob.id)}
                        onShow={(range) => {
                          void pairBridge
                            .showInDiff({ side: range.side, path: range.path, line: range.start })
                            .then((answer) => setDiffNote(answer.ok ? '' : answer.note));
                        }}
                      />
                    )}
                  </div>
                )}
                {stepThreads.some((thread) => thread.id !== openCheckThread?.id) && (
                  // DSP-175, DSP-193: the review's threads at this step's places (or at the place opened
                  // outside the walk), folded, one card each; an open point's own thread is shown with
                  // the point, not twice.
                  <div className="rv-threads-here" data-ev="walk-threads-here">
                    <div className="rv-section-title">{away === null ? words.findingsAtStep : words.findingsAtPlace}</div>
                    {stepThreads.filter((thread) => thread.id !== openCheckThread?.id).map((thread) => (
                      <ThreadCard key={thread.id} thread={thread} />
                    ))}
                  </div>
                )}
                {current !== null && away === null && walkJob !== null && (
                  (() => {
                    const elsewhere = threads.filter((thread) => thread.jobId === walkJob.id && !stepThreads.includes(thread)).length;
                    return elsewhere > 0 ? (
                      <p className="rv-sub" data-ev="walk-threads-elsewhere">
                        {words.findingsElsewhere(elsewhere)}
                      </p>
                    ) : null;
                  })()
                )}
              </Collapsible>
              <NotesHere notes={state.notes} location={focus} stepId={current?.step.id ?? null} words={words} onOpen={goAway} />
            </>
          )}
        </aside>
  );
  const quoteOfferView = (
    quoteOffer !== null && quote !== null && (
        <div
          className={quoteOffer.menu ? 'rv-explain-menu' : 'rv-explain-offer'}
          data-ev="walk-quote-offer"
          role={quoteOffer.menu ? 'menu' : undefined}
          style={{
            left: Math.min(quoteOffer.x, window.innerWidth - 220),
            top: Math.min(quoteOffer.y + 4, window.innerHeight - 80),
          }}
        >
          <button
            type="button"
            role={quoteOffer.menu ? 'menuitem' : undefined}
            data-ev="walk-explain-this"
            title="Explain exactly what is selected (Ctrl+Shift+E)"
            // Not a focus change: the selection stays as it is.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              explainQuote();
            }}
          >
            Explain this
          </button>
          {/* DSP-175: Ask beside Explain this, as in the diff: the question opens with the selection quoted, and nothing is sent. */}
          {(
            <button
              type="button"
              role={quoteOffer.menu ? 'menuitem' : undefined}
              data-ev="walk-ask-about-this"
              title="Write your own question about exactly what is selected; nothing is sent until you send it"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                askAboutQuote();
              }}
            >
              {quoteOffer.menu ? 'Ask about this…' : 'Ask…'}
            </button>
          )}
        </div>
    )
  );
  const peekHint = usePeekHint(viewRoot, describeSymbol);
  const rootHandlers = {
    ...peekHint.handlers,
    onMouseUp: (event: ReactMouseEvent<HTMLDivElement>): void => {
      if (event.button === 0 && !(event.target as Element).closest('[data-ev="walk-quote-offer"]')) {
        // After the browser has settled the selection for this release.
        setTimeout(() => takeSelection(null), 0);
      }
    },
    onKeyUp: (event: ReactKeyboardEvent<HTMLDivElement>): void => {
      if (event.shiftKey && !event.ctrlKey) {
        takeSelection(null);
      }
    },
    onContextMenu: (event: ReactMouseEvent<HTMLDivElement>): void => {
      const at = { x: event.clientX, y: event.clientY };
      const selected = viewRoot.current?.ownerDocument.getSelection();
      if (selected?.isCollapsed === false) {
        if (takeSelection(at) !== null) {
          event.preventDefault();
        }
        return;
      }
      if (peekFromPoint(at)) {
        event.preventDefault();
        return;
      }
      if (takeSelection(at) !== null) {
        event.preventDefault();
      }
    },
  };
  if (PANEL_MODE) {
    return (
      <PairKeyContext.Provider value={pair?.key ?? null}>
      <ReferenceLinksContext.Provider value={referenceLinks}>
      <ThreadContext.Provider value={threadActions}>
      <DiscussionActivity.Provider value={discussionActivity}>
        <div className="rv rv-panel-only" ref={viewRoot} {...rootHandlers}>
          {quoteOfferView}
          {definitionPickView}
          <div className="rv-right-dock rv-panel-slot" ref={dockSlot} />
          {createPortal(rightPanel, panelHost)}
        </div>
      </DiscussionActivity.Provider>
      </ThreadContext.Provider>
      </ReferenceLinksContext.Provider>
      </PairKeyContext.Provider>
    );
  }

  return (
    <PairKeyContext.Provider value={pair?.key ?? null}>
      <ReferenceLinksContext.Provider value={referenceLinks}>
      <ThreadContext.Provider value={threadActions}>
    <DiscussionActivity.Provider value={discussionActivity}>
    <div className="rv" ref={viewRoot} {...rootHandlers}    >
      {quoteOfferView}
      {definitionPickView}
      {peekHint.view}
      <Header
        bundle={bundle}
        history={state.previousDefinitionHashes.length}
        words={words}
        lang={lang}
        onLang={onLang}
        prefsProblem={prefsProblem}
        save={save}
        saving={saving}
        coverage={coverage}
        onChoose={pair === null ? onChoose : null}
        onDiscussion={() => showPanel(true)}
        discussionShown={panelState?.visible === true}
        pairWalks={pairWalks}
        onOpenWalk={(definitionPath) => {
          if (pair !== null && pairBridge !== undefined) {
            void pairBridge.openWalk(pair.key, definitionPath).then((answer) => setDiffNote(answer.ok ? '' : answer.note));
          }
        }}
      />
      {noticeOpen && bundle.stateNotice !== null && (
        <div className="rv-notice" role="status">
          <span>
            {bundle.stateNotice.kind === 'unusable'
              ? words.notices.unusable(bundle.stateNotice.keptAs)
              : words.notices.definitionChanged(bundle.stateNotice.carriedStepMarks, bundle.stateNotice.movedStepMarks)}
          </span>
          <button type="button" onClick={() => setNoticeOpen(false)}>
            {words.notices.dismiss}
          </button>
        </div>
      )}
      <div
        className={`${tab === 'coverage' || tab === 'notes' ? 'rv-body rv-body-wide' : 'rv-body'}${dockedHere ? '' : ' rv-body-detached'}`}
        style={{ '--rv-right-width': `${String(liveWidth)}px`, '--rv-left-width': `${String(liveNavWidth)}px` } as CSSProperties}
      >
        <nav className="rv-left">
          <div className="rv-tabs" role="tablist">
            {(['walks', 'coverage', 'notes', 'search'] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={tab === key ? 'rv-tab rv-tab-on' : 'rv-tab'}
                onClick={() => setTab(key)}
              >
                {words.tabs[key]}
              </button>
            ))}
          </div>
          <div className="rv-left-body">
            {tab === 'walks' && (
              <div className="rv-walks-tab">
                {(pick(bundle.definition.overview, lang) !== '' || pick(bundle.definition.overviewSummary, lang) !== '') && (
                  <Collapsible title={words.overviewTitle} defaultOpen={state.shownSteps[bundle.definition.walks[0]?.steps[0]?.id ?? ''] === undefined} ev="walk-about">
                    <Overview summary={pick(bundle.definition.overviewSummary, lang)} full={pick(bundle.definition.overview, lang)} words={words} />
                  </Collapsible>
                )}
                <h2 className="rv-walks-heading" data-ev="walks-heading">
                  {words.walksHeading(walkKinds.walks, walkKinds.readings)}
                </h2>
                <WalkList
                  bundle={bundle}
                  state={state}
                  words={words}
                  lang={lang}
                  onStep={(stepId) => {
                    goToStep(stepId);
                    setNavRequest((count) => count + 1);
                  }}
                  onToggle={toggleWalk}
                />
                <OutsidePointer remaining={remaining} words={words} onShow={() => setTab('coverage')} />
                <WorthChecking
                  checks={bundle.definition.checks}
                  attention={pick(bundle.definition.attention, lang)}
                  offer={checksOffer}
                  open={openCheck?.id ?? null}
                  words={words}
                  lang={lang}
                  threadOf={checkThreadOf}
                  replies={(thread) => replyCountOf(thread, threadExchanges.get(thread.id) ?? [])}
                  onOpen={openPoint}
                />
                <Collapsible title={words.tree.title} defaultOpen={false} ev="walk-files">
                <FileTree
                  paths={treePaths}
                  changed={changedFiles}
                  current={focus?.path ?? null}
                  words={words}
                  onOpen={(path) => {
                    const file = changedFiles.get(path);
                    const hunk = file?.hunks[0];
                    // A file without changes opens whole: there is no change to centre on.
                    if (hunk === undefined) {
                      goAway({ path, side: file?.status === 'deleted' ? 'base' : 'target', start: 1, end: 1 }, 'file');
                    } else {
                      goAway(hunkLocation(hunk));
                    }
                  }}
                />
                </Collapsible>
              </div>
            )}
            {tab === 'coverage' && (
              <>
                <RemainingChanges
                  remaining={remaining}
                  words={words}
                  lang={lang}
                  onOutside={(entry) => goAway({ path: entry.path, side: entry.side, start: entry.start, end: entry.end })}
                  onPlace={(stepId, placeIndex) => {
                    goToStep(stepId, placeIndex);
                    setNavRequest((count) => count + 1);
                  }}
                />
                <CoverageTable coverage={lineCounts} findings={coverage.openFindings} questions={coverage.openQuestions} words={words} onOpen={(hunk) => goAway(hunkLocation(hunk))} />
              </>
            )}
            {tab === 'notes' && (
              <NotesList state={shownState} bundle={bundle} words={words} lang={lang} onOpen={goAway} onStatus={setNoteStatus} />
            )}
            {tab === 'search' && bridge !== undefined && <Browse bridge={bridge} words={words} onOpen={goAway} />}
          </div>
        </nav>

        <div
          className="rv-divider"
          role="separator"
          aria-orientation="vertical"
          aria-label={words.navigationWidth}
          aria-valuenow={liveNavWidth}
          aria-valuemin={NAVIGATION_WIDTH.min}
          aria-valuemax={NAVIGATION_WIDTH.max}
          tabIndex={0}
          data-ev="walk-nav-divider"
          onPointerDown={(event) => {
            navDrag.current = { x: event.clientX, width: liveNavWidth };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (navDrag.current !== null) {
              setLiveNavWidth(clampNav(navDrag.current.width + event.clientX - navDrag.current.x));
            }
          }}
          onPointerUp={(event) => {
            if (navDrag.current !== null) {
              const next = clampNav(navDrag.current.width + event.clientX - navDrag.current.x);
              navDrag.current = null;
              onNavigationWidth(next);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              onNavigationWidth(clampNav(liveNavWidth + (event.key === 'ArrowRight' ? 40 : -40)));
            }
          }}
        />

        <main className="rv-code">
          {peekBackHere !== null && current !== null && (
            <div className="rv-peek-back" data-ev="peek-back" role="status">
              <span className="rv-peek-back-text">
                Showing {peekBackHere.to}, opened from {peekBackHere.from}.
              </span>
              <button
                type="button"
                className="rv-peek-back-button"
                data-ev="peek-back-button"
                onClick={() => {
                  setPeekBack((stack) => stack.slice(0, -1));
                  goToStep(peekBackHere.stepId, peekBackHere.refIndex);
                  setNavRequest((count) => count + 1);
                }}
              >
                ← Back to {peekBackHere.stepId}
                {(() => {
                  const step = findStep(bundle, peekBackHere.stepId);
                  return step === null ? '' : ` "${pick(step.step.title, lang)}"`;
                })()}
              </button>
              <button type="button" className="rv-quiet-link rv-peek-back-dismiss" data-ev="peek-back-dismiss" title="Stay here and forget the way back" onClick={() => setPeekBack([])}>
                ×
              </button>
            </div>
          )}
          {away !== null && (
            <AwayBar
              away={away}
              sha={away.side === 'base' ? bundle.base.sha : bundle.target.sha}
              back={(() => {
                const back = cameFrom.current.at(-1);
                return back?.away != null ? `${fileName(back.away.path)}:${rangeText(back.away)} (${back.away.side === 'base' ? 'From' : 'To'})` : current === null ? null : (back?.stepId ?? current.step.id);
              })()}
              onBack={goBack}
            />
          )}
          {current !== null && activeStation >= 0 && (
            // Kept while a location is open, hidden, so the walk is where it was on the way back.
            <div className="rv-walk-stage" hidden={away !== null} ref={stage}>
              <WalkNavBar
                stations={stations}
                active={activeStation}
                stepId={current.step.id}
                placeIndex={activeStopIndex}
                placeCount={stepStops.length}
                place={place}
                canBack={activeWalkStop > 0 || bundle.definition.walks.indexOf(current.walk) > 0}
                canForward={
                  activeWalkStop >= 0 && activeWalkStop < walkStops.length - 1 ||
                  bundle.definition.walks.indexOf(current.walk) < bundle.definition.walks.length - 1
                }
                onMove={moveStation}
                level={level}
                onLevel={setLevel}
                view={view}
                onView={setView}
                wrap={place === null ? false : wrapsLines(state.ui, place.focus.path)}
                onWrap={(on) => {
                  if (place !== null) {
                    setWrap(place.focus.path, on);
                  }
                }}
                maxChars={paneMaxChars}
                onMaxChars={setPaneMaxChars}
                words={words}
                lang={lang}
              />
              {placeProblem !== null && <div className="rv-error rv-problem">{words.view.invalidReference(placeProblem)}</div>}
              <WalkTimeline
                key={current.walk.id}
                walk={current.walk}
                entry={entryDirection.current}
                selection={selection}
                onSelect={setSelection}
                stations={stations}
                active={activeStation}
                onActivate={(index) => {
                  const target = stations[index];
                  if (target !== undefined) {
                    goToStep(target.stepId, target.placeIndex);
                  }
                }}
                diffFiles={bundle.files}
                files={files}
                level={level}
                view={view}
                wrapProse={wrapProse}
                wrapCode={wrapCode}
                maxChars={paneMaxChars}
                words={words}
                lang={lang}
                onOpenLocation={goAway}
                navRequest={navRequest}
                revision={focusRevision}
                activeStopFoci={((): readonly CodeLocation[] => {
                  if (activeStop === null) {
                    return [];
                  }
                  return activeStop.placeIndexes.map((index) => current.step.places[index]?.focus).filter((focus): focus is Place['focus'] => focus !== undefined);
                })()}
              />
            </div>
          )}
          {(away !== null || current === null || activeStation < 0) && (focus === null ? (
            <div className="rv-empty" />
          ) : (
            <CodePane
              key={`${focus.path}:${focus.side}:${String(focus.start)}:${String(focus.end)}`}
              focus={focus}
              contexts={contexts}
              diffFile={diffFile}
              files={files}
              view={view}
              onView={setView}
              scope={scope}
              onScope={setScope}
              wrap={wrapsLines(state.ui, focus.path)}
              onWrap={(on) => setWrap(focus.path, on)}
              selection={selection}
              onSelect={setSelection}
              problem={placeProblem}
              words={words}
              referenceMark={away !== null}
              exact={away !== null ? (decisionPlaces[0]?.exact ?? null) : null}
              memory={paneMemory.current.get(`${focus.path}:${focus.side}:${String(focus.start)}:${String(focus.end)}`) ?? null}
              onLeave={(memory) => paneMemory.current.set(`${focus.path}:${focus.side}:${String(focus.start)}:${String(focus.end)}`, memory)}
            />
          ))}
        </main>

        {dockedHere && (
        <div
          className="rv-divider"
          role="separator"
          aria-orientation="vertical"
          aria-label="Width of the explanation"
          aria-valuenow={liveWidth}
          aria-valuemin={EXPLANATION_WIDTH.min}
          aria-valuemax={EXPLANATION_WIDTH.max}
          tabIndex={0}
          data-ev="walk-divider"
          onPointerDown={(event) => {
            drag.current = { x: event.clientX, width: liveWidth };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (drag.current !== null) {
              setLiveWidth(clampWidth(drag.current.width + drag.current.x - event.clientX));
            }
          }}
          onPointerUp={(event) => {
            if (drag.current !== null) {
              const next = clampWidth(drag.current.width + drag.current.x - event.clientX);
              drag.current = null;
              onExplanationWidth(next);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              onExplanationWidth(clampWidth(liveWidth + (event.key === 'ArrowLeft' ? 40 : -40)));
            }
          }}
        />
        )}
        {/* Room for the review's panel while it is docked in this window; the panel is drawn over it. */}
        <div className="rv-right-dock rv-panel-room" ref={roomRef} data-ev="panel-room" hidden={!dockedHere}>
          {panelHere && <div className="rv-right-dock rv-panel-slot" ref={dockSlot} />}
        </div>
        {panelHere && createPortal(rightPanel, panelHost)}

      </div>
    </div>
    </DiscussionActivity.Provider>
    </ThreadContext.Provider>
      </ReferenceLinksContext.Provider>
      </PairKeyContext.Provider>
  );
}

/**
 * A few sentences first, with what is worth checking right under them; the background
 * opens on request. *Show more* is offered only when there is more to show: in Niclas's
 * trial a generated walk's summary and full text were the same text, so pressing it
 * changed nothing (the preparation wrote one overview into both fields).
 */
function Overview({ summary, full, words }: { readonly summary: string; readonly full: string; readonly words: ReviewWords }): JSX.Element {
  const [more, setMore] = useState(false);
  const first = summary === '' ? full : summary;
  const extra = summary !== '' && full.trim() !== '' && full.trim() !== summary.trim();
  return (
    <div className="rv-explanation rv-overview" data-ev="walk-overview">
      <Markdown text={more && extra ? full : first} />
      {extra && (
        <button type="button" className="rv-link rv-more-link" data-ev="walk-overview-more" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? words.showLess : words.showMore}
        </button>
      )}
    </div>
  );
}

const CHECK_WORD: Record<CheckKind, { readonly sv: string; readonly en: string }> = {
  question: { sv: 'Fråga', en: 'Question' },
  uncertainty: { sv: 'Osäkert', en: 'Uncertain' },
  finding: { sv: 'Fynd', en: 'Finding' },
};

/**
 * What is worth checking, after the walks (30 October 2026): a short title per point and at
 * most a sentence more. Opening one shows its reasoning at the code. A review prepared before
 * has only its text, shown as written: no links are made up for it.
 */
function WorthChecking({
  checks,
  attention,
  offer,
  open,
  words,
  lang,
  threadOf,
  replies,
  onOpen,
}: {
  readonly checks: readonly CheckPoint[];
  readonly attention: string;
  /** Asking for the points, while there are none (30 October 2026). */
  readonly offer: ReactNode;
  readonly open: string | null;
  readonly words: ReviewWords;
  readonly lang: Lang;
  /** DSP-175: the review thread a point is, when the walk is tied to its revision pair. */
  readonly threadOf: (check: CheckPoint) => ReviewThread | null;
  readonly replies: (thread: ReviewThread) => number;
  readonly onOpen: (check: CheckPoint) => void;
}): JSX.Element | null {
  if (checks.length === 0 && attention.trim() === '' && offer === null) {
    return null;
  }
  // A point that is the same thread as one listed before it is not listed twice.
  const seen = new Set<string>();
  const listed = checks.filter((check) => {
    const id = threadOf(check)?.id;
    if (id === undefined) {
      return true;
    }
    if (seen.has(id)) {
      return false;
    }
    seen.add(id);
    return true;
  });
  return (
    <section className="rv-checks" data-ev="walk-attention">
      <h2 className="rv-walks-heading">{words.attentionTitle}</h2>
      {checks.length === 0 ? (
        <>
          {attention.trim() !== '' && (
            <div className="rv-explanation">
              <Markdown text={attention} />
            </div>
          )}
          {offer}
        </>
      ) : (
        <ul className="rv-check-list">
          {listed.map((check) => {
            const thread = threadOf(check);
            const count = thread === null ? 0 : replies(thread);
            return (
            <li key={check.id} {...(thread === null ? {} : { 'data-thread-id': thread.id, 'data-thread-status': thread.status })}>
              <button
                type="button"
                className={`${check.id === open ? 'rv-check-item rv-check-on' : 'rv-check-item'}${thread === null ? '' : ` rv-thread-${thread.status}`}`}
                data-ev={`check-${check.id}`}
                aria-current={check.id === open ? 'true' : undefined}
                onClick={() => onOpen(check)}
              >
                {thread !== null && (
                  // DSP-175: the point as the review thread it is: its status, kind and replies.
                  <span className="rv-check-thread" data-ev="check-thread-line">
                    <span className={`rv-thread-status rv-thread-status-${thread.status}`} data-ev="check-thread-status">
                      <span aria-hidden="true">{STATUS_MARK[thread.status]}</span> {STATUS_WORDS[thread.status]}
                    </span>{' '}
                    <span className="rv-thread-kind">{KIND_WORDS[thread.kind]}</span>{' '}
                    <span className="rv-sub" data-ev="check-thread-replies">
                      {count === 0 ? 'no replies' : `${String(count)} ${count === 1 ? 'reply' : 'replies'}`}
                    </span>
                  </span>
                )}
                <span className="rv-check-head">
                  {thread === null && <span className={`rv-check-kind rv-check-kind-${check.kind}`}>{CHECK_WORD[check.kind][lang]}</span>}
                  <span className="rv-check-title">
                    <Inline text={pick(check.title, lang)} />
                  </span>
                </span>
                {pick(check.detail, lang) !== '' && (
                  <span className="rv-check-detail">
                    <Inline text={pick(check.detail, lang)} />
                  </span>
                )}
              </button>
            </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * An open point worth checking, above the step it goes to: why it is worth checking, its
 * places as links, and the way back. Tell me more, Explain more simply and the person's own
 * questions are asked with the point, its code and what was answered before. None of it
 * decides anything: lines are marked, and findings resolved, only where that is done.
 */
function CheckPanel({
  check,
  thread,
  inTour,
  exchanges,
  error,
  backLabel,
  lang,
  onBack,
  onShow,
  onDeepen,
  onAsk,
}: {
  readonly check: CheckPoint;
  /** DSP-175: the review thread the point is, with its recommendation and decisions; `null` when the walk has none. */
  readonly thread: ReviewThread | null;
  /** Shown on its own tour, whose step already holds the reasoning. */
  readonly inTour: boolean;
  readonly exchanges: readonly Deepening[];
  readonly error: string | null;
  readonly backLabel: string | null;
  readonly lang: Lang;
  readonly onBack: () => void;
  readonly onShow: (location: CodeLocation) => void;
  readonly onDeepen: (request: DeepenRequest) => void;
  readonly onAsk: (question: string) => Promise<string | null>;
}): JSX.Element {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const waiting = exchanges.some((entry) => entry.question.status === 'sending' || entry.answer?.status === 'streaming');
  return (
    <section className="rv-check-panel" data-ev="check-panel" data-check={check.id}>
      <div className="rv-check-panel-top">
        <span className={`rv-check-kind rv-check-kind-${check.kind}`}>{CHECK_WORD[check.kind][lang]}</span>
        {backLabel !== null && (
          <button type="button" className="rv-link" data-ev="check-back" onClick={onBack}>
            ← {backLabel}
          </button>
        )}
      </div>
      <h2 className="rv-check-panel-title">
        <Inline text={pick(check.title, lang)} />
      </h2>
      {!inTour && pick(check.reasoning, lang) !== '' && (
        <div className="rv-explanation" data-ev="check-reasoning" data-quote-source="explanation">
          <Markdown text={pick(check.reasoning, lang)} />
        </div>
      )}
      {check.places.length > 0 && (
        <div className="rv-answer-refs" data-ev="check-places">
          <span className="rv-sub">{lang === 'sv' ? 'Koden det gäller:' : 'The code it is about:'}</span>
          <ul>
            {check.places.map((ref) => (
              <li key={ref.id}>
                <button type="button" className="rv-pair-link" data-ev="check-place" onClick={() => onShow(asLocation(ref))}>
                  {ref.note === undefined ? `${ref.path}:${rangeText(ref)}` : pick(ref.note, lang)}
                </button>{' '}
                <span className="rv-sub">
                  {ref.path}:{rangeText(ref)} ({ref.side === 'base' ? 'From' : 'To'})
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {thread !== null && (
        <div className="rv-check-thread-card" data-ev="check-thread">
          <ThreadCard thread={thread} defaultOpen />
        </div>
      )}
      <div className="rv-deepen-actions">
        <button type="button" data-ev="check-tell-more" disabled={waiting} onClick={() => onDeepen({ action: 'more' })}>
          Tell me more
        </button>
        <button type="button" data-ev="check-explain-simpler" disabled={waiting} onClick={() => onDeepen({ action: 'simpler' })}>
          Explain more simply
        </button>
      </div>
      {exchanges.map((entry, index) => {
        const status = entry.answer?.status ?? entry.question.status;
        return (
          <details key={entry.question.id} className="rv-deepening" open={index === exchanges.length - 1} data-ev="check-exchange" data-state={status}>
            <summary>
              {entry.question.deepen === undefined ? `“${entry.question.text.slice(0, 70)}”` : DEEPEN_WORD[entry.question.deepen.action]}
              {(status === 'sending' || status === 'streaming') && <span className="rv-sub"> · answering…</span>}
              {(status === 'failed' || status === 'unknown' || status === 'cancelled') && <span className="rv-sub"> · {status}</span>}
            </summary>
            {entry.answer !== null && entry.answer.text !== '' ? (
              <div data-quote-origin={`the answer to “${(entry.question.deepen?.text ?? entry.question.text).replace(/\s+/g, ' ').slice(0, 80)}”`} data-quote-message={entry.question.id}>
                <DiscussionAnswer answer={entry.answer} onShow={onShow} />
              </div>
            ) : (
              <PendingLine questionId={entry.question.id} pending={status === 'sending' || status === 'streaming' || status === 'sent'} />
            )}
          </details>
        );
      })}
      {(error ?? problem) !== null && <p className="rv-error">{error ?? problem}</p>}
      <div className="rv-check-ask">
        <textarea
          data-ev="check-question-text"
          rows={2}
          value={text}
          placeholder={lang === 'sv' ? 'Fråga om den här punkten…' : 'Ask about this point…'}
          onChange={(event) => setText(event.target.value)}
        />
        <button
          type="button"
          data-ev="check-ask"
          disabled={waiting || text.trim() === ''}
          onClick={() => {
            void onAsk(text.trim()).then((failure) => {
              setProblem(failure);
              if (failure === null) {
                setText('');
              }
            });
          }}
        >
          {lang === 'sv' ? 'Fråga' : 'Ask'}
        </button>
      </div>
    </section>
  );
}

function Collapsible({
  title,
  defaultOpen,
  children,
  ev,
}: {
  readonly title: string;
  readonly defaultOpen: boolean;
  readonly children: ReactNode;
  readonly ev?: string;
}): JSX.Element {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rv-collapsible">
      <button type="button" className="rv-collapsible-head" aria-expanded={open} {...(ev === undefined ? {} : { 'data-ev': ev })} onClick={() => setOpen(!open)}>
        <span className="rv-chevron">{open ? '▾' : '▸'}</span> {title}
      </button>
      {open && <div className="rv-collapsible-body">{children}</div>}
    </section>
  );
}

// --- Header -----------------------------------------------------------------------

function Header({
  bundle,
  history,
  words,
  lang,
  onLang,
  prefsProblem,
  save,
  saving,
  coverage,
  onChoose,
  pairWalks,
  onOpenWalk,
  onDiscussion,
  discussionShown,
}: {
  /** Show the review's panel, Step and Discussion (30 October 2026). */
  readonly onDiscussion: () => void;
  readonly discussionShown: boolean;
  readonly bundle: ReviewBundle;
  readonly history: number;
  readonly words: ReviewWords;
  readonly lang: Lang;
  readonly onLang: (lang: Lang) => void;
  readonly prefsProblem: PrefsProblem | null;
  readonly save: { at: string; error?: string } | null;
  readonly saving: boolean;
  readonly coverage: CoverageSummary;
  /** The file chooser, for a walk window not tied to a review's pair; `null` over a pair. */
  readonly onChoose: (() => void) | null;
  /** The walk definitions over the same pair, when there are several to choose between. */
  readonly pairWalks: readonly PairWalk[];
  readonly onOpenWalk: (definitionPath: string) => void;
}): JSX.Element {
  // No Details panel (Niclas's decision of 30 October 2026): the identity above says what the
  // review is about; hashes, paths and how the walks were made stay in the record.
  void history;
  return (
    <header className="rv-header">
      <div className="rv-header-title">
        <h1>
          <Inline text={pick(bundle.definition.title, lang)} />
        </h1>
        {/* Which repository and revisions, always in view: a review window left open
            while the chat moves on still says what it is about. */}
        <span className="rv-identity" data-ev="review-identity" title={`${bundle.repository}\n${bundle.base.sha} → ${bundle.target.sha}`}>
          {reviewIdentityLabel(bundle.repository, bundle.base.sha, bundle.target.sha)}
        </span>
      </div>
      <div className="rv-header-side">
        {pairWalks.length > 1 && (
          <label className="rv-lang">
            {words.preparedWalks}{' '}
            <select
              data-ev="walk-definition"
              value={pairWalks.find((walk) => walk.definitionPath.toLowerCase() === bundle.definitionPath.toLowerCase())?.definitionPath ?? ''}
              onChange={(event) => onOpenWalk(event.target.value)}
            >
              {pairWalks.map((walk) => (
                <option key={walk.definitionPath} value={walk.definitionPath}>
                  {walk.note === '' ? walk.title : `${walk.title} · ${walk.note}`}
                </option>
              ))}
            </select>
          </label>
        )}
        {coverage.openFindings > 0 && <span className="rv-findings">{words.openFindings(coverage.openFindings)}</span>}
        <span className={save?.error !== undefined ? 'rv-error rv-save' : 'rv-sub rv-save'} role="status">
          {save?.error !== undefined ? words.notSaved(save.error) : saving ? words.saving : save === null ? '' : words.saved}
        </span>
        <label className="rv-lang">
          {words.language}{' '}
          <select data-ev="review-language" value={lang} onChange={(event) => onLang(event.target.value as Lang)}>
            <option value="sv">Svenska</option>
            <option value="en">English</option>
          </select>
        </label>
        {/* Hidden or not open yet, it says so: this is the way back to what was discussed. */}
        <button
          type="button"
          className={discussionShown ? undefined : 'rv-show-discussion'}
          data-ev="walk-discussion"
          title="The review's discussion: Step and Discussion"
          onClick={onDiscussion}
        >
          {discussionShown ? 'Discussion' : 'Show discussion'}
        </button>
        {onChoose !== null && (
          <button type="button" onClick={onChoose}>
            {words.openAnother}
          </button>
        )}
      </div>
      {prefsProblem !== null && (
        <div className="rv-error rv-full" data-ev="view-preferences-problem">
          {prefsProblem === 'save' ? words.viewNotSaved : words.viewNotRead}
        </div>
      )}
    </header>
  );
}

// --- Left column ----------------------------------------------------------------------

function WalkList({
  bundle,
  state,
  words,
  lang,
  onStep,
  onToggle,
}: {
  readonly bundle: ReviewBundle;
  readonly state: ReviewState;
  readonly words: ReviewWords;
  readonly lang: Lang;
  readonly onStep: (stepId: string) => void;
  readonly onToggle: (walkId: string) => void;
}): JSX.Element {
  const open = new Set(state.ui.openWalks);
  return (
    <div className="rv-walks">
      {bundle.definition.walks.map((walk) => {
        const isOpen = open.has(walk.id);
        const opened = walk.steps.filter((step) => state.shownSteps[step.id] !== undefined).length;
        const containsCurrent = walk.steps.some((step) => step.id === state.position.stepId);
        return (
          <section key={walk.id} className={containsCurrent ? 'rv-walk rv-walk-current' : 'rv-walk'}>
            <button type="button" className="rv-walk-head" aria-expanded={isOpen} data-ev={`walk-head-${walk.id}`} onClick={() => onToggle(walk.id)}>
              <span className="rv-chevron">{isOpen ? '▾' : '▸'}</span>
              <span className="rv-walk-name">
                <Inline text={pick(walk.title, lang)} />
              </span>
              <span className="rv-walk-meta">
                <span className="rv-step-id">{walk.id}</span>
                {walk.kind === 'reading' && <span className="rv-kind-tag">{words.readingTag}</span>}
                <span className="rv-sub rv-walk-count">{words.walkProgress(opened, walk.steps.length)}</span>
              </span>
            </button>
            {pick(walk.purpose, lang) !== '' && (
              <p className={isOpen ? 'rv-walk-purpose' : 'rv-walk-purpose rv-walk-purpose-short'} title={pick(walk.purpose, lang).replace(/`/g, '')}>
                <Inline text={pick(walk.purpose, lang)} />
              </p>
            )}
            {isOpen && (
              <ol className="rv-steps">
                {walk.steps.map((step) => {
                  const active = state.position.stepId === step.id;
                  return (
                    <li key={step.id}>
                      <button
                        type="button"
                        className={active ? 'rv-step rv-step-on' : 'rv-step'}
                        aria-current={active ? 'step' : undefined}
                        data-ev={`walk-step-${step.id}`}
                        onClick={() => onStep(step.id)}
                      >
                        <span className="rv-step-id">{step.id}</span>
                        <span className="rv-step-title">
                          <Inline text={pick(step.title, lang)} />
                        </span>
                        {state.walkedSteps[step.id] !== undefined && <span className="rv-mark-walked">✓</span>}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * The coverage, line by line (DSP-207), from the same count as What is left (`lineCoverage`). Every
 * changed line counts once in the total. Being in a walk (a walk place marks it) and having a decision
 * (the person's, or an agent's assessment the person accepted) are separate facts, each counted in
 * lines; a hunk partly in a walk or partly decided shows exactly its own lines, never the whole hunk.
 * Reading progress (steps opened or marked walked through) is the walks' own and is not counted here.
 */
function CoverageTable({
  coverage,
  findings,
  questions,
  words,
  onOpen,
}: {
  readonly coverage: LineCoverage;
  readonly findings: number;
  readonly questions: number;
  readonly words: ReviewWords;
  readonly onOpen: (hunk: DiffHunk) => void;
}): JSX.Element {
  const [onlyOutside, setOnlyOutside] = useState(false);
  const outside = coverage.hunks.filter((entry) => entry.inWalk < entry.lines);
  const rows = onlyOutside ? outside : coverage.hunks;
  const c = words.coverage;
  return (
    <div className="rv-coverage" data-ev="coverage-table">
      <p className="rv-legend">{c.intro(coverage.total)}</p>
      <table
        className="rv-totals"
        data-ev="coverage-totals"
        data-total={coverage.total}
        data-in-walk={coverage.inWalk}
        data-decided={coverage.decided}
        data-undecided={coverage.undecided}
      >
        <tbody>
          <tr><th>{c.inWalk}</th><td>{c.ofLines(coverage.inWalk, coverage.total)}</td></tr>
          <tr><th>{c.inNoWalk}</th><td>{c.ofLines(coverage.total - coverage.inWalk, coverage.total)}</td></tr>
          <tr><th>{c.decided}</th><td>{c.ofLines(coverage.decided, coverage.total)}</td></tr>
          <tr className="rv-totals-part"><th>{c.accepted}</th><td>{c.lines(coverage.accepted)}</td></tr>
          <tr className="rv-totals-part"><th>{c.agentAccepted}</th><td>{c.lines(coverage.agentAccepted)}</td></tr>
          <tr className="rv-totals-part"><th>{c.exempted}</th><td>{c.lines(coverage.exempted)}</td></tr>
          <tr><th>{c.remaining}</th><td>{c.ofLines(coverage.undecided, coverage.total)}</td></tr>
          <tr><th>{c.open}</th><td>{findings} / {questions}</td></tr>
        </tbody>
      </table>
      <p className="rv-sub">{c.note}</p>
      <label className="rv-check">
        <input type="checkbox" checked={onlyOutside} onChange={(event) => setOnlyOutside(event.target.checked)} />{' '}
        {c.onlyOutside(outside.length)}
      </label>
      <table className="rv-hunks">
        <thead>
          <tr>
            <th>{c.change}</th>
            <th>±</th>
            <th>{c.inWalk}</th>
            <th>{c.decided}</th>
            <th>{c.remaining}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((entry) => (
            <tr
              key={entry.hunk.id}
              className="rv-hunk-row"
              data-ev="coverage-hunk"
              data-path={entry.hunk.path}
              data-lines={entry.lines}
              data-in-walk={entry.inWalk}
              data-decided={entry.lines - entry.undecided}
              data-undecided={entry.undecided}
              onClick={() => onOpen(entry.hunk)}
            >
              <td>
                <span className="rv-path">{fileName(entry.hunk.path)}</span>{' '}
                <span className="rv-sub">
                  {entry.hunk.targetCount > 0
                    ? rangeText({ start: entry.hunk.targetStart, end: entry.hunk.targetStart + entry.hunk.targetCount - 1 })
                    : `−${String(entry.hunk.baseStart)}`}
                </span>
              </td>
              <td>{entry.lines}</td>
              <td>{c.ofLines(entry.inWalk, entry.lines)}</td>
              <td>{c.ofLines(entry.lines - entry.undecided, entry.lines)}</td>
              <td>{entry.undecided}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NotesList({
  state,
  bundle,
  words,
  lang,
  onOpen,
  onStatus,
}: {
  readonly state: ReviewState;
  readonly bundle: ReviewBundle;
  readonly words: ReviewWords;
  readonly lang: Lang;
  readonly onOpen: (location: CodeLocation) => void;
  readonly onStatus: (id: string, status: 'open' | 'resolved', resolution: string) => void;
}): JSX.Element {
  const hunkById = new Map(bundle.files.flatMap((file) => file.hunks.map((hunk) => [hunk.id, hunk] as const)));
  return (
    <div className="rv-notes">
      <h2>{words.notesTab.notesTitle}</h2>
      {state.notes.length === 0 && <p className="rv-sub">{words.notesTab.none}</p>}
      {state.notes.map((note) => (
        <NoteItem key={note.id} note={note} words={words} lang={lang} onOpen={onOpen} onStatus={onStatus} />
      ))}
      <h2>{words.notesTab.historyTitle}</h2>
      {state.decisions.length === 0 && <p className="rv-sub">{words.notesTab.noDecisions}</p>}
      <ol className="rv-history">
        {state.decisions.map((decision) => {
          const scope =
            decision.scope.kind === 'hunk'
              ? (() => {
                  const hunk = hunkById.get(decision.scope.hunkId);
                  return hunk === undefined ? decision.scope.path : hunkWhere(hunk, words);
                })()
              : decision.scope.kind === 'lines'
                ? linesWhere(scopeLocations(decision.scope, hunkById), words)
                : decision.scope.path;
          return (
            <li key={decision.id}>
              <strong>
                {decision.outcome === 'withdrawn'
                  ? words.decisions.withdraw
                  : decision.outcome === 'accepted'
                    ? words.decisions.accepted
                    : words.decisions.exempted}
              </strong>{' '}
              · {scope} · {timeOf(decision.at, lang)}
              {decision.reason !== '' && <div className="rv-sub">{decision.reason}</div>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function NoteItem({
  note,
  words,
  lang,
  onOpen,
  onStatus,
}: {
  readonly note: ReviewNote;
  readonly words: ReviewWords;
  readonly lang: Lang;
  readonly onOpen: (location: CodeLocation) => void;
  readonly onStatus: (id: string, status: 'open' | 'resolved', resolution: string) => void;
}): JSX.Element {
  const [resolution, setResolution] = useState(note.resolution);
  return (
    <div className={`rv-note rv-note-${note.kind} rv-note-${note.status}`}>
      <div>
        <strong>{note.kind === 'finding' ? words.note.finding : words.note.question}</strong> ·{' '}
        {note.status === 'open' ? words.note.open : words.note.resolved}
        <span className="rv-sub">
          {' '}
          · {timeOf(note.createdAt, lang)}
          {note.stepId !== null ? ` · ${words.note.duringStep(note.stepId)}` : ''}
        </span>
      </div>
      <div className="rv-note-text">{note.text}</div>
      {note.location !== null && (
        <button
          type="button"
          className="rv-link"
          onClick={() => {
            if (note.location !== null) {
              onOpen(note.location);
            }
          }}
        >
          {fileName(note.location.path)}:{rangeText(note.location)}
        </button>
      )}
      <div className="rv-note-actions">
        <input value={resolution} placeholder={words.note.resolution} onChange={(event) => setResolution(event.target.value)} />
        <button type="button" onClick={() => onStatus(note.id, note.status === 'open' ? 'resolved' : 'open', resolution)}>
          {note.status === 'open' ? words.note.markResolved : words.note.reopen}
        </button>
      </div>
    </div>
  );
}

function Browse({
  bridge,
  words,
  onOpen,
}: {
  readonly bridge: ReviewBridge;
  readonly words: ReviewWords;
  readonly onOpen: (location: CodeLocation) => void;
}): JSX.Element {
  const [side, setSide] = useState<RevisionSide>('target');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<{ hits: readonly ReviewSearchHit[]; truncated: boolean; error?: string } | null>(null);
  const [filter, setFilter] = useState('');
  const [all, setAll] = useState<readonly string[]>([]);
  useEffect(() => {
    void bridge.listFiles(side).then(setAll);
  }, [bridge, side]);
  const filtered = filter.trim() === '' ? [] : all.filter((entry) => entry.toLowerCase().includes(filter.toLowerCase())).slice(0, 200);
  return (
    <div className="rv-browse">
      <div className="rv-side-choice">
        {words.search.revision}:{' '}
        {(['target', 'base'] as const).map((value) => (
          <label key={value}>
            <input
              type="radio"
              checked={side === value}
              onChange={() => {
                setSide(value);
                setResult(null);
              }}
            />{' '}
            {words.side[value]}
          </label>
        ))}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void bridge.search(side, query).then(setResult);
        }}
      >
        <input value={query} placeholder={words.search.placeholder} onChange={(event) => setQuery(event.target.value)} />
        <button type="submit">{words.search.button}</button>
      </form>
      {result !== null && (
        <div className="rv-hits">
          {result.error !== undefined && <p className="rv-error">{result.error}</p>}
          <p className="rv-sub">{words.search.hits(result.hits.length, result.truncated)}</p>
          <ul>
            {result.hits.map((hit) => (
              <li key={`${hit.path}:${String(hit.line)}`}>
                <button type="button" className="rv-link" onClick={() => onOpen({ path: hit.path, side, start: hit.line, end: hit.line })}>
                  {hit.path}:{hit.line}
                </button>
                <code className="rv-hit-text">{hit.text.trim()}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      <input value={filter} placeholder={words.search.filter(all.length, words.side[side])} onChange={(event) => setFilter(event.target.value)} />
      <ul className="rv-all-files">
        {filtered.map((entry) => (
          <li key={entry}>
            <button type="button" className="rv-link" onClick={() => onOpen({ path: entry, side, start: 1, end: 1 })}>
              {entry}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// --- Right column ---------------------------------------------------------------------

/** The question a deepening of a point worth checking asks, or one away from the walk, in the review's language. */
function deepenQuestion(request: DeepenRequest, lang: Lang, check = false): string {
  if (check) {
    if (lang === 'sv') {
      return request.action === 'more'
        ? 'Berätta mer om den här punkten att granska: vad koden faktiskt gör här, och vad som avgör om det är ett problem.'
        : request.action === 'simpler'
          ? 'Förklara den här punkten enklare: färre begrepp på en gång och enklare ord, med samma namn och förbehåll; lägg inte till detaljer som inte behövs.'
          : `Förklara detta i sammanhanget av den här punkten: "${request.text ?? ''}"`;
    }
    return request.action === 'more'
      ? 'Tell me more about this point worth checking: what the code actually does here, and what decides whether it is a problem.'
      : request.action === 'simpler'
        ? 'Explain this point more simply: fewer concepts at once and plainer words, with the same names and caveats; add no detail that is not needed.'
        : `Explain this, in the context of this point: "${request.text ?? ''}"`;
  }
  if (lang === 'sv') {
    return request.action === 'more'
      ? 'Berätta mer om det här: mekanismen, hur koden hänger ihop och de detaljer som spelar roll.'
      : request.action === 'simpler'
        ? 'Förklara det här enklare.'
        : `Förklara detta: "${request.text ?? ''}"`;
  }
  return request.action === 'more'
    ? 'Tell me more about this: the mechanism, how the code connects, and the details that matter.'
    : request.action === 'simpler'
      ? 'Explain this more simply.'
      : `Explain this: "${request.text ?? ''}"`;
}

/** An exchange of the discussion: a question and its answer. */
interface Deepening {
  readonly question: DiscussionMessage;
  readonly answer: DiscussionMessage | null;
}

/**
 * DSP-184: the step's explanation in the profile chosen, from the step explanations' own store:
 * its history, what is shown, and what can be asked. Nothing here is a discussion entry.
 */
interface StepExplanationView {
  readonly profile: PublicProfile;
  /** The profile the walk's own explanations were written in; `null` for an older walk (Original). */
  readonly walkProfile: PresentationProfile | null;
  readonly history: ExplanationHistory;
  /** `WALK_TEXT` or an entry id. */
  readonly shown: string;
  readonly busy: { readonly entryId: string; readonly activity?: string } | null;
  readonly error: string | null;
  readonly onChoose: (profile: PublicProfile) => void;
  readonly onNavigate: (item: string) => void;
  readonly onPresent: () => void;
  readonly onMore: () => void;
  readonly onSimpler: () => void;
  readonly onExplainThis: (text: string) => void;
  readonly onRetry: () => void;
  readonly onStop: () => void;
  readonly onContinue: () => void;
}

/** A stored explanation, as the one answer component renders it (references in one place, for DSP-185). */
function asAnswer(entry: StepExplanation): DiscussionMessage {
  return {
    id: entry.id,
    role: 'answer',
    text: entry.text,
    at: entry.finishedAt ?? entry.at,
    subject: '',
    status: entry.status === 'sending' ? 'streaming' : entry.status,
    ...(entry.references === undefined ? {} : { references: entry.references }),
    ...(entry.contextReferences === undefined ? {} : { contextReferences: entry.contextReferences }),
    ...(entry.stepReferences === undefined ? {} : { stepReferences: entry.stepReferences }),
    // DSP-185: what DSpatch could not check is said in Step too, as text, never as a link.
    ...(entry.adjustments === undefined || entry.adjustments.length === 0 ? {} : { adjustments: entry.adjustments }),
    ...(entry.insufficient === true ? { insufficient: true } : {}),
  };
}

/** What an entry in the history is, in the window's words. */
function itemLabel(view: StepExplanationView, item: string, words: ReviewWords): string {
  const name = words.profiles.name[view.profile];
  if (item === WALK_TEXT) {
    const own = view.walkProfile !== null && isPublicProfile(view.walkProfile) ? words.profiles.name[view.walkProfile] : words.profiles.legacyName;
    return words.profiles.walkText(own);
  }
  const entry = view.history.entries.get(item);
  return entry === undefined ? name : words.profiles.action[entry.action](name);
}

/**
 * The step explanation's own bar (DSP-184): the profile chooser, labelled as the explanation's,
 * with a plain tooltip per option; where the shown explanation is in its history, with Back and
 * Forward; and what is happening to an explanation on its way or one that failed. The same in
 * every profile.
 */
function ExplanationBar({ view, stepId, words }: { readonly view: StepExplanationView; readonly stepId: string; readonly words: ReviewWords }): JSX.Element {
  const items = view.history.items;
  const at = Math.max(0, items.indexOf(view.shown));
  const name = words.profiles.name[view.profile];
  const pending = view.history.pending;
  const failed = view.history.failed;
  const state = pending !== null ? 'pending' : failed !== null ? 'failed' : view.error !== null ? 'refused' : view.history.hasDone ? 'done' : view.walkProfile === view.profile ? 'own' : 'none';
  const shownEntry = view.history.entries.get(view.shown);
  return (
    <div className="rv-explanation-bar" data-ev="explanation-bar" data-state={state} data-profile={view.profile} data-step={stepId} data-shown={view.shown}>
      <div className="rv-explanation-bar-row">
        <label className="rv-profile-choice" title={words.profiles.description[view.profile]}>
          <span className="rv-section-title">{words.profiles.label}</span>{' '}
          <select data-ev="presentation-profile" value={view.profile} onChange={(event) => view.onChoose(isPublicProfile(event.currentTarget.value) ? event.currentTarget.value : view.profile)}>
            {PUBLIC_PROFILES.map((id) => (
              <option key={id} value={id} title={words.profiles.description[id]}>
                {words.profiles.name[id]}
              </option>
            ))}
          </select>
        </label>
        {items.length > 1 && (
          <span className="rv-explanation-history" role="group" aria-label={words.profiles.history}>
            <button type="button" className="rv-quiet" data-ev="explanation-back" disabled={at === 0} title={words.profiles.back} onClick={() => view.onNavigate(items[at - 1] ?? WALK_TEXT)}>
              ← {words.profiles.back}
            </button>
            <span className="rv-sub" data-ev="explanation-position">
              {words.profiles.position(at + 1, items.length)}
            </span>
            <button
              type="button"
              className="rv-quiet"
              data-ev="explanation-forward"
              disabled={at >= items.length - 1}
              title={words.profiles.forward}
              onClick={() => view.onNavigate(items[at + 1] ?? view.shown)}
            >
              {words.profiles.forward} →
            </button>
          </span>
        )}
      </div>
      <div className="rv-profile-line rv-sub" data-ev="profile-status" data-state={state} data-profile={view.profile} data-step={stepId} {...(shownEntry === undefined ? {} : { 'data-version': String(shownEntry.instructionVersion) })}>
        <span data-ev="explanation-shown">{itemLabel(view, view.shown, words)}</span>
        {state === 'pending' && pending !== null && (
          <span role="status">
            {' · '}
            <span className="rv-profile-spinner" aria-hidden="true" /> {view.busy?.entryId === pending.id && view.busy.activity !== undefined ? view.busy.activity : words.profiles.writing(name)}{' '}
            <button type="button" className="rv-link" data-ev="explanation-stop" onClick={view.onStop}>
              {words.discussion.stop}
            </button>
          </span>
        )}
        {state === 'failed' && failed !== null && (
          <span role="status" className="rv-profile-failed">
            {' · '}
            {words.profiles.failed(words.profiles.action[failed.action](name), failed.error ?? failed.status)}{' '}
            <button type="button" className="rv-link" data-ev="profile-retry" onClick={view.onRetry}>
              {words.profiles.tryAgain}
            </button>
          </span>
        )}
        {state === 'refused' && <span className="rv-error"> · {view.error}</span>}
        {state === 'none' && (
          <>
            {' · '}
            <button type="button" className="rv-link" data-ev="profile-present" onClick={view.onPresent}>
              {words.profiles.explainAs(name)}
            </button>
          </>
        )}
        {(state === 'own' || state === 'done') && (
          <>
            {' · '}
            <button type="button" className="rv-link" data-ev="profile-regenerate" onClick={view.onPresent}>
              {words.profiles.regenerate(name)}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** A prepared step's "Why it matters", when it says something; part of the step's base text (DSP-195). */
/** The deepening actions of the step's explanation, in the profile chosen; their results are in the history. */
function ExplanationActions({ view, selectedText, words }: { readonly view: StepExplanationView; readonly selectedText: string; readonly words: ReviewWords }): JSX.Element {
  const waiting = view.history.pending !== null;
  return (
    <ExplanationActionsRow
      waiting={waiting}
      selectedText={selectedText}
      moreLabel={words.profiles.more}
      simplerLabel={words.profiles.simpler}
      explainThisLabel={words.profiles.explainThis}
      askLabel={words.profiles.askAbout}
      askTitle={words.profiles.askAboutHint}
      selectFirstTitle={words.profiles.selectFirst}
      onMore={view.onMore}
      onSimpler={view.onSimpler}
      onExplainThis={view.onExplainThis}
      onAsk={view.onContinue}
    />
  );
}

const DEEPEN_WORD: Record<DeepenRequest['action'], string> = { more: 'Tell me more', simpler: 'Explain more simply', explain: 'Explain this', present: 'The step explained' };

/** Everything asked from a point worth checking, deepenings and the person's own questions, with answers. */
function pointExchanges(messages: readonly DiscussionMessage[], checkId: string): readonly Deepening[] {
  return messages
    .filter((message) => {
      const subject = message.envelope?.subject;
      return message.role === 'question' && subject?.kind === 'point' && subject.checkId === checkId;
    })
    .map((question) => ({ question, answer: messages.find((message) => message.role === 'answer' && message.questionId === question.id) ?? null }));
}

/**
 * DSP-152: a question about this step that the agent answers by looking into the code of
 * the two revisions with its read-only tools (the analysis path), not in the tool-free
 * discussion. Answers stay under the step, folded, with the code they rest on; what the
 * agent read is under Details. One question at a time for the change.
 */
function StepCodeQuestion({
  pairKey,
  bridge,
  jobs,
  onShow,
}: {
  readonly pairKey: string;
  readonly bridge: ReviewPairBridge;
  readonly jobs: readonly AgentJob[];
  readonly onShow: (range: LineRange) => void;
}): JSX.Element | null {
  const running = jobs.find(isRunning);
  if (jobs.length === 0) {
    return null;
  }
  const finished = jobs.filter((job) => !isRunning(job));
  const where = (range: LineRange): string =>
    `${range.path} ${range.start === range.end ? `line ${String(range.start)}` : `lines ${String(range.start)}–${String(range.end)}`} (${range.side === 'base' ? 'From' : 'To'})`;
  return (
    <div className="rv-code-question">
      {finished.map((job, index) => (
        <details key={job.id} className="rv-deepening" open={index === finished.length - 1} data-ev="step-investigation" data-state={job.state}>
          <summary>
            Looked into the code
            <span className="rv-sub"> · “{(job.question?.question ?? '').slice(0, 60)}”</span>
            {job.state !== 'done' && <span className="rv-sub"> · {job.state}</span>}
          </summary>
          {job.state === 'done' && job.answer !== undefined ? (
            <>
              {job.answer.insufficient && <p className="rv-agent-insufficient">The agent could not settle this from the code it could read.</p>}
              <ShortThenMore
                short={job.answer.answer}
                details={job.answer.details}
                rests={
                  job.answer.references.length === 0 ? undefined : (
                    <ul>
                      {job.answer.references.map((reference, at) => (
                        <li key={at}>
                          <button type="button" className="rv-pair-link" data-ev="step-investigation-ref" onClick={() => onShow(reference.range)}>
                            {reference.label}
                          </button>{' '}
                          <span className="rv-sub">{where(reference.range)}</span>
                        </li>
                      ))}
                    </ul>
                  )
                }
              />
              {job.answer.adjustments.length > 0 && (
                <details className="rv-agent-adjustments">
                  <summary>What DSpatch did not accept from the answer</summary>
                  <ul>
                    {job.answer.adjustments.map((entry, at) => (
                      <li key={at}>{entry}</li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          ) : (
            <p>
              <span className="rv-agent-attempt">{attemptLabel(job)}</span> <JobNote job={job} />
            </p>
          )}
        </details>
      ))}
      {running !== undefined && <JobLine job={running} onStop={() => void bridge.cancelJob(pairKey, running.id)} />}
    </div>
  );
}

function StepPanel({
  walk,
  step,
  index,
  stops,
  placeIndex,
  stopIndex,
  referenceProblems,
  state,
  words,
  lang,
  onPlace,
  onOpenEvidence,
  codeQuestion,
  quoteText,
  explanation,
  walkPresentation,
}: {
  /** DSP-184: the step's explanation in the profile chosen, from its own store, and what can be asked. */
  readonly explanation: StepExplanationView;
  /** DSP-152: asking the agent to look into the code for this step, when the walk is over a revision pair. */
  readonly codeQuestion?: () => JSX.Element;
  readonly walk: Walk;
  readonly step: WalkStep;
  readonly index: number;
  readonly stops: readonly StepStop[];
  readonly placeIndex: number;
  readonly stopIndex: number;
  readonly referenceProblems: ReviewBundle['referenceProblems'];
  readonly state: ReviewState;
  readonly words: ReviewWords;
  readonly lang: Lang;
  readonly onPlace: (index: number) => void;
  readonly onOpenEvidence: (location: CodeLocation) => void;
  /** What is selected to ask about in the window, if anything: Explain this asks about it. */
  readonly quoteText: string;
  /** DSP-199: the profile and instruction version the walk's own explanations were written in. */
  readonly walkPresentation?: { readonly profile: string; readonly version: number };
}): JSX.Element {
  const [sources, setSources] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);
  const panel = useRef<HTMLElement | null>(null);
  const active = stopIndex;
  const activePlace = step.places[placeIndex] ?? null;
  // DSP-184: what the history shows: the walk's own text, or a stored explanation of this profile.
  const generated = explanation.shown === WALK_TEXT ? null : (explanation.history.entries.get(explanation.shown) ?? null);
  const purpose = pick(walk.purpose, lang);
  // The walk's introduction, short: its first sentence, the rest on request.
  const firstSentence = /^[\s\S]*?[.!?](\s|$)/.exec(purpose)?.[0]?.trim() ?? purpose;
  const invalid = new Set(
    referenceProblems.filter((problem) => problem.stepId === step.id).map((problem) => problem.refId.replace(/\.(unit|from)$/, '')),
  );
  const summaryLabels = [...new Set(step.evidence.map((entry) => entry.label))];
  const origin = `the explanation of step ${step.id} “${pick(step.title, lang)}”`;
  /*
   * DSP-184: one component order for every profile: the step's title; the explanation's bar
   * (profile, history, status); the step's places with their navigation, kept in view while a
   * long explanation scrolls; the explanation; its deepening actions. Before, the walk's own text
   * put its summary above the places and its body below them, so a walk written in Standard read
   * in another order than an Essentials or Teacher explanation, which came whole above the places.
   */
  return (
    <section className="rv-step-panel" ref={panel} data-quote-step={step.id} data-ev="step-panel">
      <div className="rv-walk-title">
        {walk.id} · <Inline text={pick(walk.title, lang)} />
      </div>
      {purpose !== '' && (
        <div className="rv-purpose">
          <Inline text={introOpen || firstSentence === purpose ? purpose : firstSentence} />
          {firstSentence !== purpose && (
            <button type="button" className="rv-quiet rv-more" aria-expanded={introOpen} onClick={() => setIntroOpen(!introOpen)}>
              {introOpen ? 'Less' : 'More'}
            </button>
          )}
        </div>
      )}
      <h2>
        <span className="rv-step-id">{step.id}</span> <Inline text={pick(step.title, lang)} />
      </h2>
      <div className="rv-sub">
        {words.stepOf(index + 1, walk.steps.length)}
        {state.walkedSteps[step.id] !== undefined && <span className="rv-mark-walked"> ✓</span>}
      </div>
      <ExplanationBar view={explanation} stepId={step.id} words={words} />

      {/* DSP-185: a step with several places says why they are shown together. */}
      {step.places.length > 1 && step.together !== undefined && pick(step.together, lang) !== '' && (
        <p className="rv-sub rv-step-together" data-ev="step-together">
          {words.shownTogether}: <Inline text={pick(step.together, lang)} />
        </p>
      )}
      {step.revisit !== undefined && pick(step.revisit, lang) !== '' && (
        <p className="rv-sub rv-step-together" data-ev="step-revisit">
          {words.shownAgain}: <Inline text={pick(step.revisit, lang)} />
        </p>
      )}
      {stops.length > 1 && (
        <div className="rv-places" data-ev="step-places">
          <div className="rv-section-title">{words.places}</div>
          <ol>
            {stops.map((entry, position) => (
              <li key={`${step.id}-stop-${String(position + 1)}`}>
                <button
                  type="button"
                  className={position === active ? 'rv-place rv-place-on' : 'rv-place'}
                  aria-current={position === active ? 'location' : undefined}
                  onClick={() => onPlace(position)}
                >
                  <span className="rv-place-number">{position + 1}</span>
                  <Markdown text={stopLabel(step, entry, lang)} />
                  <span className="rv-sub rv-place-where" data-ev={`place-where-${String(position + 1)}`}>
                    {entry.placeIndexes
                      .map((place) => step.places[place])
                      .filter((place): place is Place => place !== undefined)
                      .map((place) => `${place.focus.side === 'base' ? words.view.shownFrom : words.view.shownTo} · ${place.focus.path.split('/').pop()}:${rangeText(place.focus)}`)
                      .join(' · ')}
                  </span>
                  {entry.placeIndexes
                    .map((place) => step.places[place])
                    .filter((place): place is Place => place !== undefined)
                    .some((place) => invalid.has(place.focus.id)) && <span className="rv-error"> ⚠</span>}
                </button>
              </li>
            ))}
          </ol>
          {activePlace?.from !== null && activePlace?.from !== undefined && (
            <div className="rv-place-from">
              ← <Inline text={pick(activePlace.from?.label ?? { sv: '', en: '' }, lang)} />
            </div>
          )}
        </div>
      )}
      {stops.length > 1 && (
        // Kept in view while a long explanation scrolls (DSP-184).
        <div className="rv-place-nav rv-place-nav-sticky" data-ev="step-place-nav">
          <button type="button" disabled={active === 0} onClick={() => onPlace(active - 1)}>
            ↑ {words.previousPlace}
          </button>
          <span className="rv-sub">{words.placeOf(active + 1, stops.length)}</span>
          <button type="button" disabled={active === stops.length - 1} onClick={() => onPlace(active + 1)}>
            ↓ {words.nextPlace}
          </button>
        </div>
      )}

      {/* What the step says about the place in view: it changes with the place. */}
      {activePlace?.focus.note !== undefined && (
        <div className="rv-place-note" aria-live="polite">
          <Markdown text={pick(activePlace.focus.note ?? { sv: '', en: '' }, lang)} />
        </div>
      )}

      {generated !== null ? (
        <div
          className="rv-profile-explanation rv-explanation rv-reading"
          data-ev="profile-explanation"
          data-profile={explanation.profile}
          data-action={generated.action}
          data-entry={generated.id}
          data-step={step.id}
          data-quote-origin={`the ${words.profiles.name[explanation.profile]} explanation of step ${step.id} “${pick(step.title, lang)}”`}
          data-quote-step={step.id}
        >
          {generated.selection !== undefined && <p className="rv-sub">“{generated.selection.slice(0, 120)}”</p>}
          <DiscussionAnswer answer={asAnswer(generated)} onShow={onOpenEvidence} />
        </div>
      ) : (
        <PreparedStepExplanation
          summary={pick(step.summary, lang)}
          body={pick(step.body, lang)}
          why={pick(step.why, lang)}
          details={step.details === undefined ? '' : pick(step.details, lang)}
          whyTitle={words.whyItMatters}
          origin={origin}
          walkPresentation={walkPresentation}
        />
      )}
      {/* DSP-175: code from other repositories of the workspace, read as context; never covered. */}
      <WalkContextPlaces step={step} lang={lang} />

      <ExplanationActions view={explanation} selectedText={quoteText} words={words} />
      {codeQuestion?.()}

      {step.evidence.length > 0 && (
        <div className="rv-evidence">
          <div className="rv-section-title">{words.howDoWeKnow}</div>
          <ul className="rv-evidence-summary">
            {summaryLabels.map((label) => (
              <li key={label} className={`rv-evidence-${label}`}>
                <strong>{words.evidenceLabel[label]}.</strong> {words.evidenceMeaning[label]}
              </li>
            ))}
          </ul>
          <button type="button" className="rv-quiet" aria-expanded={sources} onClick={() => setSources(!sources)}>
            {sources ? words.hideSources : words.showSources}
          </button>
          {sources && (
            <ul className="rv-evidence-detail">
              {step.evidence.map((entry) => (
                <li key={entry.text.en}>
                  <span className="rv-sub">{words.evidenceLabel[entry.label]}:</span> <Markdown text={pick(entry.text, lang)} />
                </li>
              ))}
              {step.evidenceRefs.map((ref) => (
                <li key={ref.id}>
                  <button type="button" className="rv-link" onClick={() => onOpenEvidence(asLocation(ref))}>
                    {ref.path}:{rangeText(ref)}
                  </button>
                  {ref.note !== undefined && <span className="rv-sub"> – {pick(ref.note, lang)}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}


    </section>
  );
}

/** An agent's assessment beside the person's decision on a line (DSP-203), or `null`. */
type AgentBeside = (path: string, side: RevisionSide, line: number) => 'accepted' | 'awaiting' | null;

/** A decision a walk window records: exactly these lines, and where it was made (DSP-201). */
interface WalkDecision {
  readonly outcome: ReviewDecision['outcome'];
  readonly locations: readonly CodeLocation[];
  readonly reason: string;
  readonly origin: DecisionOrigin;
}

/** A marking the Review section decides about: a walk's place, or a location opened outside the walk. */
interface DecisionPlace {
  readonly key: string;
  /** The place's label, when several places are decided about side by side. */
  readonly label: LocalText | null;
  readonly focus: CodeLocation;
  readonly origin: DecisionOrigin;
  /** DSP-207: exactly these changed lines, for a change no walk covers; otherwise the focus's marked lines. */
  readonly exact?: readonly CodeLocation[] | null;
}

/** Lines in the reader's words: "new lines 151–159 in x.ts". */
function linesWhere(locations: readonly CodeLocation[], words: ReviewWords): string {
  const byPath = new Map<string, string[]>();
  for (const location of locations) {
    const part = (location.side === 'target' ? words.newLines : words.oldLines)(rangeText(location));
    byPath.set(location.path, [...(byPath.get(location.path) ?? []), part]);
  }
  return [...byPath].map(([path, parts]) => words.linesIn(fileName(path), parts.join(', '))).join('; ');
}

function heldWord(decision: HeldDecision, words: ReviewWords): string {
  if (decision.outcome === 'exempted') {
    return words.decisions.exempted;
  }
  return decision.by.kind === 'human' ? words.decisions.accepted : words.decisions.acceptedDelegated;
}

/** Decisions for the walk's marking, one per place, each over exactly its marked changed lines. */
function PlaceDecisions({
  places,
  diffFiles,
  files,
  holds,
  agentBeside,
  onDecide,
  revisionText,
  words,
  lang,
}: {
  readonly places: readonly DecisionPlace[];
  readonly diffFiles: readonly DiffFile[];
  readonly files: Files;
  readonly holds: HoldsAt;
  readonly agentBeside: AgentBeside;
  readonly onDecide: (decision: WalkDecision) => void;
  readonly revisionText: string;
  readonly words: ReviewWords;
  readonly lang: Lang;
}): JSX.Element {
  if (places.length === 0) {
    return <p className="rv-sub">{words.decisions.noChangesHere}</p>;
  }
  return (
    <div className="rv-decisions">
      <div className="rv-section-title">{words.decisions.changesHere}</div>
      {places.map((entry) => (
        <PlaceDecision
          key={entry.key}
          place={entry}
          diffFile={diffFiles.find((file) => file.path === entry.focus.path) ?? null}
          files={files}
          holds={holds}
          agentBeside={agentBeside}
          onDecide={onDecide}
          revisionText={revisionText}
          words={words}
          lang={lang}
        />
      ))}
    </div>
  );
}

function PlaceDecision({
  place,
  diffFile,
  files,
  holds,
  agentBeside,
  onDecide,
  revisionText,
  words,
  lang,
}: {
  readonly place: DecisionPlace;
  readonly diffFile: DiffFile | null;
  readonly files: Files;
  readonly holds: HoldsAt;
  readonly agentBeside: AgentBeside;
  readonly onDecide: (decision: WalkDecision) => void;
  readonly revisionText: string;
  readonly words: ReviewWords;
  readonly lang: Lang;
}): JSX.Element | null {
  const [asking, setAsking] = useState<'accepted' | 'exempted' | null>(null);
  const [reason, setReason] = useState('');
  const content = useRows(files, place.focus.path, diffFile, place.focus.side);
  // The same reference and rows the marking is drawn from: never the pane's expansion or scroll.
  const marked = useMemo(
    () => (place.exact != null ? exactMarked(place.exact) : content === null ? null : markedChangedLines(content.rows, place.focus)),
    [content, place.focus, place.exact],
  );
  const view = useMemo(() => (marked === null ? null : placeDecisionView(marked, holds)), [marked, holds]);
  if (marked === null || view === null) {
    return null;
  }
  const label = place.label === null ? null : <div className="rv-sub">{pick(place.label, lang)}</div>;
  if (marked.lines === 0) {
    return (
      <div className="rv-decision" data-ev="place-decision" data-lines="0">
        {label}
        <p className="rv-sub">{words.decisions.noChangesHere}</p>
      </div>
    );
  }
  const locations: CodeLocation[] = marked.ranges.map((range) => ({ path: marked.path, ...range }));
  const where = linesWhere(locations, words);
  const decided = view.accepted + view.exempted;
  const only = (() => {
    if (decided !== marked.lines) {
      return null;
    }
    if (view.accepted === marked.lines && view.exempted === 0) {
      const accepted = view.held.filter((entry) => entry.decision.outcome === 'accepted');
      return accepted.length > 0 && new Set(accepted.map((entry) => entry.decision.by.kind)).size === 1 ? (accepted[0]?.decision ?? null) : null;
    }
    if (view.exempted === marked.lines && view.accepted === 0) {
      const exempted = view.held.filter((entry) => entry.decision.outcome === 'exempted');
      return exempted.length > 0 && new Set(exempted.map((entry) => entry.decision.by.kind)).size === 1 ? (exempted[0]?.decision ?? null) : null;
    }
    return null;
  })();
  const status = decided === 0 ? words.decisions.remaining : only !== null ? heldWord(only, words) : words.decisions.partly(view.accepted, view.exempted, marked.lines);
  const byPerson = view.held.some((entry) => entry.decision.by.kind === 'human');
  const earlier = view.held.filter((entry) => entry.decision.scopeUncertain && entry.beyond > 0);
  // DSP-203: an agent's assessment of lines decided here, beside the decision and never in its place.
  const beside = marked.ranges.flatMap((range) => Array.from({ length: range.end - range.start + 1 }, (_, offset) => agentBeside(marked.path, range.side, range.start + offset)));
  const besideAccepted = beside.filter((entry) => entry === 'accepted').length;
  const besideAwaiting = beside.filter((entry) => entry === 'awaiting').length;
  return (
    <div
      className="rv-decision"
      data-ev="place-decision"
      data-marked={marked.ranges.map((range) => `${range.side}:${String(range.start)}-${String(range.end)}`).join(',')}
      data-lines={marked.lines}
      data-accepted={view.accepted}
      data-exempted={view.exempted}
    >
      {label}
      <div>{words.decisions.marked(where, marked.lines)}</div>
      <div>
        <strong className={only === null ? '' : `rv-decision-${only.outcome}`} data-ev="place-decision-status">
          {status}
        </strong>
      </div>
      {besideAccepted + besideAwaiting > 0 && (
        <div className="rv-sub" data-ev="place-decision-agent" data-accepted={besideAccepted} data-awaiting={besideAwaiting}>
          {besideAwaiting > 0
            ? `The agent also assessed ${String(besideAwaiting)} of these lines acceptable, awaiting your decision; your decision stands.`
            : `The agent also reviewed ${String(besideAccepted)} of these lines in a delegation you accepted; your decision stands.`}
        </div>
      )}
      {earlier.map((entry) => {
        const still = stillHeld(entry.decision, holds);
        return (
          <div key={entry.decision.id} className="rv-decision-earlier" data-ev="place-decision-earlier">
            <div>{words.decisions.uncertain(heldWord(entry.decision, words), linesWhere(still, words), entry.beyond)}</div>
            <div className="rv-decision-actions">
              <button
                type="button"
                data-ev="place-earlier-keep"
                onClick={() =>
                  onDecide({ outcome: entry.decision.outcome, locations: still, reason: entry.decision.reason, origin: { kind: 'kept', of: entry.decision.id } })
                }
              >
                {words.decisions.keepEarlier}
              </button>
              <button
                type="button"
                data-ev="place-earlier-withdraw"
                onClick={() => onDecide({ outcome: 'withdrawn', locations: still, reason: '', origin: place.origin })}
              >
                {words.decisions.withdrawEarlier}
              </button>
            </div>
          </div>
        );
      })}
      {asking === null ? (
        <div className="rv-decision-actions">
          {decided < marked.lines && (
            <>
              <button type="button" data-ev="place-accept" onClick={() => setAsking('accepted')}>
                {words.decisions.acceptLines(where)}
              </button>
              <button type="button" data-ev="place-exempt" onClick={() => setAsking('exempted')}>
                {words.decisions.exemptLines(where)}
              </button>
            </>
          )}
          {byPerson && (
            <button type="button" data-ev="place-withdraw" onClick={() => onDecide({ outcome: 'withdrawn', locations, reason: '', origin: place.origin })}>
              {words.decisions.withdrawLines(where)}
            </button>
          )}
        </div>
      ) : (
        <form
          className="rv-confirm"
          data-ev="place-confirm"
          onSubmit={(event) => {
            event.preventDefault();
            if (asking === 'exempted' && reason.trim() === '') {
              return;
            }
            onDecide({ outcome: asking, locations, reason: reason.trim(), origin: place.origin });
            setAsking(null);
            setReason('');
          }}
        >
          <div data-ev="place-confirm-scope">
            <strong>{asking === 'accepted' ? words.decisions.accept.replace('…', '').trim() : words.decisions.exempt.replace('…', '').trim()}</strong>:{' '}
            {words.decisions.scope(where, revisionText)}
            {asking === 'accepted' && ` ${words.decisions.notGuarantee}`}
          </div>
          <input
            value={reason}
            placeholder={asking === 'exempted' ? words.decisions.reasonRequired : words.decisions.commentOptional}
            onChange={(event) => setReason(event.target.value)}
          />
          <button type="submit" data-ev="place-confirm-submit" disabled={asking === 'exempted' && reason.trim() === ''}>
            {words.decisions.confirm}
          </button>
          <button type="button" onClick={() => setAsking(null)}>
            {words.decisions.cancel}
          </button>
        </form>
      )}
    </div>
  );
}

function NotesHere({
  notes,
  location,
  stepId,
  words,
  onOpen,
}: {
  readonly notes: readonly ReviewNote[];
  readonly location: CodeLocation | null;
  readonly stepId: string | null;
  readonly words: ReviewWords;
  readonly onOpen: (location: CodeLocation) => void;
}): JSX.Element | null {
  const here = notes.filter(
    (note) =>
      note.status === 'open' &&
      ((stepId !== null && note.stepId === stepId) || (location !== null && note.location?.path === location.path)),
  );
  if (here.length === 0) {
    return null;
  }
  return (
    <div className="rv-notes-here">
      <div className="rv-section-title">{words.note.hereTitle}</div>
      {here.map((note) => (
        <div key={note.id} className={`rv-note rv-note-${note.kind}`}>
          <strong>{note.kind === 'finding' ? words.note.finding : words.note.question}:</strong> {note.text}{' '}
          {note.location !== null && (
            <button
              type="button"
              className="rv-link"
              onClick={() => {
                if (note.location !== null) {
                  onOpen(note.location);
                }
              }}
            >
              {fileName(note.location.path)}:{rangeText(note.location)}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// --- Fixed navigation -----------------------------------------------------------------------

/**
 * Always in the same place above the code: where you are, back and forward one code
 * place at a time, and how much code to show. Moving approves nothing.
 */
function WalkNavBar({
  stations,
  active,
  stepId,
  placeIndex,
  placeCount,
  place,
  canBack,
  canForward,
  onMove,
  level,
  onLevel,
  view,
  onView,
  wrap,
  onWrap,
  maxChars,
  onMaxChars,
  words,
  lang,
}: {
  readonly stations: readonly unknown[];
  readonly active: number;
  readonly stepId: string;
  readonly placeIndex: number;
  readonly placeCount: number;
  readonly place: Place | null;
  readonly canBack: boolean;
  readonly canForward: boolean;
  readonly onMove: (delta: number) => void;
  readonly level: CodeLevel;
  readonly onLevel: (level: CodeLevel) => void;
  readonly view: CodeView;
  readonly onView: (view: CodeView) => void;
  readonly wrap: boolean;
  readonly onWrap: (on: boolean) => void;
  readonly maxChars: number | null;
  readonly onMaxChars: (value: number | null) => void;
  readonly words: ReviewWords;
  readonly lang: Lang;
}): JSX.Element {
  void stations;
  void active;
  void place;
  void lang;
  return (
    <div className="rv-navbar">
      <div className="rv-navbar-row">
        <button type="button" className="rv-nav-button rv-nav-previous" disabled={!canBack} onClick={() => onMove(-1)}>
          {words.nav.previous}
        </button>
        {/* Where in the walk, compactly; the place's own name is not repeated above the code (30 October 2026). */}
        <div className="rv-nav-where">
          <span className="rv-sub">{words.nav.placeOf(stepId, placeIndex + 1, placeCount)}</span>
        </div>
        <button type="button" className="rv-nav-button rv-nav-next" disabled={!canForward} onClick={() => onMove(1)}>
          {words.nav.next}
        </button>
      </div>
      <div className="rv-navbar-row rv-navbar-controls">
        <span className="rv-seg" role="group" aria-label={words.levels.label}>
          {(['change', 'unit', 'file'] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={level === value ? 'rv-on' : ''}
              aria-pressed={level === value}
              title={value === 'unit' ? unitTitle(place) : undefined}
              onClick={() => onLevel(value)}
            >
              {value === 'change' ? words.levels.change : value === 'file' ? words.levels.file : unitLabel(place, words)}
            </button>
          ))}
        </span>
        <span className="rv-seg" role="group">
          {(['before', 'both', 'after'] as const).map((value) => (
            <button key={value} type="button" className={view === value ? 'rv-on' : ''} data-ev={`code-view-${value}`} aria-pressed={view === value} onClick={() => onView(value)}>
              {words.view[value]}
            </button>
          ))}
        </span>
        <label className="rv-check rv-walk-toggle" title={words.wrapLinesTitle}>
          <input type="checkbox" data-ev="walk-wrap" checked={wrap} onChange={(event) => onWrap(event.target.checked)} /> {words.wrapLines}
        </label>
        <MaxWidthField value={maxChars} onChange={onMaxChars} disabled={wrap} words={words} />
      </div>
    </div>
  );
}

/**
 * DSP-216: "Max width: [120] chars" beside Wrap lines. Each valid value applies at once; empty is
 * no limit; text that is not a whole number from 1 is shown as such and changes nothing, and the
 * field shows the value in force again when it is left. Disabled while lines wrap, value kept.
 */
function MaxWidthField({
  value,
  onChange,
  disabled,
  words,
}: {
  readonly value: number | null;
  readonly onChange: (value: number | null) => void;
  readonly disabled: boolean;
  readonly words: ReviewWords;
}): JSX.Element {
  const shown = value === null ? '' : String(value);
  const [draft, setDraft] = useState(shown);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) {
      setDraft(shown);
    }
  }, [shown]);
  const invalid = parseMaxChars(draft) === undefined;
  return (
    <label className={`rv-max-width${disabled ? ' rv-disabled' : ''}`} title={words.maxWidthTitle}>
      {words.maxWidth}{' '}
      <input
        type="text"
        inputMode="numeric"
        data-ev="walk-max-width"
        className="rv-max-width-input"
        size={4}
        maxLength={String(MAX_CHARS_LIMIT).length}
        value={draft}
        disabled={disabled}
        aria-invalid={invalid}
        onFocus={() => {
          editing.current = true;
        }}
        onChange={(event) => {
          setDraft(event.target.value);
          const parsed = parseMaxChars(event.target.value);
          if (parsed !== undefined) {
            onChange(parsed);
          }
        }}
        onBlur={() => {
          editing.current = false;
          setDraft(shown);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === 'Escape') {
            event.currentTarget.blur();
          }
        }}
      />{' '}
      {words.maxWidthUnit}
    </label>
  );
}

// --- Code ---------------------------------------------------------------------------------

/** How an opened location's pane was left: what was opened in it, and where it was scrolled. */
interface PaneMemory {
  readonly extra: { readonly above: number; readonly below: number; readonly context: boolean };
  readonly openGaps: readonly number[];
  readonly top: number;
  readonly left: number;
}

function CodePane({
  focus,
  contexts,
  diffFile,
  files,
  view,
  onView,
  scope,
  onScope,
  wrap,
  onWrap,
  selection,
  onSelect,
  problem,
  words,
  referenceMark = false,
  exact = null,
  memory = null,
  onLeave,
}: {
  /** DSP-207: the exact changed lines a change outside the walks is decided about, drawn strong. */
  readonly exact?: readonly CodeLocation[] | null;
  /** A location opened on its own: its lines carry the reference's own mark (30 October 2026). */
  readonly referenceMark?: boolean;
  /** How this pane was left before, to open as it was. */
  readonly memory?: PaneMemory | null;
  readonly onLeave?: (memory: PaneMemory) => void;
  readonly focus: CodeLocation;
  readonly contexts: readonly CodeLocation[];
  readonly diffFile: DiffFile | null;
  readonly files: Files;
  readonly view: CodeView;
  readonly onView: (view: CodeView) => void;
  readonly scope: CodeScope;
  readonly onScope: (scope: CodeScope) => void;
  readonly wrap: boolean;
  readonly onWrap: (on: boolean) => void;
  readonly selection: CodeLocation | null;
  readonly onSelect: (location: CodeLocation | null) => void;
  readonly problem: string | null;
  readonly words: ReviewWords;
}): JSX.Element {
  const content = useRows(files, focus.path, diffFile, focus.side);
  const [extra, setExtra] = useState(memory?.extra ?? { above: 0, below: 0, context: false });
  const [openGaps, setOpenGaps] = useState<ReadonlySet<number>>(new Set(memory?.openGaps ?? []));
  const container = useRef<HTMLDivElement>(null);
  const left = useRef({ extra, openGaps, top: memory?.top ?? 0, left: memory?.left ?? 0 });
  const wrapHold = useRef<{ readonly row: HTMLElement; readonly offset: number } | null>(null);
  useLayoutEffect(() => {
    const held = wrapHold.current;
    const element = container.current;
    wrapHold.current = null;
    if (held !== null && element !== null && held.row.isConnected) {
      element.scrollTop += held.row.getBoundingClientRect().top - element.getBoundingClientRect().top - held.offset;
    }
  }, [wrap]);
  left.current = { ...left.current, extra, openGaps };
  useEffect(
    () => () => {
      onLeave?.({ extra: left.current.extra, openGaps: [...left.current.openGaps], top: left.current.top, left: left.current.left });
    },
    // Once, when the pane goes: what it was left as.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const rows = content?.rows ?? [];

  const focused = useMemo(() => referenceRows(rows, focus), [rows, focus]);
  const focusSet = useMemo(() => new Set(focused.indexes), [focused]);
  // DSP-207: a changed row is strong when the Review section's decision here covers it — the
  // focus's marked changed rows (with their blank lines), or a change's exact lines — and weak otherwise.
  const markedSet = useMemo(
    () => new Set(exact != null ? exactRows(rows, exact) : markedChangedRows(rows, focus)),
    [rows, focus, exact],
  );
  // Each context range on its own: separate ranges never merge into one long span.
  const contextRows = useMemo(
    () =>
      contexts
        .filter((location) => location.path === focus.path)
        .map((location) => referenceRows(rows, location).indexes)
        .filter((indexes) => indexes.length > 0),
    [contexts, rows, focus.path],
  );
  const contextRange =
    contextRows.length === 0
      ? null
      : { first: Math.min(...contextRows.map((indexes) => indexes[0] ?? 0)), last: Math.max(...contextRows.map((indexes) => indexes[indexes.length - 1] ?? 0)) };
  const selectionSet = useMemo(() => (selection === null ? new Set<number>() : new Set(referenceRows(rows, selection).indexes)), [selection, rows]);

  const changed = focused.changed;
  const effectiveView: CodeView = changed ? view : 'both';
  const hidden = (row: DiffRow): boolean =>
    (effectiveView === 'before' && row.kind === 'added') || (effectiveView === 'after' && row.kind === 'deleted');

  // Which rows are on screen.
  const visible = useMemo(() => {
    const keep = rows.map(() => false);
    if (rows.length === 0) {
      return keep;
    }
    if (scope === 'file') {
      // The whole file: changes with a little context; long unchanged runs fold away.
      rows.forEach((row, index) => {
        if (row.kind !== 'context' || focusSet.has(index)) {
          for (let near = Math.max(0, index - GAP_CONTEXT); near <= Math.min(rows.length - 1, index + GAP_CONTEXT); near += 1) {
            keep[near] = true;
          }
        }
      });
      if (diffFile === null) {
        keep.fill(true);
      }
      let index = 0;
      while (index < keep.length) {
        if (keep[index] === true) {
          index += 1;
          continue;
        }
        const start = index;
        while (index < keep.length && keep[index] !== true) {
          index += 1;
        }
        if (openGaps.has(start)) {
          keep.fill(true, start, index);
        }
      }
      return keep;
    }
    const first = focused.indexes[0] ?? 0;
    const last = focused.indexes[focused.indexes.length - 1] ?? first;
    const from = first - FOCUS_MARGIN - extra.above;
    const to = last + FOCUS_MARGIN + extra.below;
    keep.fill(true, Math.max(0, from), Math.min(rows.length, to + 1));
    if (extra.context) {
      for (const indexes of contextRows) {
        indexes.forEach((index) => {
          keep[index] = true;
        });
      }
    }
    // Rows between ranges stay folded until opened.
    let index = 0;
    while (index < keep.length) {
      if (keep[index] === true) {
        index += 1;
        continue;
      }
      const start = index;
      while (index < keep.length && keep[index] !== true) {
        index += 1;
      }
      if (openGaps.has(start)) {
        keep.fill(true, start, index);
      }
    }
    return keep;
  }, [rows, scope, focusSet, focused, extra, contextRows, openGaps, diffFile]);

  // Bring the focused change into view: its first changed row, not the top of a range.
  const scrollKey = `${focus.path}:${focus.side}:${String(focus.start)}:${String(focus.end)}:${scope}:${effectiveView}`;
  const scrolledFor = useRef('');
  useLayoutEffect(() => {
    if (content === null || scrolledFor.current === scrollKey) {
      return;
    }
    const target =
      container.current?.querySelector('[data-focus-change="1"]') ?? container.current?.querySelector('[data-focus="1"]');
    // Back at a location left before: where it was scrolled, not its first line again.
    if (memory !== null && scrolledFor.current === '' && container.current !== null && target !== null && target !== undefined) {
      container.current.scrollTop = memory.top;
      container.current.scrollLeft = memory.left;
      scrolledFor.current = scrollKey;
      return;
    }
    if (target !== null && target !== undefined) {
      // A new place starts at the left edge: no sideways scroll is carried over from another.
      if (container.current !== null) {
        container.current.scrollLeft = 0;
      }
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
      scrolledFor.current = scrollKey;
    }
  });

  const select = (row: DiffRow, extend: boolean): void => {
    const side: RevisionSide = row.targetLine !== null ? 'target' : 'base';
    const line = row.targetLine ?? row.baseLine;
    if (line === null) {
      return;
    }
    if (extend && selection !== null && selection.path === focus.path && selection.side === side) {
      onSelect({ ...selection, start: Math.min(selection.start, line), end: Math.max(selection.end, line) });
    } else {
      onSelect({ path: focus.path, side, start: line, end: line });
    }
  };

  const body: JSX.Element[] = [];
  if (content !== null && content.error === null) {
    const firstVisible = visible.indexOf(true);
    const lastVisible = visible.lastIndexOf(true);
    if (scope === 'focus' && firstVisible > 0) {
      body.push(
        <div key="more-above" className="rv-more">
          <button type="button" onClick={() => setExtra({ ...extra, above: extra.above + MORE_LINES })}>
            ↑ {words.view.moreAbove}
          </button>
          {contextRange !== null && !extra.context && contextRange.first < firstVisible && (
            <button type="button" onClick={() => setExtra({ ...extra, context: true })}>
              {words.view.wholeContext}
            </button>
          )}
        </div>,
      );
    }
    let firstFocus = true;
    let firstChange = true;
    let hiddenNoted = false;
    let index = scope === 'focus' ? Math.max(0, firstVisible) : 0;
    const end = scope === 'focus' ? lastVisible : rows.length - 1;
    while (index <= end && index >= 0) {
      if (visible[index] !== true) {
        const start = index;
        while (index <= end && visible[index] !== true) {
          index += 1;
        }
        // DSP-207: the rows the fold opens in the view shown, never called unchanged; none, no fold.
        const opens = rows.slice(start, index).filter((row) => !hidden(row)).length;
        if (opens > 0) {
          body.push(
            <div key={`gap-${String(start)}`} className="rv-gap">
              <button type="button" onClick={() => setOpenGaps(new Set([...openGaps, start]))}>
                {words.view.hiddenLines(opens)}
              </button>
            </div>,
          );
        }
        continue;
      }
      const row = rows[index];
      if (row === undefined) {
        break;
      }
      if (hidden(row)) {
        // Say so where the focus had lines that this view leaves out.
        if (focusSet.has(index) && !hiddenNoted) {
          hiddenNoted = true;
          if (!focused.indexes.some((focusIndex) => !hidden(rows[focusIndex] as DiffRow))) {
            body.push(
              <div key={`none-${String(index)}`} className="rv-nothing">
                {effectiveView === 'before' ? words.view.nothingBefore : words.view.nothingAfter}
              </div>,
            );
          }
        }
        index += 1;
        continue;
      }
      const inFocus = focusSet.has(index);
      const side: RevisionSide = row.targetLine !== null ? 'target' : 'base';
      const lineTokens = side === 'target' ? content.tokens.target[(row.targetLine ?? 1) - 1] : content.tokens.base[(row.baseLine ?? 1) - 1];
      const classes = ['rv-row'];
      if (row.kind === 'deleted') {
        classes.push(markedSet.has(index) ? 'rv-old' : 'rv-old-faint');
      } else if (row.kind === 'added') {
        classes.push(markedSet.has(index) ? 'rv-new' : 'rv-new-faint');
      } else if (inFocus) {
        classes.push('rv-neutral-focus');
      }
      if (selectionSet.has(index)) {
        classes.push('rv-row-selected');
      }
      if (referenceMark && (inFocus || markedSet.has(index))) {
        classes.push('rv-ref-mark');
      }
      const mark = row.kind === 'deleted' ? { sign: '−', word: words.view.before } : row.kind === 'added' ? { sign: '+', word: words.view.after } : null;
      const focusAttrs: Record<string, string> = {};
      if (inFocus && firstFocus) {
        focusAttrs['data-focus'] = '1';
        firstFocus = false;
      }
      if (inFocus && row.kind !== 'context' && firstChange) {
        focusAttrs['data-focus-change'] = '1';
        firstChange = false;
      }
      body.push(
        <div
          key={`row-${String(index)}`}
          className={classes.join(' ')}
          {...focusAttrs}
          // Where this row's text is, for a text selection to ask about (`walk-selection.ts`).
          data-sel-side={side}
          data-sel-path={focus.path}
          data-sel-line={String((side === 'target' ? row.targetLine : row.baseLine) ?? '')}
        >
          <LineGutter
            base={row.baseLine}
            target={row.targetLine}
            mark={mark}
            strong={inFocus && mark !== null}
            title={words.view.selectLine}
            onSelect={(shift) => select(row, shift)}
          />
          <code className="rv-text">
            <TokensView tokens={lineTokens} />
          </code>
        </div>,
      );
      index += 1;
    }
    if (scope === 'focus' && lastVisible < rows.length - 1 && lastVisible >= 0) {
      body.push(
        <div key="more-below" className="rv-more">
          <button type="button" onClick={() => setExtra({ ...extra, below: extra.below + MORE_LINES })}>
            ↓ {words.view.moreBelow}
          </button>
          {contextRange !== null && !extra.context && contextRange.last > lastVisible && (
            <button type="button" onClick={() => setExtra({ ...extra, context: true })}>
              {words.view.wholeContext}
            </button>
          )}
        </div>,
      );
    }
  }

  return (
    <div className="rv-code-pane">
      <div className="rv-code-bar">
        <span className="rv-path" title={focus.path}>
          {fileName(focus.path)}
        </span>
        {diffFile === null && <span className="rv-sub">{words.view.unchangedFile}</span>}
        {changed ? (
          <span className="rv-seg" role="group">
            {(['before', 'both', 'after'] as const).map((value) => (
              <button key={value} type="button" className={view === value ? 'rv-on' : ''} data-ev={`code-view-${value}`} aria-pressed={view === value} onClick={() => onView(value)}>
                {words.view[value]}
              </button>
            ))}
          </span>
        ) : (
          <span className="rv-sub">{words.view.noChangeHere}</span>
        )}
        <span className="rv-seg" role="group">
          {(['focus', 'file'] as const).map((value) => (
            <button key={value} type="button" className={scope === value ? 'rv-on' : ''} aria-pressed={scope === value} onClick={() => onScope(value)}>
              {value === 'focus' ? words.view.focus : words.view.wholeFile}
            </button>
          ))}
        </span>
        <label className="rv-check rv-walk-toggle" title={words.wrapLinesTitle}>
          <input
            type="checkbox"
            data-ev="code-wrap"
            checked={wrap}
            onChange={(event) => {
              // The line being read stays where it is when rows change height (30 October 2026).
              const element = container.current;
              if (element !== null) {
                const top = element.getBoundingClientRect().top;
                const row = [...element.querySelectorAll<HTMLElement>('[data-sel-line]')].find((entry) => entry.getBoundingClientRect().bottom > top + 1);
                wrapHold.current = row === undefined ? null : { row, offset: row.getBoundingClientRect().top - top };
              }
              onWrap(event.target.checked);
            }}
          />{' '}
          {words.wrapLines}
        </label>
      </div>
      {problem !== null && <div className="rv-error rv-problem">{words.view.invalidReference(problem)}</div>}
      <div className="rv-legend-bar" aria-hidden="true">
        {changed && (
          <>
            <span className="rv-key rv-old">{words.view.legendOld}</span>
            <span className="rv-key rv-new">{words.view.legendNew}</span>
          </>
        )}
        {focused.indexes.some((index) => rows[index]?.kind === 'context') && (
          <span className="rv-key rv-neutral-focus">{words.view.legendFocus}</span>
        )}
      </div>
      <div
        className={wrap ? 'rv-lines rv-lines-wrap' : 'rv-lines'}
        ref={container}
        style={{ '--rv-digits': String(lineDigits(rows)) } as CSSProperties}
        onScroll={(event) => {
          left.current = { ...left.current, top: event.currentTarget.scrollTop, left: event.currentTarget.scrollLeft };
        }}
      >
        {content === null && <div className="rv-empty">{words.view.reading}</div>}
        {content !== null && content.error !== null && (
          <div className="rv-error">
            {content.error === 'binary'
              ? words.view.binary
              : content.error === 'missing'
                ? words.view.fileMissing(focus.path, words.side[focus.side])
                : content.error}
          </div>
        )}
        {body}
      </div>
    </div>
  );
}
