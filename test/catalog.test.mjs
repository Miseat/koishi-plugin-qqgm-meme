import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { parseCatalog, loadCatalog } = require('../lib/catalog.js');
const { retrieve, pickById, pickBest } = require('../lib/retrieve.js');
const { loadPacks } = require('../lib/loader.js');

const PACK = path.resolve('test/fixtures/pack');

test('catalog 解析出编号、两个标签、gist、四格信息', () => {
  const { entries, warnings } = parseCatalog(`
## M0001
file: a/b.webp
tags: 摆烂, 无语
gist: 你爱咋咋地，我先躺了
kind: single

## M0002
file: a/c.webp
tags: 装傻, 没听懂
gist: 四格漫画：先自信开口，越说越虚
kind: four-panel
panels: 4
`);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].id, 'M0001');
  assert.deepEqual(entries[0].tags, ['摆烂', '无语']);
  assert.equal(entries[1].kind, 'four-panel');
  assert.equal(entries[1].panels, 4);
  assert.deepEqual(warnings, []);
});

test('catalog 校验：重复编号、标签数量、缺少 gist', () => {
  const { warnings } = parseCatalog(`
## M0001
file: a.webp
tags: 只有一个
gist: 有含义

## M0001
file: b.webp
tags: 一, 二, 三
`);
  assert.ok(warnings.some((item) => item.includes('重复')));
  assert.ok(warnings.some((item) => item.includes('tags 应为 2')));
  assert.ok(warnings.some((item) => item.includes('缺少 gist')));
});

test('目录文件不存在时返回空', () => {
  const result = loadCatalog(path.resolve('test/fixtures/multi'));
  assert.equal(result.file, null);
  assert.deepEqual(result.entries, []);
});

test('检索优先标签，其次 gist，支持编号直取', () => {
  const pack = loadPacks(PACK);
  assert.equal(retrieve(pack, '好耶', { limit: 1 })[0].entry.id, 'M0001');
  const gistHit = retrieve(pack, '不想理你', { limit: 1 })[0];
  assert.equal(gistHit.entry.id, 'M0002');
  assert.equal(pickById(pack, 'M0002').gist, '气到冒蒸汽，不想理你');
  assert.equal(pickBest(pack, '完全无关的一句话', { minScore: 1.2 }), null);
});

test('recent 会降低已发图的分数', () => {
  const pack = loadPacks(PACK);
  const fresh = retrieve(pack, '生气', { limit: 1 })[0];
  const recent = retrieve(pack, '生气', { limit: 1, recent: [`${fresh.entry.meme.pack}/${fresh.entry.meme.path}`] })[0];
  assert.ok(recent.score < fresh.score);
});
