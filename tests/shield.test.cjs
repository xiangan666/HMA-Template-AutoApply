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
      block('line_count'), block('applist_count'), block('tpl_applist_raw'),
      block('tpl_applist_has'), block('tpl_snapshot'), block('tpl_add_apps'),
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
      block('line_count'), block('applist_count'), block('tpl_applist_raw'),
      block('tpl_applist_has'), block('tpl_snapshot'), block('tpl_del_apps'),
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

// 构造 prune 运行环境：healthy 时把安装列表补到 40 条，模拟正常设备；
// 否则按传入名单原样返回，用于覆盖「安装列表异常」保护。
function pruneRun(json, { installed, healthy = true, backup = null }) {
  const pkgs = installed.slice();
  if (healthy) {
    for (let i = 0; pkgs.length < 40; i += 1) pkgs.push('com.fill.' + String(i).padStart(3, '0'));
  }
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    const cfg = join(dir, 'config.json');
    require('node:fs').writeFileSync(cfg, json, 'utf8');
    if (backup) require('node:fs').writeFileSync(join(dir, 'tpl-backup.txt'), backup.join('\n') + '\n', 'utf8');
    const script = [
      'DATA="$1"', 'CFG="$2"', 'TEMPLATE="示例"',
      'SHIELD_ROOT="com.topjohnwu.magisk"', 'SHIELD_LSP=""', 'SHIELD_VIRT=""', 'SHIELD_TOOL=""',
      'log() { printf "%s\\n" "$*" >> "$DATA/log.txt"; }', 'publish_sys() { :; }',
      'installed_list() { printf "%s\\n" ' + pkgs.map((p) => "'" + p + "'").join(' ') + '; }',
      block('line_count'), block('scope_keys'), block('applist_count'), block('tpl_applist_raw'),
      block('tpl_applist_has'), block('tpl_snapshot'), block('tpl_add_apps'), block('tpl_del_apps'),
      block('pkg_scoped'), block('del_entries'), block('del_entry'),
      block('list_add'), block('list_del'), block('list_has'),
      block('prune_pkgs'),
      "tpl_applist_raw | tr ',' '\\n' | sed 's/^\"//; s/\"$//' | grep -v '^$' > \"$1/cand.tpl\"",
      'scope_keys "$CFG" >> "$1/cand.tpl"',
      'sort -u "$1/cand.tpl" > "$1/cand"',
      'tpl_snapshot',
      'prune_pkgs "$1/cand"',
      'printf "rc=%s\\n" "$?"',
      'cat "$CFG"',
    ].join('\n') + '\n';
    const out = execFileSync('sh', ['-c', script, 'sh', dir, cfg], { encoding: 'utf8' });
    const rc = Number((out.match(/^rc=(\d+)$/m) || [])[1]);
    const log = require('node:fs').existsSync(join(dir, 'log.txt'))
      ? require('node:fs').readFileSync(join(dir, 'log.txt'), 'utf8') : '';
    const snapPath = join(dir, 'tpl-backup.txt');
    const snap = require('node:fs').existsSync(snapPath)
      ? require('node:fs').readFileSync(snapPath, 'utf8').trim().split('\n').filter(Boolean) : null;
    return { json: JSON.parse(out.slice(out.indexOf('{'))), rc, log, snap };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function withPrune(json, opts) {
  return pruneRun(json, opts).json;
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

test('安装列表异常时跳过回收，配置与名单保持原样', () => {
  const before = {
    templates: { '示例': { isWhitelist: false, appList: ['com.tencent.mm', 'com.example.used'] } },
    scope: { 'com.tencent.mm': { isWhitelist: false }, 'com.example.gone': { isWhitelist: false } },
  };
  const text = JSON.stringify(before);
  const run = pruneRun(text, { installed: [], healthy: false });
  assert.equal(run.rc, 4, '异常名单应返回 4');
  assert.match(run.log, /安装列表异常（1\/0），跳过本轮/);
  assert.equal(JSON.stringify(run.json), text);
  assert.deepEqual(run.snap, ['com.tencent.mm', 'com.example.used'], '回收前应先写快照');
});

test('回收写快照，整批删除后快照仍是删除前的名单', () => {
  const before = {
    templates: { '示例': { isWhitelist: false, appList: ['com.example.a', 'com.example.b'] } },
    scope: {},
  };
  const run = pruneRun(JSON.stringify(before), { installed: [] });
  assert.equal(run.rc, 0);
  assert.deepEqual(run.json.templates['示例'].appList, []);
  assert.deepEqual(run.snap, ['com.example.a', 'com.example.b']);
});

// 在临时目录运行 shield_restore：快照来自 $DATA/tpl-backup.txt
function restoreRun(json, { installed, backup = null, args = [], healthy = true }) {
  const pkgs = installed.slice();
  if (healthy) {
    for (let i = 0; pkgs.length < 40; i += 1) pkgs.push('com.fill.' + String(i).padStart(3, '0'));
  }
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    const cfg = join(dir, 'config.json');
    require('node:fs').writeFileSync(cfg, json, 'utf8');
    if (backup) require('node:fs').writeFileSync(join(dir, 'tpl-backup.txt'), backup.join('\n') + '\n', 'utf8');
    const script = [
      'DATA="$1"', 'CFG="$2"', 'TEMPLATE="示例"',
      'resolve_cfg() { :; }', 'publish_sys() { :; }',
      'log() { printf "%s\\n" "$*" >> "$DATA/log.txt"; }',
      'installed_list() { printf "%s\\n" ' + pkgs.map((p) => "'" + p + "'").join(' ') + '; }',
      block('line_count'), block('applist_count'), block('tpl_applist_raw'),
      block('tpl_applist_has'), block('tpl_snapshot'), block('tpl_add_apps'), block('list_add'),
      block('shield_restore'),
      'shift 2', 'shield_restore "$@"', 'printf "rc=%s\\n" "$?"',
      'cat "$CFG"',
    ].join('\n') + '\n';
    const out = execFileSync('sh', ['-c', script, 'sh', dir, cfg, ...args], { encoding: 'utf8' });
    const rc = Number((out.match(/^rc=(\d+)$/m) || [])[1]);
    return { json: JSON.parse(out.slice(out.indexOf('{'))), rc };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('shield restore 从快照恢复黑名单', () => {
  const before = { templates: { '示例': { isWhitelist: false, appList: [] } }, scope: {} };
  const run = restoreRun(JSON.stringify(before), {
    installed: ['com.tencent.mm', 'com.example.used'],
    backup: ['com.tencent.mm', 'com.example.used'],
  });
  assert.equal(run.rc, 0);
  assert.deepEqual(run.json.templates['示例'].appList, ['com.tencent.mm', 'com.example.used']);
});

test('shield restore 跳过已不在安装列表的包', () => {
  const before = { templates: { '示例': { isWhitelist: false, appList: [] } }, scope: {} };
  const run = restoreRun(JSON.stringify(before), {
    installed: ['com.tencent.mm'],
    backup: ['com.tencent.mm', 'com.example.gone'],
  });
  assert.equal(run.rc, 0);
  assert.deepEqual(run.json.templates['示例'].appList, ['com.tencent.mm']);
});

test('shield restore 在安装列表异常时按快照全量写回', () => {
  const before = { templates: { '示例': { isWhitelist: false, appList: [] } }, scope: {} };
  const run = restoreRun(JSON.stringify(before), {
    installed: [],
    healthy: false,
    backup: ['com.tencent.mm', 'com.example.gone'],
  });
  assert.equal(run.rc, 0);
  assert.deepEqual(run.json.templates['示例'].appList, ['com.tencent.mm', 'com.example.gone']);
});

test('shield restore 支持显式包名，快照缺失时按参数恢复', () => {
  const before = { templates: { '示例': { isWhitelist: false, appList: [] } }, scope: {} };
  const run = restoreRun(JSON.stringify(before), {
    installed: ['com.tencent.mm'],
    args: ['com.tencent.mm', 'com.other.app'],
  });
  assert.equal(run.rc, 0);
  assert.deepEqual(run.json.templates['示例'].appList, ['com.tencent.mm']);
});

test('sync 在安装列表过少时跳过本轮，不清空基线', () => {
  assert.match(src, /sy_n=\$\(line_count "\$DATA\/installed\.txt"\)/, 'sync 应统计安装列表条数');
  assert.match(src, /安装列表异常（\$sy_n 条），跳过本轮/, 'sync 应有跳过日志');
  assert.match(src, /保留旧 known\.txt/, 'known.txt 只在名单可信时覆盖');
});

// 构造宿主解析环境：存在 HMA-OSS 配置时应优先选中并标记 host=oss
function resolveHost({ oss = false, legacy = false, cfgFile = '' }) {
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    if (oss) {
      require('node:fs').mkdirSync(join(dir, 'hide_my_applist_test'), { recursive: true });
      require('node:fs').writeFileSync(join(dir, 'hide_my_applist_test', 'config.json'), '{"templates":{},"scope":{}}', 'utf8');
    }
    if (legacy) require('node:fs').writeFileSync(join(dir, 'legacy.json'), '{"templates":{},"scope":{}}', 'utf8');
    const script = [
      'CFG_FILE="$3"', 'CFG_REAL="$1/legacy.json"', 'CFG_ALT="$1/alt.json"',
      'CFG_OSS_GLOB="$1/hide_my_applist_*/config.json"',
      block('resolve_cfg'),
      'resolve_cfg', 'printf "%s|%s\\n" "$HOST" "$CFG"',
    ].join('\n') + '\n';
    const out = execFileSync('sh', ['-c', script, 'sh', dir, '', cfgFile], { encoding: 'utf8' }).trim();
    const [host, cfg] = out.split('|');
    return { host, cfg };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('存在 HMA-OSS 配置时优先使用并标记 host=oss', () => {
  const r = resolveHost({ oss: true, legacy: true });
  assert.equal(r.host, 'oss');
  assert.match(r.cfg, /hide_my_applist_test\/config\.json$/);
});

test('没有 HMA-OSS 配置时回落到旧版 HMA 路径', () => {
  const r = resolveHost({ legacy: true });
  assert.equal(r.host, 'hma');
  assert.match(r.cfg, /legacy\.json$/);
});

test('CFG_FILE 指向 HMA-OSS 目录时同样标记 host=oss', () => {
  const r = resolveHost({ cfgFile: '/data/misc/hide_my_applist_abc/config.json' });
  assert.equal(r.host, 'oss');
  assert.equal(r.cfg, '/data/misc/hide_my_applist_abc/config.json');
});

test('HMA-OSS 模式下发布只记日志，不复制 hook 配置', () => {
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    const cfg = join(dir, 'config.json');
    require('node:fs').writeFileSync(cfg, '{"templates":{},"scope":{}}', 'utf8');
    const script = [
      'HOST="oss"', 'CFG="$1"', 'LOGF="$1.log"',
      'log() { printf "%s\\n" "$*" >> "$LOGF"; }',
      'hook_cfgs() { printf "%s\\n" "$1/hook.json"; }',
      block('publish_sys'),
      'publish_sys',
    ].join('\n') + '\n';
    execFileSync('sh', ['-c', script, 'sh', cfg]);
    assert.equal(require('node:fs').existsSync(join(dir, 'hook.json')), false, '不应写 hook 配置');
    assert.match(require('node:fs').readFileSync(cfg + '.log', 'utf8'), /publish: hma-oss/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('嵌套对象的 scope 条目：统计与删除按括号配平', () => {
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    const cfg = join(dir, 'config.json');
    const entry = (tpl) => ({
      useWhitelist: false,
      excludeSystemApps: true,
      applyTemplates: [tpl],
      applyPresets: [],
      extraSettings: { settingsList: [] },
      extraAppList: [],
    });
    const before = {
      configVersion: 95,
      templates: { '示例': { isWhitelist: false, appList: ['com.x'] } },
      scope: { 'com.a': entry('示例'), 'com.b': entry('示例') },
    };
    require('node:fs').writeFileSync(cfg, JSON.stringify(before), 'utf8');
    require('node:fs').writeFileSync(join(dir, 'del'), 'com.a\n', 'utf8');
    const script = [
      'DATA="$1"', 'CFG="$2"', 'LOGF="$1/log"',
      'log() { :; }', 'publish_sys() { :; }', 'own_cfg() { :; }',
      block('scope_keys'), block('del_entries'),
      'scope_keys "$CFG" | sort | tr "\\n" " "',
      'del_entries "$1/del"',
      'cat "$CFG"',
    ].join('\n') + '\n';
    const out = execFileSync('sh', ['-c', script, 'sh', dir, cfg], { encoding: 'utf8' });
    const keys = out.slice(0, out.indexOf('{')).trim();
    assert.equal(keys, 'com.a com.b', 'scope_keys 只应输出包名');
    const after = JSON.parse(out.slice(out.indexOf('{')));
    assert.deepEqual(Object.keys(after.scope), ['com.b']);
    assert.deepEqual(after.scope['com.b'].applyTemplates, ['示例'], '嵌套字段应保留');
    assert.deepEqual(after.scope['com.b'].extraSettings, { settingsList: [] });
    assert.deepEqual(after.templates['示例'].appList, ['com.x']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('黑名单成员不套用模板：scope_drop_tpl 从作用域移除', () => {
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    const cfg = join(dir, 'config.json');
    const entry = () => ({ useWhitelist: false, applyTemplates: ['示例'], extraSettings: { settingsList: [] } });
    const before = {
      configVersion: 95,
      templates: { '示例': { isWhitelist: false, appList: ['com.root.tool', 'com.lsp.manager'] } },
      scope: { 'com.root.tool': entry(), 'com.lsp.manager': entry(), 'com.game': entry() },
    };
    require('node:fs').writeFileSync(cfg, JSON.stringify(before), 'utf8');
    const script = [
      'DATA="$1"', 'CFG="$2"', 'TEMPLATE="示例"', 'LOGF="$1/log"',
      'log() { printf "%s\\n" "$*" >> "$LOGF"; }',
      'publish_sys() { :; }', 'own_cfg() { :; }',
      block('line_count'), block('scope_keys'), block('tpl_applist_raw'), block('del_entries'), block('scope_drop_tpl'),
      'scope_drop_tpl',
      'cat "$CFG"',
    ].join('\n') + '\n';
    const out = execFileSync('sh', ['-c', script, 'sh', dir, cfg], { encoding: 'utf8' });
    const after = JSON.parse(out.slice(out.indexOf('{')));
    assert.deepEqual(Object.keys(after.scope), ['com.game'], '黑名单应用应移出作用域');
    assert.deepEqual(after.templates['示例'].appList, ['com.root.tool', 'com.lsp.manager'], '黑名单本身不变');
    assert.match(require('node:fs').readFileSync(join(dir, 'log'), 'utf8'), /从作用域移除黑名单应用 2 个/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('管理器靠规则自动识别，不维护固定清单', () => {
  const script = [
    'SHIELD_ROOT="com.topjohnwu.magisk"',
    'SHIELD_LSP="org.lsposed.manager"',
    'SHIELD_VIRT=""',
    'SHIELD_TOOL="org.frknkrc44.hma_oss"',
    block('shield_classify'),
    'for p in me.weishu.kernelsu org.lsposed.manager org.frknkrc44.hma_oss com.topjohnwu.magisk bin.mt.termex com.huluxia.gametools com.example.app; do',
    '  printf "%s=%s\\n" "$p" "$(shield_classify "$p" || echo none)"',
    'done',
  ].join('\n') + '\n';
  const out = execFileSync('sh', ['-c', script], { encoding: 'utf8' });
  const got = {};
  for (const line of out.trim().split('\n')) {
    const [pkg, cat] = line.split('=');
    got[pkg] = cat;
  }
  assert.equal(got['me.weishu.kernelsu'], 'root', 'KSU 管理器应识别为 root');
  assert.equal(got['org.lsposed.manager'], 'lsp', 'LSPosed 管理器应识别为 lsp');
  assert.equal(got['org.frknkrc44.hma_oss'], 'tool', 'HMA-OSS 管理器应识别为 tool');
  assert.equal(got['com.topjohnwu.magisk'], 'root', 'Magisk 应识别为 root');
  assert.equal(got['bin.mt.termex'], 'tool', 'MT 管理器家族应识别为 tool');
  assert.equal(got['com.huluxia.gametools'], 'tool', '游戏修改工具应识别为 tool');
  assert.equal(got['com.example.app'], 'none', '普通应用不入选');
  assert.doesNotMatch(src, /HIDE_ALWAYS/, '不该再有写死的管理器黑名单');
  assert.match(src, /lib\(lsplant\|sandhook\|dobby\|substrate\|frida\|lspd\|xposed\)/, '缺少内嵌 Hook 库探测');
  assert.match(src, /shield_scan_list 1 "\$DATA\/\.rs\.detect"/, 'rescan 应做深度探测');
});

test('保护名单包含 HMA-OSS 管理器，sync 会清理作用域里的保护项', () => {
  const line = src.match(/^PROTECT_DEFAULT="([^"]*)"/m);
  assert.ok(line, '缺少 PROTECT_DEFAULT');
  assert.ok(line[1].split(' ').includes('org.frknkrc44.hma_oss'), '保护名单应含 HMA-OSS');
  assert.ok(line[1].split(' ').includes('com.tsng.hidemyapplist'), '保护名单应含旧版 HMA');
  assert.match(src, /protect: 已从作用域移除保护名单条目/);
  assert.match(src, /migrate-oss\) do_migrate_oss/);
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