import { useMemo, type ComponentProps, type ReactNode } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { HighlighterCore } from 'shiki/core';
import { fileByPath } from '../model/infra';
import { tokenize } from '../lib/highlighter';
import { useAppState } from '../state/AppState';
import { REPO_URL } from '../config';

/** Each synced repo folder lives on its own branch of the public repo. */
const BRANCH_OF: Record<string, string> = {
  'pve-01': 'main',
  'terraform-proxmox-vm': 'module-vm',
  'terraform-proxmox-lxc': 'module-lxc',
};

/** Resolve `href` relative to the markdown file at `from` (both repo-relative paths). */
function resolvePath(from: string, href: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const seg of href.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return parts.join('/');
}

function slug(text: string): string {
  return text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && 'props' in node) return textOf((node.props as { children?: ReactNode }).children);
  return '';
}

const SHIKI_LANG: Record<string, 'hcl' | 'yaml'> = { hcl: 'hcl', terraform: 'hcl', tf: 'hcl', yaml: 'yaml', yml: 'yaml' };

interface Props {
  path: string;
  content: string;
  hl: HighlighterCore | null;
}

export function MarkdownView({ path, content, hl }: Props) {
  const { openFile } = useAppState();

  const components = useMemo<Components>(() => {
    const heading = (Tag: 'h1' | 'h2' | 'h3' | 'h4', cls: string) =>
      function H({ children }: { children?: ReactNode }) {
        return <Tag id={slug(textOf(children))} className={`scroll-mt-3 font-label text-fg ${cls}`}>{children}</Tag>;
      };

    function A({ href = '', children }: ComponentProps<'a'>) {
      if (href.startsWith('#')) {
        return (
          <a
            href={href}
            className="text-info underline decoration-info/40 underline-offset-2 hover:decoration-info"
            onClick={(e) => {
              e.preventDefault();
              document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ block: 'start' });
            }}
          >
            {children}
          </a>
        );
      }
      if (/^https?:\/\//.test(href)) {
        return (
          <a href={href} target="_blank" rel="noopener noreferrer" className="text-info underline decoration-info/40 underline-offset-2 hover:decoration-info">
            {children}
          </a>
        );
      }
      // Relative link: open it here when the file is in the preview, otherwise on GitHub.
      const [rel, hash] = href.split('#');
      const target = resolvePath(path, rel);
      if (fileByPath(target)) {
        return (
          <button type="button" onClick={() => openFile(target)} className="text-info underline decoration-info/40 underline-offset-2 hover:decoration-info">
            {children}
          </button>
        );
      }
      const [repo, ...rest] = target.split('/');
      const branch = BRANCH_OF[repo];
      if (!branch) return <span>{children}</span>;
      const url = `${REPO_URL}/blob/${branch}/${rest.join('/')}${hash ? `#${hash}` : ''}`;
      return (
        <a href={url} target="_blank" rel="noopener noreferrer" title="Opens on GitHub" className="text-info underline decoration-info/40 underline-offset-2 hover:decoration-info">
          {children}
        </a>
      );
    }

    function Code({ className, children }: ComponentProps<'code'>) {
      const lang = /language-(\w+)/.exec(className ?? '')?.[1];
      const text = String(children ?? '');
      const isBlock = lang !== undefined || text.includes('\n');
      if (!isBlock) {
        return <code className="rounded-[3px] bg-panel-3 px-[5px] py-px font-mono text-[0.88em] text-[#e8c9a0]">{children}</code>;
      }
      const code = text.replace(/\n$/, '');
      const shikiLang = lang ? SHIKI_LANG[lang] : undefined;
      if (hl && shikiLang) {
        const tokens = tokenize(hl, `${path}#md:${code.length}:${code.slice(0, 80)}`, code, shikiLang);
        return (
          <code>
            {tokens.map((line, i) => (
              <span key={i} className="block">
                {line.length === 0 ? ' ' : line.map((t, j) => <span key={j} style={{ color: t.color }}>{t.content}</span>)}
              </span>
            ))}
          </code>
        );
      }
      return <code className="text-[#d6dadd]">{code}</code>;
    }

    return {
      h1: heading('h1', 'mt-1 mb-4 border-b border-line pb-2 text-[26px] font-semibold'),
      h2: heading('h2', 'mt-8 mb-3 border-b border-line pb-1.5 text-[20px] font-semibold'),
      h3: heading('h3', 'mt-6 mb-2 text-[16.5px] font-semibold'),
      h4: heading('h4', 'mt-5 mb-2 text-[15px] font-semibold'),
      p: ({ children }) => <p className="my-3">{children}</p>,
      a: A,
      code: Code,
      pre: ({ children }) => (
        <pre className="my-4 overflow-x-auto rounded-md border border-line bg-[#0c0e0f] px-4 py-3 font-mono text-[12.5px] leading-[1.6]">{children}</pre>
      ),
      ul: ({ children }) => <ul className="my-3 list-disc space-y-1 pl-6 marker:text-muted">{children}</ul>,
      ol: ({ children }) => <ol className="my-3 list-decimal space-y-1 pl-6 marker:text-muted">{children}</ol>,
      li: ({ children }) => <li className="pl-1">{children}</li>,
      blockquote: ({ children }) => (
        <blockquote className="my-4 border-l-[3px] border-accent/70 bg-accent/[0.06] py-0.5 pr-3 pl-4 text-fg/90">{children}</blockquote>
      ),
      hr: () => <hr className="my-6 border-line" />,
      table: ({ children }) => (
        <div className="my-4 overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">{children}</table>
        </div>
      ),
      th: ({ children, style }) => (
        <th style={style} className="border border-line bg-panel-2 px-3 py-1.5 text-left font-semibold text-fg">{children}</th>
      ),
      td: ({ children, style }) => <td style={style} className="border border-line px-3 py-1.5 align-top">{children}</td>,
      strong: ({ children }) => <strong className="font-semibold text-fg">{children}</strong>,
      // Images would mean a network request: show the alt text instead.
      img: ({ alt }) => <span className="text-muted italic">[image: {alt}]</span>,
    };
  }, [path, hl, openFile]);

  return (
    <article className="mx-auto max-w-[860px] px-6 py-5 text-[14px] leading-[1.65] text-fg/[0.86]">
      <Markdown remarkPlugins={[remarkGfm]} components={components} skipHtml>
        {content}
      </Markdown>
    </article>
  );
}
