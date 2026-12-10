/**
 * Peek into installed library/system source (DSP-232).
 *
 * When a symbol has no definition in the reviewed source, Peek may still show where it is
 * defined in code that is *installed* on this machine: the Python interpreter's stdlib and
 * site-packages, and the C/C++ system include folders. Only those roots are searched and
 * read. Other repositories a user has cloned outside the workspace are never searched:
 * the roots come from the interpreter/system, the search does not follow symbolic links
 * below a root, and a read must resolve (after following links) to a file under a root.
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import type { LibrarySymbolHit, PairAnswer } from '../shared/review-pair';

type Language = LibrarySymbolHit['language'];

const MAX_BUFFER = 16 * 1024 * 1024;
const SEARCH_TIMEOUT_MS = 20_000;
const MAX_HITS = 200;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

const C_ROOTS = ['/usr/include', '/usr/local/include'];

const PYTHON_ROOTS_SCRIPT = [
  'import json, site, sysconfig',
  'p = sysconfig.get_paths()',
  "r = [p.get(k) for k in ('stdlib', 'platstdlib', 'purelib', 'platlib')]",
  "r += list(getattr(site, 'getsitepackages', lambda: [])())",
  "u = site.getusersitepackages() if hasattr(site, 'getusersitepackages') else None",
  'r += [u] if u else []',
  'print(json.dumps([x for x in r if x]))',
].join('; ');

const rootsByLanguage = new Map<Language, Promise<readonly string[]>>();

function languageOf(fromPath: string): Language | null {
  const lower = fromPath.toLowerCase();
  if (lower.endsWith('.py') || lower.endsWith('.pyi')) {
    return 'python';
  }
  if (/\.(c|h|cc|cpp|cxx|hh|hpp|hxx)$/.test(lower)) {
    return 'c';
  }
  return null;
}

function run(command: string, args: readonly string[]): Promise<{ readonly stdout: string; readonly code: number | null; readonly error?: string }> {
  return new Promise((resolve) => {
    execFile(command, [...args], { maxBuffer: MAX_BUFFER, timeout: SEARCH_TIMEOUT_MS, windowsHide: true, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error === null) {
        resolve({ stdout, code: 0 });
        return;
      }
      const code = typeof error.code === 'number' ? error.code : null;
      resolve({ stdout, code, error: stderr.trim() || error.message });
    });
  });
}

/** Existing, real (link-resolved) folders, without any that lies inside another. */
function distinctRoots(candidates: readonly string[]): readonly string[] {
  const real: string[] = [];
  for (const candidate of candidates) {
    try {
      const resolved = fs.realpathSync(candidate);
      if (fs.statSync(resolved).isDirectory() && !real.includes(resolved)) {
        real.push(resolved);
      }
    } catch {
      // Not there on this machine.
    }
  }
  return real.filter((root) => !real.some((other) => other !== root && root.startsWith(other + path.sep)));
}

async function pythonRoots(): Promise<readonly string[]> {
  for (const interpreter of ['python3', 'python']) {
    const out = await run(interpreter, ['-c', PYTHON_ROOTS_SCRIPT]);
    if (out.error !== undefined) {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(out.stdout.trim());
      if (Array.isArray(parsed)) {
        return distinctRoots(parsed.filter((entry): entry is string => typeof entry === 'string'));
      }
    } catch {
      // Try the next interpreter.
    }
  }
  return [];
}

function rootsOf(language: Language): Promise<readonly string[]> {
  let roots = rootsByLanguage.get(language);
  if (roots === undefined) {
    roots = language === 'python' ? pythonRoots() : Promise.resolve(distinctRoots(C_ROOTS));
    rootsByLanguage.set(language, roots);
  }
  return roots;
}

function grepArgsOf(language: Language, symbol: string): readonly string[] {
  if (language === 'python') {
    return [
      '--include=*.py',
      '--include=*.pyi',
      '-e',
      `^[[:space:]]*(async[[:space:]]+)?def[[:space:]]+${symbol}[[:space:]]*\\(`,
      '-e',
      `^[[:space:]]*class[[:space:]]+${symbol}[[:space:]]*[(:]`,
      '-e',
      `^${symbol}[[:space:]]*(:[^=]*)?=`,
    ];
  }
  return [
    '--include=*.h',
    '--include=*.hh',
    '--include=*.hpp',
    '--include=*.hxx',
    '-e',
    `^[[:space:]]*#[[:space:]]*define[[:space:]]+${symbol}\\b`,
    '-e',
    `\\b${symbol}[[:space:]]*\\(`,
    '-e',
    `^[[:space:]]*(typedef[[:space:]]+)?(struct|union|enum|class)[[:space:]]+${symbol}\\b`,
    '-e',
    `^}[[:space:]]*${symbol}[[:space:]]*;`,
  ];
}

/** Lower is better. */
function rankOf(language: Language, hit: LibrarySymbolHit, rootIndex: number, symbol: string): number {
  let rank = rootIndex * 10;
  const text = hit.text;
  const lowerPath = hit.path.toLowerCase();
  if (/[/\\](tests?|testing|idle_test|_vendor|vendored|lib2to3|idlelib)[/\\]/.test(lowerPath)) {
    rank += 500;
  }
  if (language === 'python') {
    if (!/^\s/.test(text)) {
      rank -= 200;
    }
    if (lowerPath.endsWith('.pyi')) {
      rank += 50;
    }
  } else {
    const trimmed = text.trim();
    if (/^#\s*define\b/.test(trimmed)) {
      rank -= 150;
    } else if (/^(typedef\s+)?(struct|union|enum|class)\b/.test(trimmed) || trimmed.startsWith('}')) {
      rank -= 150;
    } else if (new RegExp(`^[A-Za-z_][\\w\\s\\*]*\\b${symbol}\\s*\\(`).test(trimmed) || new RegExp(`^${symbol}\\s*\\(`).test(trimmed)) {
      // A top-level declaration, not a call inside a macro or an inline body.
      rank -= 200;
    } else {
      rank += 100;
    }
  }
  return rank + Math.min(hit.path.length, 200) / 10;
}

/** Search installed library/system source for a definition of `symbol`. Best hit first. */
export async function librarySearch(symbol: unknown, fromPath: unknown): Promise<PairAnswer<{ readonly hits: readonly LibrarySymbolHit[] }>> {
  if (typeof symbol !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(symbol) || typeof fromPath !== 'string') {
    return { hits: [] };
  }
  const language = languageOf(fromPath);
  if (language === null) {
    return { hits: [] };
  }
  const roots = await rootsOf(language);
  if (roots.length === 0) {
    return { hits: [] };
  }
  // `-r` (not `-R`) follows no symbolic links below the roots.
  const out = await run('grep', ['-r', '-s', '-n', '-I', '-E', '--null', ...grepArgsOf(language, symbol), '--', ...roots]);
  if (out.error !== undefined && out.code !== 1 && out.stdout === '') {
    return { error: `The library search failed: ${out.error}` };
  }
  const hits: { readonly hit: LibrarySymbolHit; readonly rank: number }[] = [];
  for (const line of out.stdout.split('\n')) {
    const nul = line.indexOf('\0');
    if (nul <= 0) {
      continue;
    }
    const file = line.slice(0, nul);
    const rest = line.slice(nul + 1);
    const colon = rest.indexOf(':');
    const row = colon > 0 ? Number(rest.slice(0, colon)) : NaN;
    if (!Number.isInteger(row) || row <= 0) {
      continue;
    }
    const rootIndex = roots.findIndex((root) => file.startsWith(root + path.sep));
    if (rootIndex < 0) {
      continue;
    }
    const hit: LibrarySymbolHit = { language, root: roots[rootIndex] as string, path: file, line: row, text: rest.slice(colon + 1) };
    hits.push({ hit, rank: rankOf(language, hit, rootIndex, symbol) });
    if (hits.length >= MAX_HITS * 5) {
      break;
    }
  }
  hits.sort((a, b) => a.rank - b.rank);
  return { hits: hits.slice(0, MAX_HITS).map((entry) => entry.hit) };
}

/** Read a file that resolves to a path under one of the library roots. */
export async function readLibraryFile(filePath: unknown): Promise<PairAnswer<{ readonly text: string | null; readonly binary: boolean }>> {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
    return { error: 'A library file is named by its absolute path.' };
  }
  const language = languageOf(filePath);
  if (language === null) {
    return { error: 'That is not a library source file Peek reads.' };
  }
  let real: string;
  try {
    real = await fs.promises.realpath(filePath);
  } catch {
    return { text: null, binary: false };
  }
  const roots = await rootsOf(language);
  if (!roots.some((root) => real.startsWith(root + path.sep))) {
    return { error: 'That file is not under an installed library/system source folder.' };
  }
  const stat = await fs.promises.stat(real).catch(() => null);
  if (stat === null || !stat.isFile()) {
    return { text: null, binary: false };
  }
  if (stat.size > MAX_FILE_BYTES) {
    return { error: 'The library file is too large to show.' };
  }
  const buffer = await fs.promises.readFile(real);
  if (buffer.includes(0)) {
    return { text: null, binary: true };
  }
  return { text: buffer.toString('utf8'), binary: false };
}
