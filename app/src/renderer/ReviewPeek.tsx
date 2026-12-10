import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, JSX } from 'react';

import type { DiscussionMessage, ReviewDiscussionEvent } from '../shared/review-discussion';
import {
  DEFAULT_PREFERENCES,
  EXPLANATION_WIDTH,
  inPreferenceOrder,
  type ReviewFileOutcome,
  type ReviewPeekStart,
  type ReviewPreferences,
  type RevisionSide,
} from '../shared/review-model';
import { definitionChoicesOf, definitionEndOf, definitionSitesOf, describeDefinitions, repositoryName, type DefinitionChoice, type DefinitionLookup, type DefinitionSite } from './definition-sites';
import { DefinitionPicker } from './definition-picker';
import { coveringStepsOf, type CoveringStep } from './peek-walk-steps';
import { DiscussionAnswer } from './DiscussionAnswer';
import { PreparedStepExplanation } from './prepared-explanation';
import { WORDS } from './review-i18n';
import { DEFAULT_PROFILE, PUBLIC_PROFILES, isPublicProfile, type PublicProfile } from '../shared/presentation-profiles';
import { ExplanationActionsRow } from './ExplanationActionsRow';
import { usePeekHint, type PeekHintHit } from './peek-hint';
import { Inline, TokensView } from './review-code';
import { highlightLines } from './syntax';

const STEP_TEXT_IN_PROMPT = 1500;

/**
 * Where the peek came from, in words for the agent: the line the symbol was right-clicked on
 * and the walk step being read then. Empty when Peek was not given it.
 */
function originOf(start: ReviewPeekStart): string {
  const from = start.from;
  if (from === undefined) {
    return '';
  }
  const at = `${from.repository === undefined ? '' : `${from.repository.replace(/[\\/]+$/, '')}/`}${from.path}:${String(from.line)}${from.repository === undefined ? ` (${from.side === 'base' ? 'From' : 'To'})` : ' (workspace repository, working copy)'}`;
  const step = start.stepId === undefined ? undefined : start.walkSteps?.find((each) => each.stepId === start.stepId);
  return `The reviewer peeked at it from ${at}${step === undefined ? (start.stepId === undefined ? '' : `, while reading walk step ${start.stepId}`) : `, while reading walk step ${step.stepId} "${step.title}" (${step.summary})`}.`;
}

/**
 * The question for the explanation tailored to this peek: what the definition means at the
 * place it was peeked from and what to verify there, not a repetition of what the walk steps
 * that cover it already say (given as context).
 */
function peekQuestionOf(start: ReviewPeekStart, library: { readonly path: string; readonly line: number } | null, definitionEnd: number | null, covering: readonly CoveringStep[]): string {
  const origin = originOf(start);
  if (origin === '' && covering.length === 0) {
    return questionOf(start, library);
  }
  const side = start.side === 'base' ? 'From' : 'To';
  const definition =
    library !== null
      ? `${library.path}:${String(library.line)} (installed library/system source)`
      : start.workspaceRepository !== undefined
        ? `${workspacePathOf(start)}:${String(start.line)} (another workspace repository, working copy, not part of this review)`
        : `${start.path}:${String(start.line)}${definitionEnd === null || definitionEnd <= start.line ? '' : `–${String(definitionEnd)}`} (${side})`;
  const walk = covering.flatMap((step) =>
    step.text === null
      ? []
      : [
          `- ${step.id} "${step.title}" (walk ${step.text.walkId}, step ${String(step.text.index)} of ${String(step.text.count)}): ${step.text.summary}\n  ${step.text.body.slice(0, STEP_TEXT_IN_PROMPT)}${step.text.body.length > STEP_TEXT_IN_PROMPT ? '…' : ''}`,
        ],
  );
  return [
    `Explain "${start.symbol}" for a reviewer who peeked at its definition, ${definition}.`,
    origin,
    walk.length === 0
      ? ''
      : `The code walk already explains this code in these steps (written for reading the walk in order):\n${walk.join('\n')}\nDo not repeat them.`,
    `Tie the definition to the place it was peeked from: what calling it means there, what it relies on or changes there, and what the reviewer should verify at that place. Keep it short.`,
  ]
    .filter((line) => line !== '')
    .join('\n\n');
}

function questionOf(start: ReviewPeekStart, library: { readonly path: string; readonly line: number } | null): string {
  const where = `${start.path}:${String(start.line)} (${start.side === 'base' ? 'From' : 'To'})`;
  if (library !== null) {
    const source = `${library.path}:${String(library.line)}`;
    return start.library === true
      ? `Explain what "${start.symbol}" does, from its definition in installed library/system source: ${source}`
      : `Explain what "${start.symbol}" does here and what to verify in review: ${where}. Its definition is in installed library/system source: ${source}`;
  }
  if (start.workspaceRepository !== undefined) {
    return `Explain what "${start.symbol}" does, from its definition in another repository of the workspace (working copy, not part of this review): ${workspacePathOf(start)}:${String(start.line)}`;
  }
  return `Explain what "${start.symbol}" does here and what to verify in review: ${where}`;
}

/** The absolute path of a file Peek shows from another workspace repository; else `start.path`. */
function workspacePathOf(start: ReviewPeekStart): string {
  return start.workspaceRepository === undefined ? start.path : `${start.workspaceRepository.replace(/[\\/]+$/, '')}/${start.path}`;
}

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

function asAnswer(text: string, questionId: string): DiscussionMessage {
  const now = new Date().toISOString();
  return {
    id: `peek-${questionId}`,
    role: 'answer',
    text,
    at: now,
    subject: 'Peek explanation',
    questionId,
    status: 'done',
  };
}

function selectedText(): string {
  return (window.getSelection()?.toString() ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
}

const PEEK_CHROME_PX = 120;
const PEEK_DIVIDER_PX = 12;
const PEEK_AUTOSIZE_MAX_ATTEMPTS = 4;

function clampExplanationWidth(value: number): number {
  return Math.round(Math.min(EXPLANATION_WIDTH.max, Math.max(EXPLANATION_WIDTH.min, value)));
}

function docsLinksOf(start: ReviewPeekStart): { readonly official: string; readonly web: string } {
  const query = (start.docsQuery ?? start.symbol).trim();
  const lower = start.path.toLowerCase();
  if (lower.endsWith('.py')) {
    return {
      official: `https://docs.python.org/3/search.html?q=${encodeURIComponent(query)}`,
      web: `https://duckduckgo.com/?q=${encodeURIComponent(`${query} python reference`)}`,
    };
  }
  if (query.startsWith('g_')) {
    const glibName = query.slice(2);
    return {
      official: `https://docs.gtk.org/glib/func.${encodeURIComponent(glibName)}.html`,
      web: `https://duckduckgo.com/?q=${encodeURIComponent(`${query} GLib documentation`)}`,
    };
  }
  return {
    official: `https://duckduckgo.com/?q=${encodeURIComponent(`${query} official documentation`)}`,
    web: `https://duckduckgo.com/?q=${encodeURIComponent(`${query} reference`)}`,
  };
}

export function ReviewPeek(): JSX.Element {
  const review = window.dspatchReview;
  const pairBridge = window.dspatchReviewPair;
  const discussion = window.dspatchReviewDiscussion;
  const [start, setStart] = useState<ReviewPeekStart | null>(null);
  const [pairReview, setPairReview] = useState<string | null>(null);
  const [pairCommits, setPairCommits] = useState<{ readonly base: string; readonly target: string } | null>(null);
  const [file, setFile] = useState<ReviewFileOutcome | null>(null);
  /** Set when the code shown is installed library/system source rather than the review's. */
  const [library, setLibrary] = useState<{ readonly path: string; readonly line: number } | null>(null);
  /** Several places a peeked symbol is defined or declared: the person chooses where Peek goes. */
  const [definitionPick, setDefinitionPick] = useState<{
    readonly at: { readonly x: number; readonly y: number };
    readonly symbol: string;
    readonly choices: readonly DefinitionChoice[];
    readonly open: (site: DefinitionSite) => void;
  } | null>(null);
  const closeDefinitionPick = useCallback(() => setDefinitionPick(null), []);
  const [error, setError] = useState<string | null>(null);
  const [questionId, setQuestionId] = useState<string | null>(null);
  const [answer, setAnswer] = useState<DiscussionMessage | null>(null);
  const [walkQuestionId, setWalkQuestionId] = useState<string | null>(null);
  const [walkAnswer, setWalkAnswer] = useState<DiscussionMessage | null>(null);
  const [requestingMain, setRequestingMain] = useState(false);
  /** The profile the next explanation is written in, as in the walk; and the one the shown one was. */
  const [profile, setProfile] = useState<PublicProfile>(DEFAULT_PROFILE);
  const [answerProfile, setAnswerProfile] = useState<PublicProfile | null>(null);
  const explainRef = useRef<HTMLElement | null>(null);
  const [addingWalkExplanation, setAddingWalkExplanation] = useState(false);
  const [followingUp, setFollowingUp] = useState(false);
  const [selected, setSelected] = useState('');
  const [askDraft, setAskDraft] = useState('');
  const [asking, setAsking] = useState(false);
  const [askTarget, setAskTarget] = useState<'main' | 'walk'>('main');
  const [quoteOffer, setQuoteOffer] = useState<{ readonly x: number; readonly y: number; readonly menu: boolean } | null>(null);
  const [liveWidth, setLiveWidth] = useState<number>(EXPLANATION_WIDTH.initial);
  const [viewportHeight, setViewportHeight] = useState<number>(window.innerHeight);
  const [autosizePulse, setAutosizePulse] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const codePaneRef = useRef<HTMLElement | null>(null);
  const rightPaneRef = useRef<HTMLElement | null>(null);
  const drag = useRef<{ readonly x: number; readonly width: number } | null>(null);
  const autosizeState = useRef<{ key: string | null; attempts: number }>({ key: null, attempts: 0 });
  const questionIdRef = useRef<string | null>(null);
  questionIdRef.current = questionId;
  const walkQuestionIdRef = useRef<string | null>(null);
  walkQuestionIdRef.current = walkQuestionId;

  useEffect(() => {
    if (review === undefined) {
      setError('The review bridge is missing from this window (preload).');
      return;
    }
    let live = true;
    void review.peekStart().then((value) => {
      if (live) {
        setStart(value);
        setProfile(isPublicProfile(value?.presentation?.profile) ? value.presentation.profile : DEFAULT_PROFILE);
        if (value === null) {
          setError('No peek target was provided.');
        }
      }
    });
    void review.getPreferences().then(
      (preferences) => {
        if (!live) {
          return;
        }
        const preferred = Math.max(EXPLANATION_WIDTH.initial, preferences.explanationWidth ?? EXPLANATION_WIDTH.initial);
        setLiveWidth(clampExplanationWidth(preferred));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [review]);

  useEffect(() => {
    if (pairBridge === undefined) {
      return;
    }
    let live = true;
    void pairBridge
      .start()
      .then((value) => {
        if (!live || value.kind !== 'pair' || value.review === undefined || value.review.trim() === '') {
          return;
        }
        setPairReview(value.review);
        setPairCommits({ base: value.pair.base, target: value.pair.target });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [pairBridge]);

  useEffect(() => {
    if (review === undefined || start === null) {
      return;
    }
    let live = true;
    setLibrary(null);
    if (start.library === true || start.definitionResolved === false) {
      if (pairBridge === undefined || typeof pairBridge.librarySearch !== 'function') {
        setFile({ kind: 'missing' });
        return;
      }
      setFile(null);
      const loadLibrary = async (): Promise<void> => {
        const candidates: { readonly path: string; readonly line: number }[] = [];
        if (start.library === true) {
          candidates.push({ path: start.path, line: start.line });
        } else {
          const found = await pairBridge.librarySearch(start.symbol, start.path).catch(() => ({ error: 'library-search-failed' }));
          if (!live) {
            return;
          }
          candidates.push(...('error' in found ? [] : found.hits.slice(0, 3)));
        }
        for (const hit of candidates) {
          const read = await pairBridge.readLibraryFile(hit.path).catch(() => ({ error: 'library-read-failed' }));
          if (!live) {
            return;
          }
          if (!('error' in read) && !read.binary && read.text !== null) {
            setLibrary({ path: hit.path, line: hit.line });
            setFile({ kind: 'text', lines: read.text.split(/\r?\n/) });
            return;
          }
        }
        setFile({ kind: 'missing' });
      };
      void loadLibrary();
      return () => {
        live = false;
      };
    }
    const load = async (): Promise<void> => {
      if (start.workspaceRepository !== undefined) {
        if (pairBridge === undefined) {
          setFile({ kind: 'missing' });
          return;
        }
        const read = await pairBridge.readWorkspaceFile(start.workspaceRepository, start.path).catch((reason: unknown) => ({
          error: reason instanceof Error ? reason.message : String(reason),
        }));
        if (!live) {
          return;
        }
        setFile('error' in read ? { kind: 'failed', error: read.error } : read.binary ? { kind: 'binary' } : read.text === null ? { kind: 'missing' } : { kind: 'text', lines: read.text.split(/\r?\n/) });
        return;
      }
      if (pairBridge !== undefined && pairReview !== null) {
        const fromPair = await pairBridge.readFile(pairReview, start.side, start.path).catch((reason: unknown) => ({
          error: reason instanceof Error ? reason.message : String(reason),
        }));
        if (!live) {
          return;
        }
        if ('error' in fromPair) {
          setFile({ kind: 'failed', error: fromPair.error });
          return;
        }
        if (fromPair.binary) {
          setFile({ kind: 'binary' });
          return;
        }
        if (fromPair.text === null) {
          setFile({ kind: 'missing' });
          return;
        }
        setFile({ kind: 'text', lines: fromPair.text.split(/\r?\n/) });
        return;
      }
      const outcome = await review.readFile(start.side, start.path);
      if (live) {
        setFile(outcome);
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [review, pairBridge, pairReview, start]);

  useEffect(() => {
    if (discussion === undefined) {
      return;
    }
    return discussion.onEvent((event: ReviewDiscussionEvent) => {
      if (
        event.kind === 'message' &&
        event.message.role === 'answer' &&
        event.message.questionId !== undefined &&
        (event.message.questionId === questionIdRef.current || event.message.questionId === walkQuestionIdRef.current)
      ) {
        if (event.message.questionId === questionIdRef.current) {
          setAnswer(event.message);
          setRequestingMain(false);
          setFollowingUp(false);
        } else {
          setWalkAnswer(event.message);
          setAddingWalkExplanation(false);
          setFollowingUp(false);
        }
      }
    });
  }, [discussion]);

  useEffect(() => {
    const onResize = (): void => {
      setViewportHeight(window.innerHeight);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const focusLine = library?.line ?? start?.line ?? 1;
  const codePath = library?.path ?? start?.path ?? '';
  const snippet = useMemo(() => {
    if (start === null || file === null || file.kind !== 'text') {
      return null;
    }
    const from = Math.max(1, focusLine - 20);
    // The whole definition, however long, plus a few lines of context after it.
    const end = definitionEndOf(codePath, file.lines, focusLine);
    const to = Math.min(file.lines.length, end === null ? focusLine + 40 : Math.max(end + 5, focusLine + 10));
    return { from, rows: file.lines.slice(from - 1, to) };
  }, [start, file, focusLine, codePath]);
  const snippetTokens = useMemo(() => (start === null || snippet === null ? null : highlightLines(snippet.rows, codePath)), [start, snippet, codePath]);
  const mainAnswerText = answer?.text.trim() ?? '';
  const mainAnswerReady = answer !== null && mainAnswerText !== '' && mainAnswerText !== '...';
  const walkAnswerText = walkAnswer?.text.trim() ?? '';
  const walkAnswerReady = walkAnswer !== null && walkAnswerText !== '' && walkAnswerText !== '...';
  const docs = start === null ? null : docsLinksOf(start);
  /**
   * The walk steps that cover the definition shown, most relevant first; `null` when that is
   * unknown. A step that has the definition as one of its places comes before one that only
   * cites it as evidence; one covering its first line before one pointing into its body; one
   * in the walk the peek came from before another walk's; then the walks' own order.
   */
  const coveringSteps: readonly CoveringStep[] | null = (() => {
    if (start === null) {
      return null;
    }
    if (start.library === true || library !== null || start.definitionResolved === false || start.workspaceRepository !== undefined) {
      return [];
    }
    if (start.walkRefs === undefined) {
      return start.inWalk === false ? [] : null;
    }
    if (file === null) {
      return null;
    }
    // The whole definition, header to closing line: a walk usually points into its body.
    const end = file.kind === 'text' ? (definitionEndOf(start.path, file.lines, start.line) ?? start.line) : start.line;
    return coveringStepsOf(start, end);
  })();
  /** The covering steps grouped by walk, the group of the most relevant step first. */
  const coveringGroups = (() => {
    const groups = new Map<string, CoveringStep[]>();
    for (const step of coveringSteps ?? []) {
      groups.set(step.walkId, [...(groups.get(step.walkId) ?? []), step]);
    }
    return [...groups.entries()].map(([walkId, steps]) => ({ walkId, walkTitle: steps[0]?.text?.walkTitle ?? '', steps }));
  })();
  const [openSteps, setOpenSteps] = useState<ReadonlySet<string>>(new Set());
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    // The most relevant step is open when Peek shows the definition; the rest show their summary.
    const first = coveringSteps?.[0];
    const at = start === null ? null : `${start.side}\0${start.path}\0${String(start.line)}`;
    if (first === undefined || at === null || openedFor.current === at) {
      return;
    }
    openedFor.current = at;
    setOpenSteps(new Set([first.id]));
  }, [coveringSteps, start]);
  const toggleStep = (id: string): void => {
    setOpenSteps((value) => {
      const next = new Set(value);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  };
  const peekHintDescribe = useRef<(hit: PeekHintHit) => Promise<readonly string[]>>(() => Promise.resolve([]));
  const peekHint = usePeekHint(rootRef, (hit) => peekHintDescribe.current(hit));
  const [stepHover, setStepHover] = useState<string | null>(null);
  useEffect(() => {
    if (stepHover === null) {
      return;
    }
    codePaneRef.current?.querySelector('.rv-peek-line-step')?.scrollIntoView({ block: 'nearest' });
  }, [stepHover]);
  const [stepNote, setStepNote] = useState<string | null>(null);
  // The hovered step's lines; else those of the steps unfolded, so it shows which part each explains.
  const hoveredRanges =
    coveringSteps?.find((step) => step.id === stepHover)?.ranges ??
    (coveringSteps === null ? null : coveringSteps.filter((step) => openSteps.has(step.id)).flatMap((step) => step.ranges));
  const showWalkStep = (step: { readonly id: string; readonly placeIndex: number }): void => {
    if (pairBridge === undefined || pairReview === null || start === null) {
      return;
    }
    const definitionPath = start.walkDefinitionPath;
    if (definitionPath === undefined) {
      setStepNote('This Peek does not know which code walk the step belongs to.');
      return;
    }
    setStepNote(null);
    void pairBridge
      .showWalkStep(pairReview, definitionPath, { stepId: step.id, placeIndex: step.placeIndex, from: `Peek: ${start.symbol}` })
      .then((answer) => setStepNote(answer.ok ? null : answer.note))
      .catch((reason: unknown) => setStepNote(reason instanceof Error ? reason.message : String(reason)));
  };
  const profileWords = WORDS.en.profiles;
  const walkPresentation =
    start?.presentation?.walkProfile === undefined || start.presentation.walkVersion === undefined
      ? undefined
      : { profile: start.presentation.walkProfile, version: start.presentation.walkVersion };
  const definitionInWalk: boolean | null = coveringSteps === null ? (start?.inWalk ?? null) : coveringSteps.length > 0;
  const sideCommit = start === null || pairCommits === null ? null : (start.side === 'base' ? pairCommits.base : pairCommits.target).slice(0, 7);
  const codeHeight = useMemo(() => {
    if (snippet === null) {
      return 240;
    }
    const wanted = 30 + snippet.rows.length * 22;
    const max = Math.max(260, viewportHeight - 190);
    return Math.max(240, Math.min(wanted, max));
  }, [snippet, viewportHeight]);

  useEffect(() => {
    if (start === null || snippet === null) {
      return;
    }
    const targetKey = `${start.side}:${codePath}:${String(focusLine)}:${start.symbol}`;
    if (autosizeState.current.key !== targetKey) {
      autosizeState.current = { key: targetKey, attempts: 0 };
    }
    if (autosizeState.current.attempts >= PEEK_AUTOSIZE_MAX_ATTEMPTS) {
      return;
    }
    const codeHeightWanted = 30 + snippet.rows.length * 22;
    const rightWidth = clampExplanationWidth(liveWidth);
    let desiredWidth = window.outerWidth;
    const codeWidthNow = codePaneRef.current?.clientWidth ?? null;
    const codeOverflowNow = codePaneRef.current === null ? 0 : Math.max(0, Math.ceil(codePaneRef.current.scrollWidth - codePaneRef.current.clientWidth));
    const rightWidthNow = rightPaneRef.current === null ? null : Math.round(rightPaneRef.current.getBoundingClientRect().width);
    if (codeOverflowNow > 0 || codeWidthNow === null) {
      desiredWidth += codeOverflowNow + 40;
    }
    if (rightWidthNow !== null) {
      desiredWidth += Math.max(0, rightWidth - rightWidthNow);
    } else {
      desiredWidth += rightWidth + PEEK_DIVIDER_PX + PEEK_CHROME_PX;
    }
    const desiredHeight = Math.max(760, 170 + codeHeightWanted);
    const width = Math.min(window.screen.availWidth, Math.max(1280, Math.round(desiredWidth)));
    const height = Math.min(window.screen.availHeight, desiredHeight);
    if (codeOverflowNow === 0 && Math.abs(width - window.outerWidth) <= 1 && Math.abs(height - window.outerHeight) <= 1) {
      autosizeState.current.attempts = PEEK_AUTOSIZE_MAX_ATTEMPTS;
      return;
    }
    autosizeState.current.attempts += 1;
    if (typeof review?.resize === 'function') {
      void review.resize(width, height).catch(() => undefined);
    } else {
      window.resizeTo(width, height);
    }
    const pulseTimer = setTimeout(() => setAutosizePulse((value) => value + 1), 90);
    return () => clearTimeout(pulseTimer);
  }, [start, snippet, liveWidth, review, viewportHeight, autosizePulse, codePath, focusLine]);

  const clampWidth = useCallback((value: number): number => clampExplanationWidth(value), []);

  const onExplanationWidth = useCallback(
    (next: number): void => {
      if (review === undefined) {
        return;
      }
      const clamped = clampWidth(next);
      setLiveWidth(clamped);
      void review
        .getPreferences()
        .catch(() => DEFAULT_PREFERENCES)
        .then((kept) => {
          return review.setPreferences(inPreferenceOrder({ ...kept, explanationWidth: clamped }) as unknown as ReviewPreferences);
        })
        .catch(() => undefined);
    },
    [review, clampWidth],
  );

  const takeSelection = useCallback((menuAt: { readonly x: number; readonly y: number } | null): string | null => {
    const selection = rootRef.current?.ownerDocument.getSelection() ?? null;
    if (selection === null || selection.isCollapsed) {
      if (menuAt === null) {
        setQuoteOffer(null);
      }
      return null;
    }
    const text = selection.toString().replace(/\s+/g, ' ').trim().slice(0, 300);
    if (text === '') {
      if (menuAt === null) {
        setQuoteOffer(null);
      }
      return null;
    }
    const range = selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const rect = range?.getBoundingClientRect();
    if (rect === undefined) {
      setQuoteOffer(null);
      return text;
    }
    setSelected(text);
    setQuoteOffer(menuAt === null ? { x: rect.right, y: rect.bottom, menu: false } : { ...menuAt, menu: true });
    return text;
  }, []);

  // Where a symbol is defined in the reviewed revision, read from Git through the review's pair.
  const definitionLookup = useMemo((): DefinitionLookup | null => {
    if (pairBridge === undefined || pairReview === null) {
      return null;
    }
    const files = new Map<string, Promise<readonly string[] | null>>();
    return {
      searchPair: (side, symbol) => pairBridge.searchPair(pairReview, side, symbol),
      searchWorkspace: (symbol) => pairBridge.searchWorkspaceSymbol(pairReview, symbol),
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
            .readFile(pairReview, side, path)
            .then((answer) => ('error' in answer || answer.binary || answer.text === null ? null : answer.text.split(/\r?\n/)))
            .catch(() => null);
          files.set(at, read);
        }
        return read;
      },
      librarySearch: (symbol, fromPath) => pairBridge.librarySearch(symbol, fromPath),
    };
  }, [pairBridge, pairReview]);
  const described = useRef(new Map<string, Promise<readonly string[]>>());
  const describeSymbol = useCallback(
    (hit: PeekHintHit): Promise<readonly string[]> => {
      // In installed library source only the hint itself: its definitions are not reviewed.
      if (definitionLookup === null || library !== null || start?.library === true || start?.workspaceRepository !== undefined) {
        return Promise.resolve([]);
      }
      const at = `${hit.side}\0${hit.path}\0${hit.symbol}`;
      let lines = described.current.get(at);
      if (lines === undefined) {
        lines = describeDefinitions(definitionLookup, hit.side, hit.path, hit.symbol, start?.walkRefs ?? []);
        described.current.set(at, lines);
      }
      return lines;
    },
    [definitionLookup, library, start],
  );
  peekHintDescribe.current = describeSymbol;

  const openPeekFromHit = useCallback(
    async (
      clicked: { readonly side: RevisionSide; readonly path: string; readonly line: number; readonly symbol: string },
      at: { readonly x: number; readonly y: number } | null = null,
    ): Promise<boolean> => {
      setDefinitionPick(null);
      if (pairBridge === undefined || pairReview === null) {
        return false;
      }
      const symbol = firstSymbolOf(clicked.symbol);
      if (symbol === null) {
        return false;
      }
      const open = async (site: { readonly path: string; readonly line: number; readonly repository?: string } | null, inLibrary: boolean): Promise<boolean> => {
        const path = site?.path ?? clicked.path;
        const line = site?.line ?? clicked.line;
        const resolved = site !== null;
        const workspaceRepository = site?.repository;
        const answer = await pairBridge.openPeek(pairReview, {
          side: clicked.side,
          path,
          line,
          symbol,
          definitionResolved: resolved,
          docsQuery: symbol,
          ...(start?.walkRefs === undefined
            ? {}
            : {
                walkRefs: start.walkRefs,
                ...(start.walkDefinitionPath === undefined ? {} : { walkDefinitionPath: start.walkDefinitionPath }),
                inWalk: !inLibrary && workspaceRepository === undefined && resolved && start.walkRefs.some((ref) => ref.side === clicked.side && ref.path === path && line >= ref.start && line <= ref.end),
              }),
          ...(start?.walkContext === undefined ? {} : { walkContext: start.walkContext }),
          ...(start?.walkId === undefined ? {} : { walkId: start.walkId }),
          ...(start?.stepId === undefined ? {} : { stepId: start.stepId }),
          ...(inLibrary ? { library: true } : {}),
          ...(workspaceRepository === undefined ? {} : { workspaceRepository }),
          ...(start?.walkSteps === undefined ? {} : { walkSteps: start.walkSteps }),
          presentation: { ...(start?.presentation ?? {}), profile },
          from: {
            side: clicked.side,
            path: clicked.path,
            line: clicked.line,
            ...(library === null && start?.workspaceRepository !== undefined ? { repository: start.workspaceRepository } : {}),
          },
        });
        if (!answer.ok) {
          setError(answer.note);
        }
        return answer.ok;
      };
      // In installed library source: only that file, never the review's or the workspace's.
      if (library !== null) {
        const local = start !== null && file !== null && file.kind === 'text' && clicked.path === library.path ? functionLineOf(clicked.path, file.lines, symbol, clicked.line) : null;
        return open(local === null ? null : { path: clicked.path, line: local }, local !== null);
      }
      if (definitionLookup !== null) {
        let sites = await definitionSitesOf(definitionLookup, clicked.side, clicked.path, symbol);
        // From another workspace repository's file, that repository's own definitions only.
        if (start?.workspaceRepository !== undefined) {
          const own = sites.filter((each) => each.repository === start.workspaceRepository);
          sites = own.length > 0 ? own : sites;
        }
        if (sites.length > 1) {
          const walkRefs = start?.walkRefs ?? [];
          setDefinitionPick({
            at: at ?? { x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 3) },
            symbol,
            choices: definitionChoicesOf(
              sites,
              clicked.side,
              clicked.path,
              walkRefs,
              new Set(start?.stepId === undefined ? [] : [start.stepId]),
              new Set(
                start?.walkId === undefined
                  ? []
                  : walkRefs.flatMap((ref) => (ref.walkId === start.walkId && ref.stepId !== undefined ? [ref.stepId] : [])),
              ),
            ),
            open: (site) => {
              setDefinitionPick(null);
              void open(site, false);
            },
          });
          return true;
        }
        if (sites.length === 1) {
          return open(sites[0] ?? null, false);
        }
      }
      if (start !== null && file !== null && file.kind === 'text' && clicked.path === start.path && clicked.side === start.side) {
        const local = functionLineOf(clicked.path, file.lines, symbol, clicked.line);
        if (local !== null) {
          return open({ path: clicked.path, line: local, ...(start.workspaceRepository === undefined ? {} : { repository: start.workspaceRepository }) }, false);
        }
      }
      return open(null, false);
    },
    [pairBridge, pairReview, file, start, library, definitionLookup, profile],
  );

  const sendInitialExplanation = (): void => {
    if (discussion === undefined || start === null || requestingMain || followingUp) {
      return;
    }
    // A new explanation in the profile it was in, or the first in a newly chosen one.
    const again = answer !== null && mainAnswerReady && answerProfile === profile;
    const asked = profile;
    setRequestingMain(true);
    setError(null);
    explainRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    void discussion
      .send({
        question: peekQuestionOf(
          start,
          library,
          file !== null && file.kind === 'text' && library === null ? definitionEndOf(start.path, file.lines, start.line) : null,
          coveringSteps ?? [],
        ),
        subject: { kind: 'away', location: { side: start.side, path: workspacePathOf(start), start: start.line, end: start.line } },
        selection: null,
        peek: {
          profile: asked,
          mode: again ? 'regenerate' : 'present',
          ...(again && answer !== null ? { shown: [{ label: `The previous ${WORDS.en.profiles.name[asked]} explanation of this peek`, text: answer.text }] } : {}),
        },
      })
      .then((outcome) => {
        if (outcome.kind === 'sent') {
          questionIdRef.current = outcome.questionId;
          setQuestionId(outcome.questionId);
          setAnswer(null);
          setAnswerProfile(asked);
        } else {
          setRequestingMain(false);
          setError(outcome.error);
        }
      })
      .catch((reason: unknown) => {
        setRequestingMain(false);
        setError(reason instanceof Error ? reason.message : String(reason));
      });
  };

  const openDocs = (kind: 'official' | 'web'): void => {
    if (docs === null || window.dspatchHost === undefined) {
      return;
    }
    const url = kind === 'official' ? docs.official : docs.web;
    void window.dspatchHost.openLink(url).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  };

  const addWalkExplanation = (): void => {
    if (discussion === undefined || start === null || addingWalkExplanation) {
      return;
    }
    setAddingWalkExplanation(true);
    const context = (start.walkContext ?? '').trim();
    const prompt = [
      `Write a walk-style explanation for "${start.symbol}" at ${start.path}:${String(start.line)} (${start.side === 'base' ? 'From' : 'To'}).`,
      'Use this format with short sections:',
      '1) Summary',
      '2) What changes (or what this code does if unchanged)',
      '3) Why it matters for this review',
      '4) Evidence and checks',
      context === '' ? '' : `Context from existing walks:\n${context}`,
    ]
      .filter((line) => line !== '')
      .join('\n\n');
    void discussion
      .send({
        question: prompt,
        subject: { kind: 'away', location: { side: start.side, path: workspacePathOf(start), start: start.line, end: start.line } },
        selection: null,
      })
      .then((outcome) => {
        if (outcome.kind === 'sent') {
          walkQuestionIdRef.current = outcome.questionId;
          setWalkQuestionId(outcome.questionId);
          setWalkAnswer(null);
        } else {
          setError(outcome.error);
          setAddingWalkExplanation(false);
        }
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
        setAddingWalkExplanation(false);
      });
  };

  const sendFollowUp = (kind: 'more' | 'simpler' | 'explain' | 'ask', of: 'main' | 'walk'): void => {
    if (discussion === undefined || start === null || followingUp) {
      return;
    }
    const source = of === 'walk' ? walkAnswer : answer;
    if ((kind === 'more' || kind === 'simpler') && source === null) {
      return;
    }
    const quote = selectedText();
    const question =
      kind === 'more'
        ? `Tell me more about your previous explanation of "${start.symbol}" and tie it to the review risk and verification.`
        : kind === 'simpler'
          ? `Explain your previous explanation of "${start.symbol}" more simply, with fewer concepts at once.`
          : kind === 'explain'
            ? quote === ''
              ? ''
              : `Explain this, in the context of "${start.symbol}": "${quote}"`
            : askDraft.trim();
    if (question === '') {
      return;
    }
    setFollowingUp(true);
    if (kind === 'ask') {
      setAsking(false);
      setAskDraft('');
    }
    void discussion
      .send({
        question,
        subject: { kind: 'away', location: { side: start.side, path: workspacePathOf(start), start: start.line, end: start.line } },
        selection: null,
        ...(kind === 'simpler' && source !== null ? { simplify: { answerId: source.id } } : {}),
        // The main explanation's deepenings stay in the profile it was written in.
        ...(of === 'main' && answerProfile !== null && source !== null && (kind === 'more' || kind === 'explain')
          ? { peek: { profile: answerProfile, mode: kind, shown: [{ label: `The ${WORDS.en.profiles.name[answerProfile]} explanation of this peek`, text: source.text }] } }
          : {}),
      })
      .then((outcome) => {
        if (outcome.kind !== 'sent') {
          setError(outcome.error);
          setFollowingUp(false);
          return;
        }
        if (of === 'walk') {
          walkQuestionIdRef.current = outcome.questionId;
          setWalkQuestionId(outcome.questionId);
          setWalkAnswer(null);
        } else {
          questionIdRef.current = outcome.questionId;
          setQuestionId(outcome.questionId);
          setAnswer(null);
        }
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
        setFollowingUp(false);
      });
  };

  return (
    <div
      ref={rootRef}
      className="rv rv-peek"
      data-ev="peek-root"
      {...peekHint.handlers}
      style={
        {
          '--rv-right-width': `${String(liveWidth)}px`,
        } as CSSProperties
      }
      onMouseUp={(event) => {
        if (event.button === 0 && !(event.target as Element).closest('[data-ev="walk-quote-offer"]')) {
          setTimeout(() => takeSelection(null), 0);
        }
      }}
      onContextMenu={(event) => {
        const at = { x: event.clientX, y: event.clientY };
        const selection = rootRef.current?.ownerDocument.getSelection();
        if (selection?.isCollapsed === false) {
          if (takeSelection(at) !== null) {
            event.preventDefault();
          }
          return;
        }
        const hit = rootRef.current === null ? null : symbolPointInCode(rootRef.current, at);
        if (hit !== null) {
          event.preventDefault();
          void openPeekFromHit(hit, at);
        }
      }}
      onKeyUp={(event) => {
        if (event.shiftKey && !event.ctrlKey) {
          takeSelection(null);
        }
      }}
    >
      {quoteOffer !== null && selected !== '' && (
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
            title={`Explain this: "${selected.slice(0, 80)}"`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setQuoteOffer(null);
              void sendFollowUp('explain', walkAnswerReady ? 'walk' : 'main');
            }}
          >
            Explain this
          </button>
          <button
            type="button"
            role={quoteOffer.menu ? 'menuitem' : undefined}
            title="Write your own question about exactly what is selected"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setQuoteOffer(null);
              setAskDraft((draft) => (draft.trim() === '' ? selected : draft));
              setAskTarget(walkAnswerReady ? 'walk' : 'main');
              setAsking(true);
            }}
          >
            Ask about this…
          </button>
        </div>
      )}
      {peekHint.view}
      {definitionPick !== null && (
        <DefinitionPicker
          at={definitionPick.at}
          symbol={definitionPick.symbol}
          choices={definitionPick.choices}
          onPick={(choice) => definitionPick.open(choice.site)}
          onClose={closeDefinitionPick}
        />
      )}
      <header className="rv-peek-head">
        <h1>Peek: {start?.symbol ?? 'symbol'}</h1>
        {start !== null && (
          <>
            <p className="rv-sub rv-peek-where">
              {library !== null ? (
                <>
                  Installed library source (not part of this review): <span title={library.path}>{library.path}</span>, line {String(library.line)}
                </>
              ) : start.workspaceRepository !== undefined ? (
                <>
                  Workspace repository {repositoryName(start.workspaceRepository)} (not part of this review): <span title={workspacePathOf(start)}>{start.path}</span>, line{' '}
                  {String(start.line)} — working copy
                </>
              ) : start.definitionResolved === false ? (
                file === null ? (
                  <>Looking for the definition in installed library source…</>
                ) : (
                  <>Definition not found. Selected at {start.path}, line {String(start.line)}</>
                )
              ) : (
                <>
                  {start.path}, line {String(start.line)} — as of {start.side === 'base' ? 'From' : 'To'}
                  {sideCommit === null ? '' : ` (${sideCommit})`}, {start.side === 'base' ? 'before' : 'after'} the change
                </>
              )}
            </p>
            {(coveringSteps === null || coveringSteps.length === 0) && (
              <p className="rv-sub rv-peek-walk-state">
                {library !== null || start.library === true
                  ? 'Library code — not reviewed in any code walk'
                  : start.workspaceRepository !== undefined
                    ? 'Another workspace repository — not reviewed in any code walk'
                    : definitionInWalk === true
                      ? 'Definition is covered by a code walk step'
                      : definitionInWalk === false
                        ? 'Definition is not covered by any code walk step'
                        : 'Code walk coverage of the definition is unknown'}
              </p>
            )}
          </>
        )}
      </header>
      {error !== null && <p className="rv-note">{error}</p>}
      <div className="rv-peek-body">
        <section className="rv-pane rv-peek-code" data-ev="peek-code" ref={codePaneRef} style={{ height: `${String(codeHeight)}px` }}>
          {file === null && <p className="rv-sub">Loading code…</p>}
          {file !== null && file.kind === 'failed' && <p className="rv-note">{file.error}</p>}
          {file !== null && file.kind === 'missing' && <p className="rv-sub">Definition was not found in the reviewed source, the workspace repositories, or installed library/system source on this machine.</p>}
          {file !== null && file.kind === 'binary' && <p className="rv-sub">Code is unavailable in this file type.</p>}
          {snippet !== null && (
            <pre className="rv-peek-pre">
              {snippet.rows.map((line, index) => {
                const row = snippet.from + index;
                const mark = start !== null && row === focusLine ? '>' : ' ';
                const stepLine = hoveredRanges !== null && hoveredRanges.some(([from, to]) => row >= from && row <= to);
                return (
                  <div key={row} className={`rv-peek-line${stepLine ? ' rv-peek-line-step' : ''}`} data-sel-side={start?.side} data-sel-path={codePath} data-sel-line={String(row)}>
                    <span className="rv-peek-gutter">
                      {mark} {String(row).padStart(5, ' ')}
                    </span>
                    <code className="rv-peek-code-text">
                      <TokensView tokens={snippetTokens?.[index]} />
                      {line === '' ? ' ' : ''}
                    </code>
                  </div>
                );
              })}
            </pre>
          )}
        </section>
        <div
          className="rv-divider rv-peek-divider"
          role="separator"
          aria-orientation="vertical"
          aria-label="Width of the explanation"
          aria-valuenow={liveWidth}
          aria-valuemin={EXPLANATION_WIDTH.min}
          aria-valuemax={EXPLANATION_WIDTH.max}
          tabIndex={0}
          data-ev="peek-divider"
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
        <aside className="rv-right rv-peek-right" data-ev="peek-right-panel" ref={rightPaneRef}>
          {coveringSteps !== null && coveringSteps.length > 0 && (
            <section className="rv-pane rv-peek-explain rv-peek-walk-panel" data-ev="peek-walk-panel">
              <h2>From the code walk</h2>
              <p className="rv-sub">
                The definition is covered by {coveringSteps.length === 1 ? 'one walk step' : `${String(coveringSteps.length)} walk steps`}. Their prepared explanations are written
                for reading the walk in order.
              </p>
              {coveringGroups.map((group) => (
                <div key={group.walkId} className="rv-peek-walk-group" data-ev="peek-walk-group">
                  <div className="rv-peek-walk-group-title">
                    {group.walkId}
                    {group.walkTitle === '' ? '' : ` · ${group.walkTitle}`}
                    {start?.walkId === group.walkId ? <span className="rv-peek-walk-here"> (the walk you came from)</span> : null}
                  </div>
                  {group.steps.map((step) => {
                    const open = openSteps.has(step.id);
                    const text = step.text;
                    return (
                      <div
                        key={step.id}
                        className={`rv-peek-walk-entry${stepHover === step.id ? ' rv-peek-walk-step-on' : ''}${open ? ' rv-peek-walk-entry-open' : ''}`}
                        data-ev="peek-walk-step"
                        onMouseEnter={() => setStepHover(step.id)}
                        onMouseLeave={() => setStepHover((value) => (value === step.id ? null : value))}
                      >
                        <div className="rv-peek-walk-entry-head">
                          <button
                            type="button"
                            className="rv-peek-walk-toggle"
                            data-ev="peek-walk-step-toggle"
                            aria-expanded={open}
                            disabled={text === null}
                            title={text === null ? 'This step\'s explanation was not sent to Peek' : open ? 'Fold the step\'s explanation' : 'Unfold the step\'s explanation here'}
                            onClick={() => toggleStep(step.id)}
                            onFocus={() => setStepHover(step.id)}
                            onBlur={() => setStepHover((value) => (value === step.id ? null : value))}
                          >
                            <span className="rv-peek-walk-caret" aria-hidden="true">
                              {open ? '▾' : '▸'}
                            </span>
                            <strong>{step.id}</strong>
                            {step.title === '' ? '' : ` ${step.title}`}
                          </button>
                          <button
                            type="button"
                            className="rv-link rv-peek-walk-step-go"
                            data-ev="peek-walk-step-show"
                            title={`Show ${step.id} in the code walk window (you get a Back button there)`}
                            onClick={() => showWalkStep(step)}
                          >
                            Show in walk →
                          </button>
                        </div>
                        <div className="rv-sub rv-peek-walk-meta">
                          line{step.start === step.end ? ` ${String(step.start)}` : `s ${String(step.start)}–${String(step.end)}`}
                          {step.place ? '' : ' · cited as evidence'}
                          {open && text !== null ? ` · step ${String(text.index)} of ${String(text.count)} in ${text.walkId}, written to be read in order` : ''}
                        </div>
                        {!open && text !== null && text.summary !== '' && (
                          <p className="rv-peek-walk-summary">
                            <Inline text={text.summary} />
                          </p>
                        )}
                        {open && text !== null && (
                          <div className="rv-peek-walk-text" data-ev="peek-walk-step-text">
                            <PreparedStepExplanation
                              summary={text.summary}
                              body={text.body}
                              why={text.why}
                              details={text.details}
                              whyTitle={WORDS.en.whyItMatters}
                              origin={`the prepared explanation of step ${step.id}`}
                              walkPresentation={walkPresentation}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
              {stepNote !== null && <p className="rv-note">{stepNote}</p>}
            </section>
          )}
          <section className="rv-pane rv-peek-explain" data-ev="peek-explanation" ref={explainRef}>
            <h2>{start?.from !== undefined ? 'Explanation for this peek' : 'Agent explanation'}</h2>
            <div className="rv-explanation-bar rv-peek-profile-bar" data-ev="peek-profile-bar" data-profile={profile}>
              <div className="rv-explanation-bar-row">
                <label className="rv-profile-choice" title={profileWords.description[profile]}>
                  <span className="rv-section-title">{profileWords.label}</span>{' '}
                  <select data-ev="presentation-profile" value={profile} disabled={requestingMain} onChange={(event) => setProfile(isPublicProfile(event.currentTarget.value) ? event.currentTarget.value : profile)}>
                    {PUBLIC_PROFILES.map((id) => (
                      <option key={id} value={id} title={profileWords.description[id]}>
                        {profileWords.name[id]}
                      </option>
                    ))}
                  </select>
                </label>
                {mainAnswerReady && (
                  <button type="button" className="rv-quiet" data-ev="peek-regenerate" disabled={requestingMain || followingUp} onClick={sendInitialExplanation}>
                    {answerProfile === profile ? profileWords.regenerate(profileWords.name[profile]) : `Explain as ${profileWords.name[profile]}`}
                  </button>
                )}
              </div>
              <div className="rv-profile-line rv-sub">
                {requestingMain ? (
                  <span role="status">
                    <span className="rv-profile-spinner" aria-hidden="true" /> {profileWords.writing(profileWords.name[profile])}
                  </span>
                ) : mainAnswerReady && answerProfile !== null ? (
                  `The ${profileWords.name[answerProfile]} explanation of this peek`
                ) : (
                  profileWords.description[profile]
                )}
              </div>
            </div>
            {!mainAnswerReady ? (
              <>
                <p className="rv-sub">
                  {requestingMain
                    ? 'The explanation appears here when it is written.'
                    : library !== null
                      ? 'Definition found in installed library/system source. No explanation generated yet.'
                      : start?.definitionResolved === false
                        ? 'Definition was not found in reviewed, workspace, or installed library source. You can generate a best-effort explanation (lower confidence, based on call site/context), or search documentation.'
                        : start?.from !== undefined
                          ? `Not generated yet. It is tailored to where you peeked from (${start.from.path}:${String(start.from.line)}${start.stepId === undefined ? '' : `, step ${start.stepId}`})${coveringSteps !== null && coveringSteps.length > 0 ? ' and builds on the walk steps above instead of repeating them' : ''}.`
                          : 'No explanation generated yet.'}
                </p>
                {start?.definitionResolved === false && library === null && file !== null && docs !== null && (
                  <div className="rv-step-actions-row">
                    <button type="button" className="rv-quiet" onClick={() => openDocs('official')}>
                      Search official docs
                    </button>
                    <button type="button" className="rv-quiet" onClick={() => openDocs('web')}>
                      Search web docs
                    </button>
                  </div>
                )}
                <div className="rv-step-actions-row">
                  <button type="button" onClick={sendInitialExplanation} disabled={requestingMain || start === null}>
                    {requestingMain
                      ? 'Generating…'
                      : start?.definitionResolved === false && library === null
                        ? `Generate best-effort ${profileWords.name[profile]} explanation (no local definition)`
                        : start?.from !== undefined
                          ? `Generate ${profileWords.name[profile]} explanation for this peek`
                          : `Generate ${profileWords.name[profile]} explanation`}
                  </button>
                </div>
              </>
            ) : (
              <div className="rv-profile-explanation rv-explanation rv-reading" data-ev="peek-profile-explanation" {...(answerProfile === null ? {} : { 'data-profile': answerProfile })}>
                <DiscussionAnswer answer={answer} onShow={() => undefined} />
              </div>
            )}
            {mainAnswerReady && (
              <>
                <ExplanationActionsRow
                  waiting={followingUp}
                  selectedText={selected}
                  moreLabel="Tell me more"
                  simplerLabel="Explain more simply"
                  explainThisLabel="Explain this"
                  askLabel="Ask about this…"
                  askTitle="Ask your own follow-up question about this symbol"
                  selectFirstTitle="Select text first"
                  onMore={() => sendFollowUp('more', 'main')}
                  onSimpler={() => sendFollowUp('simpler', 'main')}
                  onExplainThis={() => sendFollowUp('explain', 'main')}
                  onAsk={() => {
                    setAskTarget('main');
                    setAsking(true);
                  }}
                />
                {asking && askTarget === 'main' && (
                  <div className="rv-peek-ask">
                    <textarea value={askDraft} placeholder="Ask about this symbol…" onChange={(event) => setAskDraft(event.target.value)} />
                    <div className="rv-step-actions-row">
                      <button type="button" onClick={() => sendFollowUp('ask', askTarget)} disabled={askDraft.trim() === '' || followingUp}>
                        Send
                      </button>
                      <button type="button" className="rv-quiet" onClick={() => setAsking(false)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
          {start !== null && start.inWalk === false && (
            <section className="rv-pane rv-peek-explain" data-ev="peek-walk-add">
              <h2>Not in any code walk</h2>
              <p className="rv-sub">This symbol is not covered by the current walk references. You can generate an optional walk-style explanation on demand.</p>
              <div className="rv-step-actions-row">
                <button type="button" onClick={addWalkExplanation} disabled={addingWalkExplanation}>
                  {addingWalkExplanation ? 'Generating…' : 'Generate code-walk style explanation'}
                </button>
              </div>
              {walkAnswer === null ? null : !walkAnswerReady ? (
                <p className="rv-sub">Generating walk-style explanation…</p>
              ) : (
                <>
                  <DiscussionAnswer answer={asAnswer(walkAnswer.text, walkAnswer.questionId ?? 'peek-walk')} onShow={() => undefined} />
                  <ExplanationActionsRow
                    waiting={followingUp}
                    selectedText={selected}
                    moreLabel="Tell me more"
                    simplerLabel="Explain more simply"
                    explainThisLabel="Explain this"
                    askLabel="Ask about this…"
                    askTitle="Ask your own follow-up question about this walk-style explanation"
                    selectFirstTitle="Select text first"
                    onMore={() => sendFollowUp('more', 'walk')}
                    onSimpler={() => sendFollowUp('simpler', 'walk')}
                    onExplainThis={() => sendFollowUp('explain', 'walk')}
                    onAsk={() => {
                      setAskTarget('walk');
                      setAsking(true);
                    }}
                  />
                </>
              )}
              {asking && askTarget === 'walk' && (
                <div className="rv-peek-ask">
                  <textarea value={askDraft} placeholder="Ask about this walk-style explanation…" onChange={(event) => setAskDraft(event.target.value)} />
                  <div className="rv-step-actions-row">
                    <button type="button" onClick={() => sendFollowUp('ask', askTarget)} disabled={askDraft.trim() === '' || followingUp}>
                      Send
                    </button>
                    <button type="button" className="rv-quiet" onClick={() => setAsking(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
