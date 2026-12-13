/**
 * Locates top-level HCL blocks (module / resource) in a file and returns their
 * line range. Values are NOT read here: they come from the HCL parser
 * (@cdktf/hcl2json). This only answers "where is block X", by finding its
 * header and matching braces while skipping strings, template interpolations,
 * heredocs and comments.
 */

export interface BlockRange {
  startLine: number; // 1-based, header line
  endLine: number; // 1-based, line of the closing brace
  startOffset: number;
  endOffset: number; // offset just after the closing brace
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Offset of the `}` that closes the `{` at `open`. */
export function matchBrace(src: string, open: number): number {
  if (src[open] !== '{') throw new Error(`matchBrace: no "{" at offset ${open}`);
  // Stack of contexts: 'code' (counts braces), 'string', 'interp' (code inside ${...} of a string)
  type Ctx = { kind: 'code' | 'string' | 'interp'; depth: number };
  const stack: Ctx[] = [{ kind: 'code', depth: 0 }];
  let i = open;
  while (i < src.length) {
    const top = stack[stack.length - 1];
    const c = src[i];
    const next = src[i + 1];

    if (top.kind === 'string') {
      if (c === '\\') { i += 2; continue; }
      if (c === '"') { stack.pop(); i++; continue; }
      if ((c === '$' || c === '%') && next === '{') { stack.push({ kind: 'interp', depth: 0 }); i += 2; continue; }
      i++;
      continue;
    }

    // code or interp
    if (c === '#' || (c === '/' && next === '/')) {
      const nl = src.indexOf('\n', i);
      i = nl === -1 ? src.length : nl;
      continue;
    }
    if (c === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }
    if (c === '"') { stack.push({ kind: 'string', depth: 0 }); i++; continue; }
    if (c === '<' && next === '<' && top.kind === 'code') {
      const m = /^<<-?([A-Za-z_][A-Za-z0-9_]*)[ \t]*\r?\n/.exec(src.slice(i));
      if (m) {
        const marker = m[1];
        const endRe = new RegExp(`^[ \\t]*${escapeRe(marker)}[ \\t]*$`, 'm');
        const bodyStart = i + m[0].length;
        const rest = src.slice(bodyStart);
        const em = endRe.exec(rest);
        if (!em) throw new Error(`matchBrace: unterminated heredoc ${marker}`);
        i = bodyStart + em.index + em[0].length;
        continue;
      }
    }
    if (c === '{') { top.depth++; i++; continue; }
    if (c === '}') {
      top.depth--;
      if (top.kind === 'interp' && top.depth < 0) { stack.pop(); i++; continue; }
      if (top.kind === 'code' && top.depth === 0 && stack.length === 1) return i;
      i++;
      continue;
    }
    i++;
  }
  throw new Error('matchBrace: unbalanced braces');
}

function lineOf(src: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i++) if (src.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * Find a top-level block by its labels, e.g. ['module', 'dev-app-01'] or
 * ['resource', 'proxmox_virtual_environment_vm', 'import_vm'].
 * Returns null when not found; throws when found more than once.
 */
export function findBlock(src: string, labels: string[]): BlockRange | null {
  const [kind, ...names] = labels;
  const header = new RegExp(
    `^${escapeRe(kind)}${names.map((n) => `[ \\t]+"${escapeRe(n)}"`).join('')}[ \\t]*\\{`,
    'gm',
  );
  const matches = [...src.matchAll(header)];
  if (matches.length === 0) return null;
  if (matches.length > 1) throw new Error(`findBlock: ${labels.join(' ')} appears ${matches.length} times`);
  const m = matches[0];
  const open = m.index! + m[0].length - 1;
  const close = matchBrace(src, open);
  return { startLine: lineOf(src, m.index!), endLine: lineOf(src, close), startOffset: m.index!, endOffset: close + 1 };
}
