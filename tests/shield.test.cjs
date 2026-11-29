// 从交付脚本中提取识别与模板写入函数，在临时目录验证规则和 JSON 修改。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');

const src = readFileSync(join(__dirname, '../module/bin/hma-autoapply'), 'utf8');

function block(name) {
  const start = src.indexOf(name + '() {');
  assert.ok(start >= 0, '未找到函数 ' + name);
  const end = src.indexOf('\n}\n', start);
  assert.ok(end > start, '函数未闭合 ' + name);
  return src.slice(start, end + 2);
}

const rules = ['SHIELD_ROOT', 'SHIELD_LSP', 'SHIELD_VIRT', 'SHIELD_TOOL']
  .map((key) => {
    const line = src.match(new RegExp('^' + key + '=.*$', 'm'));
    assert.ok(line, '未找到 ' + key);
    return line[0];
  })
  .join('\n');

function classify(pkg) {
  const script = rules + '\n' + block('shield_classify') +
    '\nshield_classify "$1" || echo none\n';
  return execFileSync('sh', ['-c', script, 'sh', pkg], { encoding: 'utf8' }).trim();
}

test('status --json 覆盖页面所需字段', () => {
  const keys = ['version', 'running', 'pid', 'enable', 'mode', 'template', 'interval', 'notify', 'shield',
    'shield_deep', 'shield_prune', 'managed', 'skip', 'installed', 'scoped', 'applist', 'baseline', 'protect', 'templates'];
  for (const key of keys) assert.ok(src.includes('"' + key + '":'), 'status 缺少字段 ' + key);
});

test('按精确清单与包名模式分类，普通应用不命中', () => {
  const cases = {
    'com.topjohnwu.magisk': 'root',
    'me.weishu.kernelsu': 'root',
    'com.sukisu.ultra': 'root',
    'org.lsposed.manager': 'lsp',
    'org.lsposed.lspatch': 'lsp',
    'de.robv.android.xposed.installer': 'lsp',
    'com.vmos.pro': 'virt',
    'io.va.exposed': 'virt',
    'moe.shizuku.privileged.api': 'tool',
    'com.example.magiskhelper': 'root',
    'io.github.a13e300.ksuwebui': 'root',
    'me.simpleHook': 'lsp',
    'org.lsposed.lspd': 'lsp',
    'com.vphonegaga.titan': 'virt',
    'com.termux': 'tool',
    'com.tsng.hidemyapplist': 'tool',
    'bin.mt.plus': 'tool',
    'com.example.game': 'none',
    'com.android.virtualization.terminal': 'none',
    'com.miui.virtualsim': 'none',
  };
  for (const [pkg, want] of Object.entries(cases)) {
    assert.equal(classify(pkg), want, pkg);
  }
});

function withConfig(json, callback) {
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    const cfg = join(dir, 'config.json');
    require('node:fs').writeFileSync(cfg, json, 'utf8');
    const script = [
      'DATA="$1"', 'CFG="$2"', 'TEMPLATE="$3"',
      'log() { :; }', 'publish_sys() { :; }',
      block('applist_count'), block('tpl_applist_raw'),
      block('tpl_applist_has'), block('tpl_add_apps'),
      'shift 3', 'tpl_add_apps "$@"', 'cat "$CFG"',
    ].join('\n') + '\n';
    const out = execFileSync('sh', ['-c', script, 'sh', dir, cfg, '示例', ...callback.args], { encoding: 'utf8' });
    return JSON.parse(out.slice(out.indexOf('{')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('只向目标模板追加缺失项，保留其他模板与 scope', () => {
  const before = {
    configVersion: 1,
    templates: {
      '示例': { isWhitelist: false, appList: ['com.a', 'com.b'] },
      '保留': { isWhitelist: true, appList: ['com.x'] },
    },
    scope: { 'com.game': { applyTemplates: ['示例'] } },
  };
  const after = withConfig(JSON.stringify(before), { args: ['com.c', 'com.a', 'com.d'] });
  assert.deepEqual(after.templates['示例'].appList, ['com.a', 'com.b', 'com.c', 'com.d']);
  assert.deepEqual(after.templates['保留'].appList, ['com.x']);
  assert.deepEqual(after.scope, before.scope);
  assert.equal(after.configVersion, 1);
});

test('空 appList 也能插入，单引号与点号包名不变形', () => {
  const before = { templates: { '示例': { isWhitelist: false, appList: [] } }, scope: {} };
  const after = withConfig(JSON.stringify(before), { args: ['com.example.magisk'] });
  assert.deepEqual(after.templates['示例'].appList, ['com.example.magisk']);
});

test('全部已存在时不改写文件内容', () => {
  const text = JSON.stringify({ templates: { '示例': { isWhitelist: false, appList: ['com.a'] } }, scope: {} });
  const after = withConfig(text, { args: ['com.a'] });
  assert.deepEqual(after.templates['示例'].appList, ['com.a']);
});

function withRemove(json, args) {
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    const cfg = join(dir, 'config.json');
    require('node:fs').writeFileSync(cfg, json, 'utf8');
    const script = [
      'DATA="$1"', 'CFG="$2"', 'TEMPLATE="$3"',
      'log() { :; }', 'publish_sys() { :; }',
      block('applist_count'), block('tpl_applist_raw'),
      block('tpl_applist_has'), block('tpl_del_apps'),
      'shift 3', 'tpl_del_apps "$@"', 'cat "$CFG"',
    ].join('\n') + '\n';
    const out = execFileSync('sh', ['-c', script, 'sh', dir, cfg, '示例', ...args], { encoding: 'utf8' });
    return JSON.parse(out.slice(out.indexOf('{')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('删除首尾与中间条目后数组仍是合法 JSON', () => {
  const before = {
    configVersion: 7,
    templates: {
      '示例': { isWhitelist: false, appList: ['com.a', 'com.b', 'com.c', 'com.d'] },
      '保留': { isWhitelist: true, appList: ['com.b'] },
    },
    scope: { 'com.game': { applyTemplates: ['示例'] } },
  };
  const after = withRemove(JSON.stringify(before), ['com.a', 'com.c', 'com.d']);
  assert.deepEqual(after.templates['示例'].appList, ['com.b']);
  assert.deepEqual(after.templates['保留'].appList, ['com.b']);
  assert.deepEqual(after.scope, before.scope);
  assert.equal(after.configVersion, 7);
});

test('删除全部条目得到空数组；不存在的包不改写文件', () => {
  const one = { templates: { '示例': { isWhitelist: false, appList: ['com.example.magisk'] } }, scope: {} };
  const empty = withRemove(JSON.stringify(one), ['com.example.magisk']);
  assert.deepEqual(empty.templates['示例'].appList, []);

  const text = JSON.stringify(one);
  const same = withRemove(text, ['com.not.installed']);
  assert.equal(JSON.stringify(same), text);
});

function withPrune(json, { installed }) {
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    const cfg = join(dir, 'config.json');
    require('node:fs').writeFileSync(cfg, json, 'utf8');
    const script = [
      'DATA="$1"', 'CFG="$2"', 'TEMPLATE="示例"',
      'SHIELD_ROOT="com.topjohnwu.magisk"', 'SHIELD_LSP=""', 'SHIELD_VIRT=""', 'SHIELD_TOOL=""',
      'log() { :; }', 'publish_sys() { :; }',
      'installed_list() { printf "%s\\n" ' + installed.join(' ') + '; }',
      block('scope_keys'), block('applist_count'), block('tpl_applist_raw'), block('tpl_applist_has'),
      block('tpl_del_apps'), block('pkg_scoped'), block('del_entries'), block('del_entry'),
      block('list_add'), block('list_del'), block('list_has'),
      block('prune_pkgs'),
      "tpl_applist_raw | tr ',' '\\n' | sed 's/^\"//; s/\"$//' | grep -v '^$' > \"$1/cand.tpl\"",
      'scope_keys "$CFG" >> "$1/cand.tpl"',
      'sort -u "$1/cand.tpl" > "$1/cand"',
      'prune_pkgs "$1/cand"',
      'cat "$CFG"',
    ].join('\n') + '\n';
    const out = execFileSync('sh', ['-c', script, 'sh', dir, cfg], { encoding: 'utf8' });
    return JSON.parse(out.slice(out.indexOf('{')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('不在安装列表的条目全部回收，包括从未安装的预置项', () => {
  const before = {
    templates: {
      '示例': { isWhitelist: false, appList: ['com.tencent.mm', 'com.example.used', 'com.topjohnwu.magisk'] },
    },
    scope: {},
  };
  const after = withPrune(JSON.stringify(before), { installed: ['com.tencent.mm'] });
  assert.deepEqual(after.templates['示例'].appList, ['com.tencent.mm']);
});

test('作用域回收未安装条目，保留仍安装的', () => {
  const before = {
    templates: { '示例': { isWhitelist: false, appList: ['com.tencent.mm'] } },
    scope: {
      'com.tencent.mm': { isWhitelist: false },
      'com.example.gone': { isWhitelist: false },
    },
  };
  const after = withPrune(JSON.stringify(before), { installed: ['com.tencent.mm'] });
  assert.deepEqual(Object.keys(after.scope), ['com.tencent.mm']);
});
test('批量删除作用域只同步一次 hook 配置', () => {
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    const cfg = join(dir, 'config.json');
    const scope = {};
    for (const p of ['com.a', 'com.b', 'com.c', 'com.keep']) scope[p] = { isWhitelist: false };
    require('node:fs').writeFileSync(cfg, JSON.stringify({ templates: {}, scope }), 'utf8');
    const gone = join(dir, 'gone');
    require('node:fs').writeFileSync(gone, ['com.a', 'com.b', 'com.c', ''].join('\n'), 'utf8');
    const script = [
      'DATA="$1"', 'CFG="$2"',
      'log() { :; }',
      'publish_sys() { printf "x\n" >> "$DATA/publish.log"; }',
      block('list_del'), block('del_entries'),
      'del_entries "$3"',
    ].join('\n') + '\n';
    execFileSync('sh', ['-c', script, 'sh', dir, cfg, gone]);
    const after = JSON.parse(require('node:fs').readFileSync(cfg, 'utf8'));
    assert.deepEqual(Object.keys(after.scope), ['com.keep']);
    assert.equal(require('node:fs').readFileSync(join(dir, 'publish.log'), 'utf8').trim(), 'x');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('默认全量套用：配置模板与兜底值都为 full', () => {
  assert.match(src, /^MODE=full$/m, 'config 默认值应为 full');
  assert.match(src, /\[ -n "\$MODE" \] \|\| MODE="full"/, '兜底值应为 full');
});

test('批量写入作用域只同步一次 hook 配置', () => {
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    const cfg = join(dir, 'config.json');
    require('node:fs').writeFileSync(cfg, JSON.stringify({ templates: { '示例': { appList: [] } }, scope: {} }), 'utf8');
    const list = join(dir, 'add');
    require('node:fs').writeFileSync(list, ['com.a', 'com.b', 'com.c', ''].join('\n'), 'utf8');
    const script = [
      'DATA="$1"', 'CFG="$2"', 'TEMPLATE="示例"',
      'log() { :; }',
      'publish_sys() { printf "x\\n" >> "$DATA/publish.log"; }',
      block('add_entries'),
      'add_entries "$3"',
    ].join('\n') + '\n';
    execFileSync('sh', ['-c', script, 'sh', dir, cfg, list]);
    const after = JSON.parse(require('node:fs').readFileSync(cfg, 'utf8'));
    assert.deepEqual(Object.keys(after.scope), ['com.a', 'com.b', 'com.c']);
    assert.deepEqual(after.scope['com.a'].applyTemplates, ['示例']);
    assert.equal(require('node:fs').readFileSync(join(dir, 'publish.log'), 'utf8').trim(), 'x');
    const managed = require('node:fs').readFileSync(join(dir, 'managed.scope.txt'), 'utf8').trim().split('\n');
    assert.deepEqual(managed, ['com.a', 'com.b', 'com.c']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
