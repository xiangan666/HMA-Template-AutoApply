// 用最小 ZIP 构造假 APK，验证深度探测的 Xposed / 权限信号。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync, mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');

const src = readFileSync(join(__dirname, '../module/bin/hma-autoapply'), 'utf8');
const start = src.indexOf('shield_probe_apk() {');
assert.ok(start >= 0, '未找到 shield_probe_apk');
const probe = src.slice(start, src.indexOf('\n}\n', start) + 3);

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// 仅存储方式，不压缩；Node 内置模块即可生成，避免依赖 zip 命令。
function zipStore(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = Buffer.from(content, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt32LE(crc32(data), 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cd, nameBuf]));
    offset += local.length + nameBuf.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, cdBuf, eocd]);
}

function probeWith(files, perm) {
  const dir = mkdtempSync(join(__dirname, '.tmp-'));
  try {
    const apk = join(dir, 'base.apk');
    writeFileSync(apk, zipStore(files));
    const script = [
      'SHIELD_WEAK=0',
      'pm() { echo "package:$APK"; }',
      'dumpsys() { [ "$DUMP_PERM" = "1" ] && echo "android.permission.ACCESS_SUPERUSER"; }',
      probe,
      'shield_probe_apk com.fake || echo none',
    ].join('\n') + '\n';
    return execFileSync('sh', ['-c', script], {
      encoding: 'utf8',
      env: { ...process.env, APK: apk, DUMP_PERM: perm ? '1' : '0' },
    }).trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('APK 含 assets/xposed_init 判为 Xposed 模块', () => {
  assert.equal(probeWith({ 'assets/xposed_init': 'com.example.Hook\n' }, false), 'lsp:apk');
});

test('META-INF/xposed 元数据同样判为模块', () => {
  assert.equal(probeWith({ 'META-INF/xposed/module.prop': 'minApiVersion=93\n' }, false), 'lsp:apk');
});

test('manifest 中的 xposedmodule 判为模块', () => {
  assert.equal(probeWith({ 'AndroidManifest.xml': 'meta-data xposedmodule xposedminversion' }, false), 'lsp:manifest');
});

test('声明 ACCESS_SUPERUSER 判为 root 客户端', () => {
  assert.equal(probeWith({ 'AndroidManifest.xml': 'android:name="android.permission.INTERNET"' }, true), 'root:perm');
});

test('无任何信号时不误报', () => {
  assert.equal(probeWith({ 'AndroidManifest.xml': 'android.permission.INTERNET', 'classes.dex': 'normal' }, false), 'none');
});