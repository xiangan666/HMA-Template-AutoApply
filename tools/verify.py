#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""项目自检：版本一致性、语法、文档齐备、链接、敏感信息与构建产物。

用法：
    python3 tools/verify.py            # 全量检查
    python3 tools/verify.py --quiet    # 仅输出失败项与总结

退出码：0 全部通过，1 存在失败项。
"""
from __future__ import annotations

import argparse
import hashlib
import html.parser
import py_compile
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODULE = ROOT / "module"
DIST = ROOT / "dist"

REQUIRED_DOCS = [
    "README.md",
    "CHANGELOG.md",
    "LICENSE",
    "CONTRIBUTING.md",
    "SECURITY.md",
    "CODE_OF_CONDUCT.md",
    "docs/architecture.md",
    "docs/api.md",
    "docs/deployment.md",
    "docs/troubleshooting.md",
    "docs/adr/README.md",
]

VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}
OPTIONAL_CLOSE = {
    "p", "li", "dt", "dd", "tr", "th", "td", "option",
    "thead", "tbody", "tfoot", "html", "head", "body",
}
SECRET_PATTERNS = [
    (re.compile(r"ghp_[A-Za-z0-9]{20,}"), "GitHub personal token"),
    (re.compile(r"github_pat_[A-Za-z0-9_]{20,}"), "GitHub fine-grained token"),
    (re.compile(r"AKIA[0-9A-Z]{16}"), "AWS access key id"),
    (re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----"), "private key"),
    (re.compile(r"(?i)(api[_-]?key|secret|token)\s*[:=]\s*['\"][A-Za-z0-9/+_-]{16,}['\"]"), "硬编码凭据"),
]
BINARY_SUFFIX = {".zip", ".db", ".png", ".jpg", ".jpeg", ".webp", ".pyc", ".so"}

results: list[tuple[bool, str]] = []


def ok(msg: str) -> None:
    results.append((True, msg))


def fail(msg: str) -> None:
    results.append((False, msg))


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def version_code(ver: str) -> int | None:
    m = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", ver)
    if not m:
        return None
    major, minor, patch = (int(x) for x in m.groups())
    return major * 10000 + minor * 100 + patch


def check_version() -> str | None:
    vf = ROOT / "VERSION"
    if not vf.is_file():
        fail("VERSION 文件缺失")
        return None
    ver = read_text(vf).strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", ver):
        fail(f"VERSION 不是 SemVer：{ver!r}")
        return None
    ok(f"VERSION = {ver}")

    prop = {}
    for line in read_text(MODULE / "module.prop").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            prop[k.strip()] = v.strip()
    if prop.get("version") != f"v{ver}":
        fail(f"module.prop version={prop.get('version')!r}，期望 v{ver}")
    else:
        ok(f"module.prop version = v{ver}")
    expected_code = version_code(ver)
    if str(expected_code) != prop.get("versionCode"):
        fail(f"module.prop versionCode={prop.get('versionCode')!r}，期望 {expected_code}")
    else:
        ok(f"module.prop versionCode = {expected_code}")

    m = re.search(r'^VERSION="([^"]+)"', read_text(MODULE / "bin" / "hma-autoapply"), re.M)
    if not m or m.group(1) != ver:
        fail(f"bin/hma-autoapply VERSION={m.group(1) if m else '未找到'}，期望 {ver}")
    else:
        ok(f"bin/hma-autoapply VERSION = {ver}")

    m = re.search(r'id="ver">v?([0-9][0-9.]*)<', read_text(MODULE / "webroot" / "index.html"))
    if not m or m.group(1) != ver:
        fail(f"index.html 版本徽章={m.group(1) if m else '未找到'}，期望 {ver}")
    else:
        ok(f"index.html 版本徽章 = {ver}")

    changelog = read_text(ROOT / "CHANGELOG.md")
    if re.search(rf"^## \[{re.escape(ver)}\]", changelog, re.M):
        ok(f"CHANGELOG 含 {ver} 版本节")
    else:
        fail(f"CHANGELOG 缺少 ## [{ver}] 版本节")
    if not re.search(r"^## \[Unreleased\]", changelog, re.M):
        fail("CHANGELOG 缺少 Unreleased 节")
    return ver


def check_shell() -> None:
    sh = shutil.which("sh")
    scripts = sorted(list(MODULE.rglob("*.sh")) + [MODULE / "bin" / "hma-autoapply"])
    if not sh:
        fail("找不到 sh，跳过 Shell 语法检查")
        return
    bad = []
    for p in scripts:
        proc = subprocess.run([sh, "-n", str(p)], capture_output=True, text=True)
        if proc.returncode != 0:
            bad.append(f"{p.relative_to(ROOT)}: {proc.stderr.strip()}")
    if bad:
        for item in bad:
            fail(f"sh -n 失败 {item}")
    else:
        ok(f"sh -n 通过：{len(scripts)} 个脚本")


def check_python() -> None:
    files = sorted((ROOT / "tools").glob("*.py"))
    if not files:
        fail("tools/ 下没有 Python 脚本")
        return
    bad = []
    with tempfile.TemporaryDirectory() as td:
        for i, p in enumerate(files):
            try:
                py_compile.compile(str(p), cfile=str(Path(td) / f"{i}.pyc"), doraise=True)
            except py_compile.PyCompileError as exc:
                bad.append(f"{p.relative_to(ROOT)}: {exc.msg.strip()}")
    if bad:
        for item in bad:
            fail(f"py_compile 失败 {item}")
    else:
        ok(f"py_compile 通过：{len(files)} 个脚本")


class TagBalance(html.parser.HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: list[tuple[str, set[str]]] = []
        self.errors: list[str] = []
        self.notes: list[str] = []

    @staticmethod
    def _classes(attrs) -> set[str]:
        for k, v in attrs:
            if k == "class" and v:
                return set(v.split())
        return set()

    def _row_ancestor(self) -> bool:
        return any(t == "div" and "row" in c for t, c in self.stack)

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag in VOID_TAGS:
            return
        classes = self._classes(attrs)
        if tag == "div" and "row" in classes and self._row_ancestor():
            self.errors.append("div.row 嵌套在另一个 div.row 内，表单行会挤成一行")
        self.stack.append((tag, classes))

    def handle_startendtag(self, tag: str, attrs) -> None:
        return

    def handle_endtag(self, tag: str) -> None:
        if tag in VOID_TAGS:
            return
        tags = [t for t, _ in self.stack]
        if tags and tags[-1] == tag:
            self.stack.pop()
            return
        if tag in tags:
            idx = len(tags) - 1 - tags[::-1].index(tag)
            for dropped in [t for t, _ in self.stack[idx + 1:]]:
                if dropped not in OPTIONAL_CLOSE:
                    self.notes.append(f"<{dropped}> 未显式闭合（位于 </{tag}> 前）")
            del self.stack[idx:]
            return
        self.errors.append(f"多余的 </{tag}>")

    def close(self) -> None:
        super().close()
        for tag, _ in self.stack:
            if tag not in OPTIONAL_CLOSE:
                self.errors.append(f"<{tag}> 未闭合")


def check_html() -> None:
    p = MODULE / "webroot" / "index.html"
    parser = TagBalance()
    parser.feed(read_text(p))
    parser.close()
    if parser.errors:
        for e in parser.errors[:10]:
            fail(f"index.html 标签不配平：{e}")
    else:
        ok(f"HTML 标签配平：{p.relative_to(ROOT)}")


def check_docs() -> None:
    missing = [d for d in REQUIRED_DOCS if not (ROOT / d).is_file()]
    if missing:
        for d in missing:
            fail(f"必备文档缺失：{d}")
    else:
        ok(f"必备文档齐备：{len(REQUIRED_DOCS)} 项")
    for name in (".gitignore", ".gitattributes", ".editorconfig"):
        if not (ROOT / name).is_file():
            fail(f"缺少 {name}")
    if (ROOT / ".gitignore").is_file() and (ROOT / ".editorconfig").is_file():
        ok(".gitignore / .gitattributes / .editorconfig 就位")


def check_links() -> None:
    pattern = re.compile(r"\[[^\]]*\]\(([^)\s]+)\)")
    files = [ROOT / "README.md"] + sorted((ROOT / "docs").rglob("*.md"))
    bad = []
    total = 0
    for f in files:
        if not f.is_file():
            continue
        for target in pattern.findall(read_text(f)):
            if target.startswith(("http://", "https://", "mailto:", "#")):
                continue
            path = target.split("#", 1)[0]
            if not path:
                continue
            total += 1
            if not (f.parent / path).exists():
                bad.append(f"{f.relative_to(ROOT)} -> {target}")
    if bad:
        for b in bad:
            fail(f"相对链接失效：{b}")
    else:
        ok(f"Markdown 相对链接有效：{total} 条")


def check_secrets() -> None:
    hits = []
    for p in ROOT.rglob("*"):
        if not p.is_file():
            continue
        rel = p.relative_to(ROOT)
        if rel.parts[0] in {".git", "dist"} or p.suffix.lower() in BINARY_SUFFIX:
            continue
        try:
            text = read_text(p)
        except OSError:
            continue
        for rx, label in SECRET_PATTERNS:
            if rx.search(text):
                hits.append(f"{rel}（{label}）")
    if hits:
        for h in hits:
            fail(f"疑似敏感信息：{h}")
    else:
        ok("敏感信息扫描：无命中")


def check_dist(ver: str | None) -> None:
    if not DIST.is_dir():
        fail("dist/ 目录不存在")
        return
    src = {
        p.relative_to(MODULE).as_posix()
        for p in MODULE.rglob("*")
        if p.is_file() and not p.name.startswith(".")
    }
    zips = sorted(DIST.glob("*.zip"))
    if not zips:
        fail("dist/ 下没有 zip 产物")
        return
    for z in zips:
        with zipfile.ZipFile(z) as zf:
            names = {n for n in zf.namelist() if not n.endswith("/")}
            if "module.prop" not in names:
                fail(f"{z.name} 根目录缺少 module.prop")
            extra = names - src
            lost = src - names
            if extra:
                fail(f"{z.name} 含多余文件：{', '.join(sorted(extra)[:5])}")
            if lost:
                fail(f"{z.name} 缺少源文件：{', '.join(sorted(lost)[:5])}")
            bad_mode = []
            for info in zf.infolist():
                if info.is_dir():
                    continue
                mode = (info.external_attr >> 16) & 0o777
                need_exec = info.filename.endswith(".sh") or info.filename.endswith("hma-autoapply")
                if need_exec and not mode & 0o111:
                    bad_mode.append(info.filename)
                if not need_exec and mode & 0o111:
                    bad_mode.append(info.filename)
            if bad_mode:
                fail(f"{z.name} 权限位异常：{', '.join(bad_mode[:5])}")
            if z.name == f"hma_autoapply_{ver}.zip":
                inner = zf.read("module.prop").decode("utf-8", "replace")
                if f"version=v{ver}" not in inner:
                    fail(f"{z.name} 内 module.prop 版本与 VERSION 不一致")
                else:
                    ok(f"{z.name} 内容与当前 module/ 一致（{len(names)} 个文件）")
    sums = DIST / "SHA256SUMS"
    if not sums.is_file():
        fail("dist/SHA256SUMS 缺失")
        return
    bad = []
    for line in read_text(sums).splitlines():
        line = line.strip()
        if not line:
            continue
        parts = line.split()
        if len(parts) != 2:
            bad.append(f"格式异常：{line}")
            continue
        digest, name = parts[0], parts[1].lstrip("*")
        target = DIST / name
        if not target.is_file():
            bad.append(f"缺少文件：{name}")
            continue
        actual = hashlib.sha256(target.read_bytes()).hexdigest()
        if actual != digest:
            bad.append(f"摘要不符：{name}")
        else:
            ok(f"SHA256 匹配：{name}")
    for b in bad:
        fail(b)


def main() -> int:
    ap = argparse.ArgumentParser(description="HMA-Template-AutoApply 项目自检")
    ap.add_argument("--quiet", action="store_true", help="只输出失败项与总结")
    args = ap.parse_args()

    ver = check_version()
    check_shell()
    check_python()
    check_html()
    check_docs()
    check_links()
    check_secrets()
    check_dist(ver)

    failed = [m for good, m in results if not good]
    if not args.quiet:
        for good, msg in results:
            print(f"[{'ok' if good else 'fail'}] {msg}")
    else:
        for msg in failed:
            print(f"[fail] {msg}")

    total = len(results)
    print(f"\n{total - len(failed)}/{total} 通过，{len(failed)} 项失败")
    if failed:
        print("失败项：")
        for m in failed:
            print("  - " + m)
        return 1
    print(f"版本 {ver} 校验通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())