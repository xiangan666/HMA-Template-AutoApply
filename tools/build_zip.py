#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""打包 KernelSU 模块：module/ -> dist/<id>_<version>.zip

模块 zip 结构要求：module.prop 位于压缩包根目录。
"""
import pathlib
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "module"
DIST = ROOT / "dist"


def read_prop(path: pathlib.Path) -> dict:
    out = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def main() -> int:
    props = read_prop(SRC / "module.prop")
    mid = props.get("id", "module")
    ver = props.get("version", "v0.0.0").lstrip("v")
    DIST.mkdir(exist_ok=True)
    out = DIST / f"{mid}_{ver}.zip"

    files = []
    for p in sorted(SRC.rglob("*")):
        if p.is_dir():
            continue
        rel = p.relative_to(SRC).as_posix()
        if rel.startswith("."):
            continue
        files.append((p, rel))

    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for p, rel in files:
            zi = zipfile.ZipInfo(rel, date_time=(2026, 11, 29, 9, 0, 0))
            mode = 0o755 if (p.suffix == ".sh" or p.name == "hma-autoapply") else 0o644
            zi.external_attr = (0o100000 | mode) << 16
            zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, p.read_bytes())

    print(f"built: {out}")
    print(f"id={mid} version={props.get('version')} files={len(files)}")
    for _, rel in files:
        print("  " + rel)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())