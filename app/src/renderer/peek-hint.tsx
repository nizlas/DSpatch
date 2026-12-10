import { useCallback, useEffect, useRef, useState } from 'react';
import type { JSX, MouseEvent as ReactMouseEvent, RefObject } from 'react';

/** A symbol under the pointer in a code row that carries `data-sel-*` (what right-click peeks). */
export interface PeekHintHit {
  readonly side: 'base' | 'target';
  readonly path: string;
  readonly line: number;
  readonly symbol: string;
}

/** Words that are never worth a Peek: control flow and built-in types of C and Python. */
const NOT_PEEKABLE = new Set([
  'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'return', 'goto', 'sizeof',
  'int', 'char', 'void', 'long', 'short', 'unsigned', 'signed', 'float', 'double', 'bool', 'const', 'static', 'extern',
  'struct', 'union', 'enum', 'typedef', 'volatile', 'inline', 'register', 'auto', 'true', 'false', 'NULL',
  'def', 'class', 'import', 'from', 'as', 'pass', 'in', 'is', 'not', 'and', 'or', 'None', 'True', 'False', 'self',
  'lambda', 'with', 'try', 'except', 'finally', 'raise', 'yield', 'async', 'await', 'elif', 'global', 'nonlocal',
]);

const SHOW_AFTER_MS = 450;

function caretAt(document: Document, x: number, y: number): { readonly node: Node; readonly offset: number } | null {
  const withCaret = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { readonly offsetNode: Node; readonly offset: number } | null;
  };
  if (typeof withCaret.caretRangeFromPoint === 'function') {
    const range = withCaret.caretRangeFromPoint(x, y);
    return range === null ? null : { node: range.startContainer, offset: range.startOffset };
  }
  if (typeof withCaret.caretPositionFromPoint === 'function') {
    const position = withCaret.caretPositionFromPoint(x, y);
    return position === null ? null : { node: position.offsetNode, offset: position.offset };
  }
  return null;
}

/** The identifier exactly under the point (not merely nearest to it), in a code row. */
function hitAt(root: HTMLElement, x: number, y: number): PeekHintHit | null {
  const caret = caretAt(root.ownerDocument, x, y);
  if (caret === null || !(caret.node instanceof Text)) {
    return null;
  }
  const row = caret.node.parentElement?.closest('[data-sel-side][data-sel-path][data-sel-line]');
  if (!(row instanceof HTMLElement) || !root.contains(row)) {
    return null;
  }
  const side = row.dataset.selSide;
  const path = row.dataset.selPath ?? '';
  const line = Number.parseInt(row.dataset.selLine ?? '', 10);
  if ((side !== 'base' && side !== 'target') || path === '' || !Number.isFinite(line) || line <= 0) {
    return null;
  }
  const text = caret.node.data;
  for (const match of text.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
    const from = match.index ?? -1;
    const to = from + match[0].length;
    if (caret.offset < from || caret.offset > to) {
      continue;
    }
    const range = root.ownerDocument.createRange();
    range.setStart(caret.node, from);
    range.setEnd(caret.node, to);
    const inside = [...range.getClientRects()].some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
    if (!inside || NOT_PEEKABLE.has(match[0])) {
      return null;
    }
    return { side, path, line, symbol: match[0] };
  }
  return null;
}

/**
 * "Right-click to peek" beside the pointer when it rests on a symbol in code, so the person
 * learns that right-click peeks. `describe` adds lines about the symbol (where it is defined
 * and which walk steps cover that); while they are looked up the hint says so.
 */
export function usePeekHint(
  root: RefObject<HTMLElement | null>,
  describe?: (hit: PeekHintHit) => Promise<readonly string[]>,
): {
  /** Spread on the element that holds the code. */
  readonly handlers: {
    readonly onMouseMove: (event: ReactMouseEvent<HTMLElement>) => void;
    readonly onMouseLeave: () => void;
    readonly onMouseDownCapture: () => void;
    readonly onScrollCapture: () => void;
    readonly onContextMenuCapture: () => void;
  };
  readonly view: JSX.Element | null;
} {
  const [shown, setShown] = useState<{ readonly x: number; readonly y: number; readonly hit: PeekHintHit; readonly extra: readonly string[] | null } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const describeRef = useRef(describe);
  describeRef.current = describe;

  const hide = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    setShown(null);
  }, []);

  const onMouseMove = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      const element = root.current;
      if (element === null || event.buttons !== 0) {
        hide();
        return;
      }
      const selection = element.ownerDocument.getSelection();
      if (selection !== null && !selection.isCollapsed) {
        hide();
        return;
      }
      const x = event.clientX;
      const y = event.clientY;
      const hit = hitAt(element, x, y);
      const now = shownRef.current;
      if (hit !== null && now !== null && now.hit.symbol === hit.symbol && now.hit.line === hit.line && now.hit.path === hit.path) {
        return;
      }
      hide();
      if (hit === null) {
        return;
      }
      timer.current = setTimeout(() => {
        timer.current = null;
        const describing = describeRef.current;
        setShown({ x, y, hit, extra: describing === undefined ? [] : null });
        if (describing !== undefined) {
          void describing(hit)
            .catch(() => ['The definition could not be looked up'])
            .then((extra) => setShown((now) => (now !== null && now.hit === hit ? { ...now, extra } : now)));
        }
      }, SHOW_AFTER_MS);
    },
    [root, hide],
  );

  useEffect(() => {
    window.addEventListener('blur', hide);
    return () => {
      window.removeEventListener('blur', hide);
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
    };
  }, [hide]);

  // Kept inside the window by its measured size, flipped above or left of the pointer if needed.
  const placed = useCallback(
    (element: HTMLDivElement | null) => {
      if (element === null || shown === null) {
        return;
      }
      const box = element.getBoundingClientRect();
      const left = shown.x + 14 + box.width > window.innerWidth - 4 ? Math.max(4, shown.x - 14 - box.width) : shown.x + 14;
      const top = shown.y + 18 + box.height > window.innerHeight - 4 ? Math.max(4, shown.y - 8 - box.height) : shown.y + 18;
      element.style.left = `${String(left)}px`;
      element.style.top = `${String(top)}px`;
    },
    [shown],
  );
  const view =
    shown === null ? null : (
      <div
        className="rv-peek-hint"
        data-ev="peek-hint"
        role="tooltip"
        ref={placed}
        style={{ left: `${String(shown.x + 14)}px`, top: `${String(shown.y + 18)}px` }}
      >
        <div>Right-click to peek</div>
        {shown.extra === null ? (
          <div className="rv-peek-hint-extra">Looking up the definition…</div>
        ) : (
          shown.extra.map((text, index) => (
            <div key={index} className={text.startsWith('    ') ? 'rv-peek-hint-extra rv-peek-hint-sub' : 'rv-peek-hint-extra'}>
              {text.trim()}
            </div>
          ))
        )}
      </div>
    );
  return {
    handlers: { onMouseMove, onMouseLeave: hide, onMouseDownCapture: hide, onScrollCapture: hide, onContextMenuCapture: hide },
    view,
  };
}
