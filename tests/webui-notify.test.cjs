// 在隔离的 DOM 与 KSU v3.3.1 回调模型中运行交付页面，不调用设备 shell。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const version = readFileSync(join(__dirname, '../VERSION'), 'utf8').trim();
const html = readFileSync(join(__dirname, '../module/webroot/index.html'), 'utf8');
const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];

function page(opts = {}) {
  const elements = new Map();
  function element() {
    return { value: '', checked: false, disabled: false, textContent: '', style: {}, handlers: {},
      addEventListener(event, fn) { this.handlers[event] = fn; }, appendChild() {}, remove() {} };
  }
  function el(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  }
  const data = {version, running:false, pid:0, enable:1, notify:0, shield:1, shield_deep:0, shield_prune:1,
    managed:0, mode:'incremental', template:'示例', templates:['示例'], interval:8, skip:'', protect:'', installed:2, scoped:1, baseline:2, applist:1};
  const calls = [], names = [];
  const ctx = {document:{getElementById:el, createElement:element, body:element()},
    HMA_STATUS:{...data}, console, setInterval:()=>0, clearTimeout,
    setTimeout:(fn, ms)=>ms >= 8000 ? setTimeout(fn, 80) : 0};
  ctx.window = ctx;
  if (!opts.offline) ctx.ksu = {exec(command, options, name) {
    assert.equal(typeof name, 'string'); assert.match(name, /^[A-Za-z_$][\w$]*$/);
    assert.equal(typeof ctx[name], 'function'); JSON.parse(options);
    names.push(name);
    const op = command.replace(/^.*?hma-autoapply'?\s+/, '').replace(/'/g, '');
    calls.push(op);
    const reply = (c, out='', err='') => queueMicrotask(()=>ctx[name](c, out, err));
    if (op === 'status --json') return reply(0, '-----\n'+JSON.stringify(data)+'\n');
    if (op === 'set notify 1' || op === 'set notify 0') {
      if (opts.timeout) return;
      if (opts.error) return reply(1, '', 'write failed');
      if (!opts.ignoreWrite) data.notify = Number(op.slice(-1));
      return reply(0, '已保存');
    }
    throw Error('本次不应调用：'+op);
  }};
  vm.runInNewContext(code, ctx);
  ctx.render({...data});
  function toggle(to) { el('notify').checked = to; el('notify').handlers.change(); }
  const message = () => el('saveResult').textContent || el('toast').textContent;
  return {ctx, data, calls, names, el, toggle, message};
}

test('点击和轮询之间保持草稿；只写 notify，保存后实时读回；可再次关闭', async () => {
  const p = page(); p.toggle(true); await p.ctx.loadStatus();
  assert.equal(p.el('notify').checked, true);
  await p.ctx.save();
  assert.equal(p.data.notify, 1); assert.match(p.message(), /已保存/);
  assert.deepEqual(p.calls.filter(x => x !== 'status --json'), ['set notify 1']);
  assert.equal(p.calls.at(-1), 'status --json'); assert.equal(p.el('notify').checked, true);
  p.toggle(false); await p.ctx.save(); assert.equal(p.data.notify, 0);
  assert.equal(new Set(p.names).size, p.names.length);
  assert.ok(p.names.every(n => !Object.hasOwn(p.ctx, n)));
});
for (const problem of ['error', 'timeout', 'ignoreWrite', 'offline']) {
  test('保存未确认时保留选择：'+problem, async () => {
    const p = page({[problem]:true}); p.toggle(true); await p.ctx.save();
    assert.equal(p.data.notify, 0); assert.doesNotMatch(p.message(), /已保存/);
    assert.match(p.message(), /失败|未确认/);
    p.ctx.render({...p.data}); assert.equal(p.el('notify').checked, true);
    assert.equal(p.el('save').disabled, false);
    assert.equal(p.calls.filter(c => c.startsWith('set ')).length, problem === 'offline' ? 0 : 1);
    assert.ok(p.names.every(n => !Object.hasOwn(p.ctx, n)));
  });
}
test('重复点保存只派发一次写请求', async () => {
  const p = page(); p.toggle(true); await Promise.all([p.ctx.save(), p.ctx.save()]);
  assert.equal(p.calls.filter(x => x === 'set notify 1').length, 1);
});

test('脚本引用的控件 ID 都存在于页面', () => {
  const ids = ['tpl', 'mode', 'interval', 'enable', 'notify', 'shield', 'shieldDeep', 'shieldPrune', 'skip',
    'save', 'saveResult', 'shieldScan', 'shieldApply', 'shieldPruneBtn', 'sync', 'full', 'start', 'stop',
    'restart', 'baseline', 'diagBtn', 'refresh', 'log', 'logTime', 'probe', 'toast', 'ver',
    'sState', 'sScoped', 'sInst', 'sApplist', 'sManaged', 'sBase', 'sProt', 'dot'];
  for (const id of ids) assert.ok(html.includes('id="' + id + '"'), '页面缺少 #' + id);
  const declared = [...code.matchAll(/var (?:fields|switches) = \{([\s\S]*?)\};/g)]
    .flatMap((m) => [...m[1].matchAll(/([\w$]+)['"]?:/g)].map((k) => k[1]));
  assert.ok(declared.length >= 9);
  for (const key of declared) assert.ok(ids.includes(key), '脚本字段与控件 ID 不一致: ' + key);
});

test('开关按配置键回填，深度与回收开关各自独立', () => {
  const p = page();
  p.ctx.render({...p.data, shield_deep: 1, shield_prune: 0});
  assert.equal(p.el('shieldDeep').checked, true);
  assert.equal(p.el('shieldPrune').checked, false);
  assert.equal(p.el('shield').checked, true);
});