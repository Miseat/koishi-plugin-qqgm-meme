/**
 * 表情包目录（catalog.md）。
 *
 * 目录是唯一事实来源：给每张图一个稳定编号，再补两个短标签 + 一句抽象含义。
 * 旧版 memes.json 继续保留，catalog 缺失时插件会退回旧逻辑。
 *
 * 格式：
 *   ## M0001
 *   file: deepseek-chan/memes/daily/053.webp
 *   tags: 摆烂, 无语
 *   gist: 你爱咋咋地，我先躺了
 *   kind: single
 *   emotion: daily
 */
const fs = require('node:fs');
const path = require('node:path');

const ID_RE = /^M\d{3,}$/i;

function normalizeFile(value) {
  return String(value || '')
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .trim();
}

function splitTags(value) {
  return String(value || '')
    .split(/[,，、]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/** 解析 catalog.md，返回 { entries, warnings }；不检查图片是否存在。 */
function parseCatalog(text) {
  const entries = [];
  const warnings = [];
  let current = null;

  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const head = /^##\s+(M\d{3,})\s*$/i.exec(line);
    if (head) {
      current = {
        id: head[1].toUpperCase(),
        file: '',
        tags: [],
        gist: '',
        kind: 'single',
        panels: 0,
        emotion: '',
        hash: '',
      };
      entries.push(current);
      continue;
    }
    if (!current) continue;
    if (/^#{1,6}\s/.test(line)) continue;

    const pair = /^([A-Za-z_]+)\s*:\s*(.*)$/.exec(line);
    if (!pair) continue;
    const key = pair[1].toLowerCase();
    const value = pair[2].trim();
    if (key === 'file') current.file = normalizeFile(value);
    else if (key === 'tags') current.tags = splitTags(value);
    else if (key === 'gist') current.gist = value;
    else if (key === 'kind') current.kind = value.toLowerCase();
    else if (key === 'panels') current.panels = Number.parseInt(value, 10) || 0;
    else if (key === 'emotion') current.emotion = value;
    else if (key === 'hash') current.hash = value;
  }

  const seen = new Set();
  for (const entry of entries) {
    if (seen.has(entry.id)) warnings.push(`目录编号重复：${entry.id}`);
    seen.add(entry.id);
    if (!entry.file) warnings.push(`${entry.id} 缺少 file`);
    if (entry.tags.length !== 2) warnings.push(`${entry.id} 的 tags 应为 2 个，实际 ${entry.tags.length}`);
    if (!entry.gist) warnings.push(`${entry.id} 缺少 gist`);
    if (entry.gist && entry.gist.length > 40) warnings.push(`${entry.id} 的 gist 超过 40 字`);
    if (!['single', 'four-panel'].includes(entry.kind)) {
      warnings.push(`${entry.id} 的 kind 只能是 single/four-panel`);
      entry.kind = 'single';
    }
    if (entry.kind === 'four-panel' && !entry.panels) entry.panels = 4;
  }

  return { entries, warnings };
}

/** 读取 root/catalog.md；不存在返回空目录。 */
function loadCatalog(root) {
  const file = path.join(root, 'catalog.md');
  if (!fs.existsSync(file)) {
    return { file: null, entries: [], warnings: [] };
  }
  try {
    const parsed = parseCatalog(fs.readFileSync(file, 'utf8'));
    return { file, ...parsed };
  } catch (error) {
    return { file, entries: [], warnings: [`读取 catalog.md 失败：${String(error)}`] };
  }
}

module.exports = {
  ID_RE,
  normalizeFile,
  splitTags,
  parseCatalog,
  loadCatalog,
};
