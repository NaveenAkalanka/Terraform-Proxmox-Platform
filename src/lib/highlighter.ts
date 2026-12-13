/**
 * Shiki, loaded lazily with only the grammars the app needs and the console theme.
 * Uses the JavaScript regex engine: no WASM, no network.
 */
import { createHighlighterCore, type HighlighterCore, type ThemedToken } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import type { FileLang } from '../model/types';
import { ATTR_COLOR, consoleTheme } from './consoleTheme';

let promise: Promise<HighlighterCore> | null = null;

export function loadHighlighter(): Promise<HighlighterCore> {
  promise ??= createHighlighterCore({
    themes: [consoleTheme],
    langs: [import('shiki/langs/hcl.mjs'), import('shiki/langs/yaml.mjs'), import('shiki/langs/markdown.mjs')],
    engine: createJavaScriptRegexEngine(),
  });
  return promise;
}

/**
 * The HCL grammar leaves attribute names (`cpu_cores = 2`) unscoped. Colour an
 * identifier token when the next non-blank token on the line is the `=` operator.
 */
function colourHclAttributes(line: ThemedToken[]): ThemedToken[] {
  const out: ThemedToken[] = [];
  for (let i = 0; i < line.length; i++) {
    const t = line[i];
    const next = line.slice(i + 1).find((n) => n.content.trim() !== '');
    const m = /^(\s*)([A-Za-z_][\w-]*)(\s*)$/.exec(t.content);
    if (m && next?.content.trim() === '=') {
      if (m[1]) out.push({ ...t, content: m[1] });
      out.push({ ...t, content: m[2], color: ATTR_COLOR, offset: t.offset + m[1].length });
      if (m[3]) out.push({ ...t, content: m[3], offset: t.offset + m[1].length + m[2].length });
    } else {
      out.push(t);
    }
  }
  return out;
}

const cache = new Map<string, ThemedToken[][]>();

export function tokenize(hl: HighlighterCore, path: string, code: string, lang: FileLang): ThemedToken[][] {
  const hit = cache.get(path);
  if (hit) return hit;
  let tokens = hl.codeToTokens(code, { lang, theme: 'pve-console' }).tokens;
  if (lang === 'hcl') tokens = tokens.map(colourHclAttributes);
  cache.set(path, tokens);
  return tokens;
}
