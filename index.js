/**
 * qqgm-meme：依附于 @nestim/koishi-plugin-qq-group-manager 的表情包插件。
 *
 * - 提示词里只列情绪标签，让 AI 用 [表情: 情绪] 表达“想发哪类图”
 * - 输出过滤器按 memeProbability 完全随机决定这次到底发不发
 * - 命中后从该情绪里随机抽一张，等文字回复发送完再补图（afterReply）
 */
const path = require('node:path');
const { Schema } = require('koishi');
const { loadPacks } = require('./lib/loader');
const { buildPrompt } = require('./lib/prompt');
const { createFilter } = require('./lib/filter');

const name = 'qqgm-meme';
/**
 * 不写 inject。
 *
 * qqgmAiHooks 是主插件用 ctx.root.set() 挂上去的普通对象，不是 Koishi Service。
 * inject 只解析 Service，写了反而让 Koishi 一直等一个不会出现的服务（配置页会显示未就绪）。
 * 这里改成运行时探测，拿不到就等 ready 再试，最后才给一条明确日志。
 */
const inject = [];

const Config = Schema.object({
  enabled: Schema.boolean().default(true)
    .description('总开关；关闭后不注入表情提示词，也不追加图片。'),
  memeRoot: Schema.string().default('data/memes')
    .description('表情包根目录（相对 Koishi baseDir）；每个子目录是一个图库，含 memes.json 与图片。'),
  memeProbability: Schema.number().min(0).max(1).step(0.01).default(0.3)
    .description('文字回复后追加表情包的概率（0~1，完全随机）。'),
  selectionMode: Schema.union([
    Schema.const('hybrid').description('复合：优先从候选选编号，描述兜底'),
    Schema.const('candidates').description('候选：只从 Top3 候选里选编号'),
    Schema.const('description').description('描述：不提供候选，AI 写两个标签+一句短句'),
  ]).default('hybrid')
    .description('表情选择模式（复合/候选/描述，类似迪迦的三种形态）。'),
  candidateCount: Schema.natural().min(1).max(5).default(3)
    .description('候选模式下给模型看几张候选（默认 3）。'),
  minScore: Schema.number().min(0).max(10).step(0.1).default(1.2)
    .description('描述兜底的最低匹配分；低于这个分宁可不发。'),
  allowDirect: Schema.boolean().default(true)
    .description('私聊是否允许发表情包。'),
  allowedGroups: Schema.array(String).role('table').default([])
    .description('允许发表情包的群号；留空 = 所有群。'),
  blockedGroups: Schema.array(String).role('table').default([])
    .description('禁止发表情包的群号。'),
  minIntervalSeconds: Schema.natural().min(0).max(3600).default(15)
    .description('同一个群/用户两次表情包的最小间隔（秒）。'),
  maxPerHour: Schema.natural().min(1).max(200).default(8)
    .description('同一个群/用户每小时最多发几张。'),
  recentLimit: Schema.natural().min(0).max(50).default(8)
    .description('每个群记住最近发过的几张，选图时优先避开，避免来回就那几张。'),
  debug: Schema.boolean().default(false)
    .description('日志里打印匹配/概率/限流细节。'),
});

function apply(ctx, config) {
  const logger = ctx.logger('qqgm-meme');
  if (config.enabled === false) {
    logger.info('已在配置中关闭，跳过表情包挂载');
    return;
  }
  const root = path.resolve(ctx.baseDir || process.cwd(), String(config.memeRoot || 'data/memes'));

  let pack;
  try {
    pack = loadPacks(root);
  } catch (error) {
    logger.warn(`加载表情包失败：${String(error)}`);
    return;
  }
  if (!pack.memes.length) {
    logger.warn(`表情包里没有可用图片：${root}`);
    return;
  }

  // 只用 get() 读取：直接访问未注册属性会触发 Koishi 的 "not registered" 告警
  const findHooks = () => {
    const read = (target, key) => {
      try {
        return target && typeof target.get === 'function' ? target.get(key) : null;
      } catch {
        return null;
      }
    };
    return read(ctx.root, 'qqgmAiHooks')
      || read(ctx, 'qqgmAiHooks')
      || (read(ctx.root, 'nestimQqGroupManager') || {}).aiHooks
      || (read(ctx, 'nestimQqGroupManager') || {}).aiHooks
      || null;
  };

  const offs = [];
  let mounted = false;

  const mount = (hooks) => {
    mounted = true;
    const { filter, afterReply } = createFilter(pack, config, logger);

    offs.push(hooks.registerPromptSection((hookCtx) => buildPrompt(pack, config, hookCtx)));
    offs.push(hooks.registerOutputFilter(filter));
    offs.push(hooks.registerAfterReply(afterReply));

    for (const warning of (pack.catalog && pack.catalog.warnings) || []) logger.warn(`[catalog] ${warning}`);
    const total = pack.memes.length;
    const packs = pack.packs.map((item) => `${item.name}(${item.count})`).join('、');
    logger.info(`已加载表情包 ${pack.packs.length} 个图库 / ${total} 张：${packs}`);
    logger.info(`[meme] 目录 ${pack.catalog && pack.catalog.file ? `${pack.catalog.count} 条` : '未启用（退回标签模式）'}`);
    logger.info(`[meme] 模式=${config.selectionMode || 'hybrid'} 候选=${config.candidateCount || 3} 追加概率=${config.memeProbability} 间隔=${config.minIntervalSeconds}s/每小时=${config.maxPerHour}/去重=${config.recentLimit ?? 8}`);
    if (config.debug) logger.info(`[debug] root=${root} 情绪=${[...pack.tags.keys()].join(',')}`);
  };

  /** 已挂载的 hooks 实例；主插件 reload 会换新实例，需要据此重新挂载 */
  let mountedHooks = null;

  const unmount = () => {
    for (const off of offs) {
      try {
        off();
      } catch { /* 忽略 */ }
    }
    offs.length = 0;
    mounted = false;
    mountedHooks = null;
  };

  const attach = (hooks) => {
    mounted = true;
    mountedHooks = hooks;
    mount(hooks);
    return true;
  };

  const tryMount = () => {
    if (mounted) {
      // 主插件 reload 会新建 AiHookRegistry，旧注册全部失效，这里检测并重挂
      const current = findHooks();
      if (current && current !== mountedHooks) {
        logger.info('[meme] 检测到 qqgmAiHooks 已更换（主插件重载），重新挂载');
        unmount();
        return attach(current);
      }
      return true;
    }
    const hooks = findHooks();
    if (!hooks || typeof hooks.registerPromptSection !== 'function') return false;
    if (typeof hooks.registerAfterReply !== 'function') {
      logger.warn('当前 qqgmAiHooks 不支持 registerAfterReply（需要主插件 >= 1.2.5），表情包插件不启用');
      return false;
    }
    return attach(hooks);
  };

  if (!tryMount()) {
    ctx.on('ready', () => {
      if (mounted) return;
      if (!tryMount()) {
        logger.warn(
          '未找到 qqgmAiHooks 扩展点：请确认已启用并与本插件同时加载 @nestim/koishi-plugin-qq-group-manager（>= 1.2.5）',
        );
      }
    });
  }

  // 兜底巡检：主插件 reload 不会通知子插件，定期确认实例没被换掉
  const watchTimer = setInterval(() => {
    if (!mounted) return;
    try {
      tryMount();
    } catch (error) {
      logger.warn(`[meme] 巡检失败：${String(error)}`);
    }
  }, 5000);
  if (watchTimer.unref) watchTimer.unref();

  ctx.on('dispose', () => {
    clearInterval(watchTimer);
    unmount();
  });
}

module.exports = { name, inject, Config, apply };
