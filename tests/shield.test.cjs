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