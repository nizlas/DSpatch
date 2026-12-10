import type { RevisionSide } from '../shared/review-model';
import type { LibrarySymbolHit, PairAnswer, PairSymbolHit, WorkspaceSymbolHit } from '../shared/review-pair';

/** One place a symbol is defined or declared, with the lines it spans. */
export interface DefinitionSite {
  /** Set for another repository of the workspace (its working copy); absent for the reviewed one. */
  readonly repository?: string;
  readonly path: string;
  readonly line: number;
  readonly end: number;
  readonly kind: 'definition' | 'declaration' | 'macro' | 'type';
  /** The class it belongs to: `Owner::name` before it, or the class it is declared in. */
  readonly owner?: string;
  /** A C++ pure virtual declaration (`= 0`): an interface, implemented by subclasses. */
  readonly pure?: boolean;
}

/** A code range a walk step references (as sent to Peek). */
export interface WalkRange {
  readonly side: RevisionSide;
  readonly path: string;
  readonly start: number;
  readonly end: number;
  readonly stepId?: string;
  readonly stepTitle?: string;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isPython(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith('.py') || lower.endsWith('.pyi');
}

/** Words that, before `name(`, make it a statement (a call), not a declaration. */
const STATEMENT_WORDS = new Set(['return', 'else', 'case', 'goto', 'sizeof', 'if', 'while', 'for', 'switch', 'do', 'new', 'delete', 'throw', 'co_return', 'co_await']);

/**
 * Whether `text` starts a definition or declaration of `symbol`, and of what kind. C-family:
 * a function (its return type before it on the line or on the line above, GLib style), a
 * prototype, a `#define`, or a struct/union/enum/class/typedef. Python: `def` and `class`.
 */
function siteKindOf(path: string, text: string, symbol: string): DefinitionSite['kind'] | null {
  const name = escapeRegex(symbol);
  if (isPython(path)) {
    return new RegExp(`^\\s*(?:async\\s+)?def\\s+${name}\\b`).test(text) || new RegExp(`^\\s*class\\s+${name}\\b`).test(text) ? 'definition' : null;
  }
  if (new RegExp(`^\\s*#\\s*define\\s+${name}\\b`).test(text)) {
    return 'macro';
  }
  if (
    new RegExp(`^\\s*(?:typedef\\s+)?(?:struct|union|enum|class)\\s+${name}\\s*(?:\\{|$|:(?!:))`).test(text) ||
    new RegExp(`^\\s*typedef\\b.*\\b${name}\\s*;`).test(text) ||
    new RegExp(`^\\s*}\\s*${name}\\s*;`).test(text)
  ) {
    return 'type';
  }
  const call = new RegExp(`^(\\s*)((?:[A-Za-z_][\\w:<>]*[\\s*&]+)*)\\**(?:[A-Za-z_]\\w*(?:<[^<>()]*>)?::)*~?${name}\\s*\\(`).exec(text);
  if (call === null) {
    return null;
  }
  const indent = call[1] ?? '';
  const prefix = (call[2] ?? '').trim();
  const firstWord = prefix.split(/[\s*&]+/)[0] ?? '';
  if (STATEMENT_WORDS.has(firstWord)) {
    return null;
  }
  // `name(...)` alone is a declaration only at column 0 (GLib style, type on the line above).
  if (prefix === '' && indent !== '') {
    return null;
  }
  return 'definition';
}

/**
 * The class a site at `index` belongs to: `Owner::` written before the name, else the nearest
 * enclosing `class`/`struct` above it with less indentation (C++ and Python).
 */
function ownerOf(path: string, lines: readonly string[], index: number, symbol: string): string | undefined {
  const text = lines[index] ?? '';
  const qualified = new RegExp(`([A-Za-z_]\\w*)(?:<[^<>()]*>)?::~?${escapeRegex(symbol)}\\s*\\(`).exec(text);
  if (qualified !== null) {
    return qualified[1];
  }
  const indent = text.length - text.trimStart().length;
  if (indent === 0) {
    return undefined;
  }
  const opener = isPython(path) ? /^(\s*)class\s+([A-Za-z_]\w*)/ : /^(\s*)(?:template\s*<[^>]*>\s*)?(?:class|struct)\s+(?:[A-Z_]+\s+)?([A-Za-z_]\w*)(?!\s*;)/;
  for (let above = index - 1; above >= 0; above -= 1) {
    const line = lines[above] ?? '';
    if (line.trim() === '') {
      continue;
    }
    const lineIndent = line.length - line.trimStart().length;
    if (lineIndent >= indent) {
      continue;
    }
    const found = opener.exec(line);
    if (found !== null) {
      return found[2];
    }
    // A less indented line that opens no class (a namespace, a function) ends the search in Python;
    // in C++ only a closing brace at that level does.
    if (isPython(path) || /^\s*}/.test(line)) {
      return undefined;
    }
  }
  return undefined;
}

/** Every definition and declaration of `symbol` in one file, with the lines each spans. */
export function definitionSitesIn(path: string, lines: readonly string[], symbol: string): DefinitionSite[] {
  const sites: DefinitionSite[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const text = lines[index] ?? '';
    if (!text.includes(symbol)) {
      continue;
    }
    const kind = siteKindOf(path, text, symbol);
    if (kind === null) {
      continue;
    }
    const line = index + 1;
    if (kind === 'macro') {
      let end = line;
      while (end < lines.length && /\\\s*$/.test(lines[end - 1] ?? '')) {
        end += 1;
      }
      sites.push({ path, line, end, kind });
      continue;
    }
    const owner = ownerOf(path, lines, index, symbol);
    const withOwner = owner === undefined ? {} : { owner };
    const end = /^\s*}/.test(text) || /;\s*$/.test(text) ? line : (definitionEndOf(path, lines, line) ?? line);
    if (kind === 'type' || isPython(path)) {
      sites.push({ path, line, end, kind, ...(kind === 'type' ? {} : withOwner) });
      continue;
    }
    const span = lines.slice(index, end).join('\n');
    const body = span.includes('{');
    sites.push({ path, line, end, kind: body ? 'definition' : 'declaration', ...withOwner, ...(!body && /=\s*0\s*;/.test(span) ? { pure: true } : {}) });
  }
  return sites;
}

/** The walk steps whose referenced ranges overlap a site, each step once. */
export function stepsCovering(site: DefinitionSite, side: RevisionSide, walkRefs: readonly WalkRange[]): { readonly id: string; readonly title: string }[] {
  const steps = new Map<string, string>();
  for (const ref of walkRefs) {
    if (site.repository === undefined && ref.side === side && ref.path === site.path && ref.start <= site.end && ref.end >= site.line && ref.stepId !== undefined && !steps.has(ref.stepId)) {
      steps.set(ref.stepId, ref.stepTitle ?? '');
    }
  }
  return [...steps].map(([id, title]) => ({ id, title }));
}

/** What the hover hint needs to find a symbol's definitions. */
export interface DefinitionLookup {
  /** Lines of the reviewed revision on `side` with `symbol` as a whole word. */
  readonly searchPair: (side: RevisionSide, symbol: string) => Promise<PairAnswer<{ readonly hits: readonly PairSymbolHit[] }>>;
  /** The file as it is on `side` of the reviewed pair; `null` when it is not there. */
  readonly readFile: (side: RevisionSide, path: string) => Promise<readonly string[] | null>;
  /** Lines with `symbol` as a whole word in the other repositories of the open workspace. */
  readonly searchWorkspace: (symbol: string) => Promise<PairAnswer<{ readonly hits: readonly WorkspaceSymbolHit[] }>>;
  /** A file of another workspace repository's working copy; `null` when it cannot be read. */
  readonly readWorkspaceFile: (repository: string, path: string) => Promise<readonly string[] | null>;
  readonly librarySearch: (symbol: string, fromPath: string) => Promise<PairAnswer<{ readonly hits: readonly LibrarySymbolHit[] }>>;
}

/** The last folder name of a repository path. */
export function repositoryName(repository: string): string {
  const parts = repository.split(/[\\/]+/).filter((part) => part !== '');
  return parts[parts.length - 1] ?? repository;
}

const KIND_WORD: Record<DefinitionSite['kind'], string> = {
  definition: 'Defined',
  declaration: 'Declared',
  macro: 'Macro',
  type: 'Type',
};

const MAX_STEPS_SHOWN = 6;
const MAX_SITES_SHOWN = 10;

function ownerText(site: DefinitionSite): string {
  return `${site.pure === true ? ' (pure virtual)' : ''}${site.owner === undefined ? '' : ` in class ${site.owner}`}`;
}

/** One choice of where Peek goes, for the picker shown when there are several. */
export interface DefinitionChoice {
  readonly site: DefinitionSite;
  /** E.g. "Implementation in class MCTracker" or "Declaration (pure virtual) in class MultiCameraTracker". */
  readonly title: string;
  /** Where: the path and lines, with the repository and revision. */
  readonly where: string;
  /** The walk steps that cover the site (reviewed repository only). */
  readonly steps: readonly { readonly id: string; readonly title: string }[];
  /** Covered by the walk step (or else the walk) the person is in: the walk's own choice. */
  readonly current: boolean;
}

const CHOICE_WORD: Record<DefinitionSite['kind'], string> = {
  definition: 'Implementation',
  declaration: 'Declaration',
  macro: 'Macro',
  type: 'Type',
};

/**
 * The picker's choices over `sites`, ordered as `describeDefinitions` lists them. `currentSteps`
 * are the step ids of the step the person is in; `currentWalkSteps` those of its whole walk.
 * A site covered by the current step is the walk's choice; failing that, one covered by the walk.
 */
export function definitionChoicesOf(
  sites: readonly DefinitionSite[],
  side: RevisionSide,
  path: string,
  walkRefs: readonly WalkRange[],
  currentSteps: ReadonlySet<string>,
  currentWalkSteps: ReadonlySet<string>,
): DefinitionChoice[] {
  const sideWord = side === 'base' ? 'From' : 'To';
  const ordered = sortSites(sites, path);
  const steps = ordered.map((site) => (site.repository === undefined ? stepsCovering(site, side, walkRefs) : []));
  const inStep = steps.map((list) => list.some((step) => currentSteps.has(step.id)));
  const inWalk = steps.map((list) => list.some((step) => currentWalkSteps.has(step.id)));
  const current = inStep.some(Boolean) ? inStep : inWalk;
  return ordered.map((site, index) => ({
    site,
    title: `${CHOICE_WORD[site.kind]}${ownerText(site)}`,
    where:
      site.repository === undefined
        ? `${site.path}:${rangeText(site)} (${sideWord})`
        : `${repositoryName(site.repository)}/${site.path}:${rangeText(site)} (workspace repository, working copy)`,
    steps: steps[index] ?? [],
    current: current[index] ?? false,
  }));
}

/** The reviewed repository first, definitions first, then the file under the pointer, then by place. */
function sortSites(sites: readonly DefinitionSite[], path: string): DefinitionSite[] {
  const order = (site: DefinitionSite): number => (site.repository === undefined ? 0 : 2) + (site.kind === 'definition' ? 0 : 1);
  return [...sites].sort(
    (a, b) =>
      order(a) - order(b) ||
      (a.repository ?? '').localeCompare(b.repository ?? '') ||
      Number(b.path === path && b.repository === undefined) - Number(a.path === path && a.repository === undefined) ||
      a.path.localeCompare(b.path) ||
      a.line - b.line,
  );
}

function rangeText(site: { readonly line: number; readonly end: number }): string {
  return site.end > site.line ? `${String(site.line)}–${String(site.end)}` : String(site.line);
}

/**
 * Every definition and declaration of `symbol` in the workspace, with the lines each spans:
 * in the reviewed revision on `side` (`path` is a file of it), and in the working copy of
 * every other repository of the open workspace. Each file Git finds it in is read whole so a
 * definition's end is known.
 */
export async function definitionSitesOf(lookup: DefinitionLookup, side: RevisionSide, path: string, symbol: string): Promise<DefinitionSite[]> {
  const paths = new Set<string>([path]);
  const [found, elsewhere] = await Promise.all([
    lookup.searchPair(side, symbol).catch(() => ({ error: 'search-failed' })),
    lookup.searchWorkspace(symbol).catch(() => ({ error: 'search-failed' })),
  ]);
  if (!('error' in found)) {
    for (const hit of found.hits) {
      if (siteKindOf(hit.path, hit.text, symbol) !== null) {
        paths.add(hit.path);
      }
    }
  }
  const files = new Map<string, { readonly repository: string; readonly path: string }>();
  if (!('error' in elsewhere)) {
    for (const hit of elsewhere.hits) {
      if (siteKindOf(hit.path, hit.text, symbol) !== null) {
        files.set(`${hit.repository}\0${hit.path}`, { repository: hit.repository, path: hit.path });
      }
    }
  }
  const reviewed = await Promise.all(
    [...paths].map(async (each) => {
      const lines = await lookup.readFile(side, each).catch(() => null);
      return lines === null ? [] : definitionSitesIn(each, lines, symbol);
    }),
  );
  const others = await Promise.all(
    [...files.values()].map(async (each) => {
      const lines = await lookup.readWorkspaceFile(each.repository, each.path).catch(() => null);
      return lines === null ? [] : definitionSitesIn(each.path, lines, symbol).map((site) => ({ ...site, repository: each.repository }));
    }),
  );
  return [...reviewed.flat(), ...others.flat()];
}

/**
 * The site Peek should open for `symbol` used at `path`:`line` of the reviewed source: a
 * definition with a body before a declaration; then one in the same file (nearest first),
 * then elsewhere in the reviewed repository, then in another workspace repository.
 */
export function bestSiteOf(sites: readonly DefinitionSite[], path: string, line: number): DefinitionSite | null {
  const rank = (site: DefinitionSite): number =>
    (site.kind === 'definition' ? 0 : site.kind === 'type' || site.kind === 'macro' ? 1 : 2) * 10_000_000 +
    (site.repository !== undefined ? 2_000_000 : site.path === path ? Math.min(Math.abs(site.line - line), 999_999) : 1_000_000);
  let best: DefinitionSite | null = null;
  for (const site of sites) {
    if (best === null || rank(site) < rank(best)) {
      best = site;
    }
  }
  return best;
}

/**
 * The hover hint's lines about `symbol` (at `path` on `side`): every definition and
 * declaration of it in the reviewed source on that side, each with the walk steps that cover
 * it; else where installed library source defines it; else that none was found.
 */
export async function describeDefinitions(
  lookup: DefinitionLookup,
  side: RevisionSide,
  path: string,
  symbol: string,
  walkRefs: readonly WalkRange[],
): Promise<readonly string[]> {
  const sites = await definitionSitesOf(lookup, side, path, symbol);
  const sideWord = side === 'base' ? 'From' : 'To';
  if (sites.length > 0) {
    const out: string[] = [];
    for (const site of sortSites(sites, path).slice(0, MAX_SITES_SHOWN)) {
      if (site.repository !== undefined) {
        out.push(`${KIND_WORD[site.kind]}${ownerText(site)} in ${repositoryName(site.repository)}/${site.path}:${rangeText(site)} (workspace repository, working copy)`);
        out.push('    not part of this review, so in no walk step');
        continue;
      }
      const steps = stepsCovering(site, side, walkRefs);
      out.push(`${KIND_WORD[site.kind]}${ownerText(site)} in ${site.path}:${rangeText(site)} (${sideWord})`);
      if (steps.length === 0) {
        out.push('    not in any walk step');
        continue;
      }
      for (const step of steps.slice(0, MAX_STEPS_SHOWN)) {
        out.push(`    in walk step ${step.id}${step.title === '' ? '' : ` "${step.title}"`}`);
      }
      if (steps.length > MAX_STEPS_SHOWN) {
        out.push(`    and ${String(steps.length - MAX_STEPS_SHOWN)} more walk steps`);
      }
    }
    if (sites.length > MAX_SITES_SHOWN) {
      out.push(`and ${String(sites.length - MAX_SITES_SHOWN)} more definitions and declarations`);
    }
    return out;
  }
  const library = await lookup.librarySearch(symbol, path).catch(() => ({ error: 'library-search-failed' }));
  if (!('error' in library) && library.hits.length > 0) {
    return [
      ...library.hits.slice(0, 4).map((hit) => `Installed library source: ${hit.path}:${String(hit.line)}`),
      ...(library.hits.length > 4 ? [`and ${String(library.hits.length - 4)} more in library source`] : []),
      'Not part of the reviewed change, so in no walk step',
    ];
  }
  return ['No definition found in the reviewed source, the workspace repositories, or installed library source'];
}

/**
 * The last line (1-based) of the definition that starts at `startLine`: the closing brace
 * of a brace language (strings, chars and comments skipped), a `;` of a declaration with no
 * body, or the end of an indented Python block. `null` when no end can be found.
 */
export function definitionEndOf(path: string, lines: readonly string[], startLine: number): number | null {
  const first = startLine - 1;
  if (first < 0 || first >= lines.length) {
    return null;
  }
  const lower = path.toLowerCase();
  if (lower.endsWith('.py') || lower.endsWith('.pyi')) {
    const indentOf = (text: string): number => text.length - text.trimStart().length;
    const base = indentOf(lines[first] ?? '');
    // The header may span lines until its closing `:`; the body is what is indented deeper.
    let last = first;
    let open = 0;
    let index = first;
    for (; index < lines.length; index += 1) {
      const text = lines[index] ?? '';
      for (const char of text) {
        open += char === '(' || char === '[' || char === '{' ? 1 : char === ')' || char === ']' || char === '}' ? -1 : 0;
      }
      last = index;
      if (open <= 0 && /:\s*(#.*)?$/.test(text)) {
        break;
      }
    }
    for (index = last + 1; index < lines.length; index += 1) {
      const text = lines[index] ?? '';
      if (text.trim() === '') {
        continue;
      }
      if (indentOf(text) <= base) {
        break;
      }
      last = index;
    }
    return last + 1;
  }
  let depth = 0;
  let opened = false;
  let inBlockComment = false;
  for (let index = first; index < lines.length; index += 1) {
    const text = lines[index] ?? '';
    let quote: string | null = null;
    for (let at = 0; at < text.length; at += 1) {
      const char = text[at];
      const next = text[at + 1];
      if (inBlockComment) {
        if (char === '*' && next === '/') {
          inBlockComment = false;
          at += 1;
        }
        continue;
      }
      if (quote !== null) {
        if (char === '\\') {
          at += 1;
        } else if (char === quote) {
          quote = null;
        }
        continue;
      }
      if (char === '/' && next === '/') {
        break;
      }
      if (char === '#' && (lower.endsWith('.sh') || lower.endsWith('.bash'))) {
        break;
      }
      if (char === '/' && next === '*') {
        inBlockComment = true;
        at += 1;
        continue;
      }
      if (char === '"' || char === "'") {
        quote = char;
        continue;
      }
      if (char === '{') {
        depth += 1;
        opened = true;
      } else if (char === '}') {
        depth -= 1;
        if (opened && depth <= 0) {
          return index + 1;
        }
      } else if (char === ';' && !opened && depth === 0) {
        return index + 1;
      }
    }
  }
  return null;
}
