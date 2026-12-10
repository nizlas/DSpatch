import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import type { DefinitionChoice } from './definition-sites';

/**
 * Where Peek should go when a symbol has several definitions and declarations: a declaration,
 * its implementation, or one of the implementations of a virtual method in subclasses. The
 * walk's own choice (covered by the step or walk the person is in) is marked and preselected.
 */
export function DefinitionPicker({
  at,
  symbol,
  choices,
  onPick,
  onClose,
}: {
  readonly at: { readonly x: number; readonly y: number };
  readonly symbol: string;
  readonly choices: readonly DefinitionChoice[];
  readonly onPick: (choice: DefinitionChoice) => void;
  readonly onClose: () => void;
}): JSX.Element {
  const first = Math.max(0, choices.findIndex((choice) => choice.current));
  const [active, setActive] = useState(first);
  const [place, setPlace] = useState<{ readonly left: number; readonly top: number }>({ left: at.x, top: at.y });
  const box = useRef<HTMLDivElement | null>(null);

  // Kept inside the window, below the pointer when it fits and above it otherwise.
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) {
      return;
    }
    const rect = element.getBoundingClientRect();
    const left = Math.max(4, Math.min(at.x, window.innerWidth - rect.width - 4));
    const below = at.y + 4;
    const top = below + rect.height <= window.innerHeight - 4 ? below : Math.max(4, at.y - rect.height - 4);
    setPlace({ left, top });
    element.focus();
  }, [at.x, at.y, choices.length]);

  useEffect(() => {
    const away = (event: MouseEvent): void => {
      if (box.current !== null && !box.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const blur = (): void => onClose();
    window.addEventListener('mousedown', away, true);
    window.addEventListener('blur', blur);
    window.addEventListener('resize', blur);
    return () => {
      window.removeEventListener('mousedown', away, true);
      window.removeEventListener('blur', blur);
      window.removeEventListener('resize', blur);
    };
  }, [onClose]);

  return (
    <div
      ref={box}
      className="rv-def-picker"
      data-ev="definition-picker"
      role="listbox"
      tabIndex={-1}
      aria-label={`Where to peek ${symbol}`}
      style={{ left: `${String(place.left)}px`, top: `${String(place.top)}px` }}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        } else if (event.key === 'ArrowDown') {
          event.preventDefault();
          setActive((value) => (value + 1) % choices.length);
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          setActive((value) => (value - 1 + choices.length) % choices.length);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          const choice = choices[active];
          if (choice !== undefined) {
            onPick(choice);
          }
        }
      }}
    >
      <div className="rv-def-picker-head">Peek {symbol} — {String(choices.length)} places</div>
      {choices.map((choice, index) => (
        <button
          key={`${choice.site.repository ?? ''}\0${choice.site.path}\0${String(choice.site.line)}`}
          type="button"
          role="option"
          aria-selected={index === active}
          className={`rv-def-picker-item${index === active ? ' rv-def-picker-active' : ''}${choice.current ? ' rv-def-picker-current' : ''}`}
          data-ev="definition-picker-item"
          onMouseEnter={() => setActive(index)}
          onClick={() => onPick(choice)}
        >
          <span className="rv-def-picker-title">
            {choice.title}
            {choice.current && <span className="rv-def-picker-badge">used by this walk</span>}
          </span>
          <span className="rv-def-picker-where">{choice.where}</span>
          <span className="rv-def-picker-steps">
            {choice.site.repository !== undefined
              ? 'Not part of this review'
              : choice.steps.length === 0
                ? 'Not in any walk step'
                : `In walk step${choice.steps.length === 1 ? '' : 's'} ${choice.steps.map((step) => step.id).join(', ')}`}
          </span>
        </button>
      ))}
    </div>
  );
}
