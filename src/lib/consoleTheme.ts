import type { ThemeRegistration } from 'shiki/core';

/** Code colours for the dark console world: orange structure, steel-blue keys, sand labels, green strings. */
export const ATTR_COLOR = '#93c4e6';

export const consoleTheme: ThemeRegistration = {
  name: 'pve-console',
  type: 'dark',
  colors: { 'editor.background': '#111315', 'editor.foreground': '#dfe2e5' },
  fg: '#dfe2e5',
  bg: '#111315',
  tokenColors: [
    { scope: ['comment', 'punctuation.definition.comment'], settings: { foreground: '#7f8a94', fontStyle: 'italic' } },
    { scope: ['entity.name.type', 'storage.type', 'keyword.control', 'keyword.other'], settings: { foreground: '#ff9a3c' } },
    { scope: ['variable.other.enummember'], settings: { foreground: '#f0c88a' } },
    { scope: ['string', 'punctuation.definition.string'], settings: { foreground: '#a9d8a3' } },
    { scope: ['constant.numeric', 'constant.language'], settings: { foreground: '#7fb8ff' } },
    { scope: ['keyword.operator'], settings: { foreground: '#9aa3ab' } },
    { scope: ['keyword.other.interpolation', 'punctuation.section.interpolation', 'meta.interpolation punctuation'], settings: { foreground: '#ff9a3c' } },
    { scope: ['variable.other.readwrite', 'support.variable'], settings: { foreground: '#c9a6ff' } },
    { scope: ['variable.other.member'], settings: { foreground: '#dfe2e5' } },
    { scope: ['support.function', 'entity.name.function'], settings: { foreground: '#7fd6c7' } },
    // YAML
    { scope: ['entity.name.tag.yaml', 'entity.name.tag'], settings: { foreground: ATTR_COLOR } },
    { scope: ['punctuation.definition.anchor.yaml', 'variable.other.alias.yaml', 'entity.name.type.anchor.yaml'], settings: { foreground: '#c9a6ff' } },
    // Markdown
    { scope: ['markup.heading', 'entity.name.section', 'punctuation.definition.heading'], settings: { foreground: '#ff9a3c', fontStyle: 'bold' } },
    { scope: ['markup.bold'], settings: { foreground: '#f0f2f4', fontStyle: 'bold' } },
    { scope: ['markup.italic'], settings: { fontStyle: 'italic' } },
    { scope: ['markup.inline.raw', 'markup.fenced_code', 'markup.raw'], settings: { foreground: '#f0c88a' } },
    { scope: ['markup.underline.link', 'string.other.link'], settings: { foreground: '#7fb8ff' } },
    { scope: ['punctuation.definition.list', 'markup.list punctuation', 'beginning.punctuation.definition.list'], settings: { foreground: '#ff9a3c' } },
    { scope: ['markup.quote'], settings: { foreground: '#b4bcc4' } },
  ],
};
