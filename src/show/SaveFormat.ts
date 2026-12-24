/**
 * Save file formats (feature 016): light project (`.fw`) vs complete package
 * (`.fwc`). Pure domain module — no DOM, no codec changes (R1: the PYFW v9
 * container already supports both paths; the distinction lives in the encode
 * call-site plus the file extension).
 * Contract: specs/016-fwc-save-formats/data-model.md §2.
 */

export type SaveFormat = 'fw' | 'fwc';

export const SAVE_FORMAT_EXTENSIONS: Record<SaveFormat, string> = {
  fw: '.fw',
  fwc: '.fwc',
};

/** File-name extension ⇒ save format; unknown/absent extension falls back to `'fw'` (default). */
export function formatFromFileName(fileName: string): SaveFormat {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return 'fw'; // no extension (or a leading-dot name like ".fw")
  const ext = fileName.slice(dot + 1).toLowerCase();
  return ext === 'fwc' ? 'fwc' : 'fw';
}

/**
 * Suggested save file name from the show title with the chosen format's
 * extension. Generalizes the legacy `buildFwFilename` slug (NFD, lowercase,
 * non-alphanumeric runs → '-', hyphen trim, 64-char cap, `show-pyrolab`
 * fallback) — FR-012.
 */
export function buildSaveFilename(title: string, format: SaveFormat): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${slug || 'show-pyrolab'}${SAVE_FORMAT_EXTENSIONS[format]}`;
}