#!/usr/bin/env python3
"""把当前仓库发布到 GitHub：建公开仓库、推 main 与标签、创建 Release 并上传资产。

用法：
    GH_TOKEN=ghp_xxx python3 tools/publish_github.py [仓库名]

环境变量：
    GH_TOKEN     必填，classic token 勾选 repo（上传 Release 资产还需 workflow 可选）
    GH_REPO      可选，默认 HMA-Template-AutoApply
    GH_TAG       可选，默认 v1.2.3
"""

import json
import mimetypes
import os
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request

API = 'https://api.github.com'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKEN = os.environ.get('GH_TOKEN', '').strip()
REPO = os.environ.get('GH_REPO', 'HMA-Template-AutoApply').strip()
TAG = os.environ.get('GH_TAG', 'v1.2.3').strip()
NOTES = os.path.join(ROOT, 'docs', f'发布说明_{TAG.lstrip("v")}.md')
ASSETS = [
    os.path.join(ROOT, 'dist', f'hma_autoapply_{TAG.lstrip("v")}.zip'),
    os.path.join(ROOT, 'dist', 'SHA256SUMS'),
]


def die(msg):
    print('错误：' + msg, file=sys.stderr)
    sys.exit(1)


def api(method, path, payload=None, ctype='application/json', raw=None, ok=(200, 201)):
    url = path if path.startswith('http') else API + path
    data = None
    headers = {
        'Authorization': 'Bearer ' + TOKEN,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'hma-autoapply-publisher',
    }
    if raw is not None:
        data = raw
        headers['Content-Type'] = ctype
    elif payload is not None:
        data = json.dumps(payload).encode()
        headers['Content-Type'] = ctype
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = resp.read()
            return resp.status, (json.loads(body) if body else {})
    except urllib.error.HTTPError as e:
        body = e.read().decode('utf-8', 'replace')
        if e.code in ok:
            try:
                return e.code, json.loads(body)
            except json.JSONDecodeError:
                return e.code, {}
        if e.code == 404 and 404 in ok:
            return 404, {}
        raise RuntimeError(f'{method} {url} -> {e.code}: {body[:300]}')


def run(args, env_extra=None):
    env = os.environ.copy()
    if env_extra:
        env.update(env_extra)
    p = subprocess.run(args, cwd=ROOT, env=env, text=True,
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if p.returncode != 0:
        raise RuntimeError('命令失败: ' + ' '.join(args) + '\n' + p.stdout[-800:])
    return p.stdout


def askpass():
    fd, path = tempfile.mkstemp(prefix='gh-askpass-')
    with os.fdopen(fd, 'w') as f:
        f.write('#!/bin/sh\ncase "$1" in *Username*) echo x-access-token ;; *) echo "$GH_TOKEN" ;; esac\n')
    os.chmod(path, 0o700)
    return path


def main():
    if not TOKEN:
        die('缺少 GH_TOKEN。先登录 https://github.com/login ，再在 '
            'https://github.com/settings/tokens/new?scopes=repo&description=hma-autoapply 创建令牌。')
    if not os.path.isfile(NOTES):
        die('缺少发布说明 ' + NOTES)

    status, user = api('GET', '/user')
    login = user.get('login')
    if not login:
        die('令牌无效：拿不到账号信息')
    print(f'账号：{login}')

    status, repo = api('GET', f'/repos/{login}/{REPO}', ok=(200, 404))
    if status == 404:
        status, repo = api('POST', '/user/repos', {
            'name': REPO,
            'description': 'KernelSU 模块：按模板自动套用 Hide My Applist，识别 root/LSPosed 应用，清理失效条目',
            'private': False,
            'has_issues': True,
            'has_wiki': False,
            'auto_init': False,
        })
        print('已创建仓库：' + repo['html_url'])
    else:
        print('仓库已存在：' + repo['html_url'])
        if repo.get('private'):
            api('PATCH', f'/repos/{login}/{REPO}', {'private': False})
            repo['private'] = False
            print('可见性已改为 public')

    clone_url = repo['clone_url']
    remotes = run(['git', 'remote']).split()
    if 'origin' in remotes:
        run(['git', 'remote', 'set-url', 'origin', clone_url])
    else:
        run(['git', 'remote', 'add', 'origin', clone_url])

    ap = askpass()
    env_push = {'GIT_ASKPASS': ap, 'GIT_TERMINAL_PROMPT': '0'}
    try:
        print(run(['git', 'push', 'origin', 'main:main'], env_push).strip())
        if TAG not in run(['git', 'tag', '-l']).split():
            run(['git', 'tag', '-a', TAG, '-m', f'HMA-Template-AutoApply {TAG}'])
        print(run(['git', 'push', 'origin', TAG], env_push).strip())
    finally:
        os.unlink(ap)

    body = open(NOTES, encoding='utf-8').read()
    status, rel = api('GET', f'/repos/{login}/{REPO}/releases/tags/{TAG}', ok=(200, 404))
    if status == 404:
        status, rel = api('POST', f'/repos/{login}/{REPO}/releases', {
            'tag_name': TAG,
            'name': f'HMA-Template-AutoApply {TAG}',
            'body': body,
            'draft': False,
            'prerelease': False,
        })
        print('已创建 Release：' + rel['html_url'])
    else:
        print('Release 已存在：' + rel['html_url'])

    existing = {a['name']: a for a in rel.get('assets', [])}
    for path in ASSETS:
        if not os.path.isfile(path):
            die('缺少资产 ' + path)
        name = os.path.basename(path)
        size = os.path.getsize(path)
        if name in existing and existing[name]['size'] == size:
            print(f'资产已存在，跳过：{name}')
            continue
        if name in existing:
            api('DELETE', f"/repos/{login}/{REPO}/releases/assets/{existing[name]['id']}", ok=(204, 200))
        ctype = mimetypes.guess_type(name)[0] or 'application/octet-stream'
        with open(path, 'rb') as f:
            data = f.read()
        upload = (f'https://uploads.github.com/repos/{login}/{REPO}/releases/'
                  f"{rel['id']}/assets?name={urllib.parse.quote(name)}")
        api('POST', upload, raw=data, ctype=ctype)
        print(f'已上传：{name}（{size} 字节）')

    status, rel = api('GET', f'/repos/{login}/{REPO}/releases/tags/{TAG}')
    print('Release 状态：draft=%s prerelease=%s' % (rel['draft'], rel['prerelease']))
    for a in rel.get('assets', []):
        print(f"  资产 {a['name']} {a['size']} 字节 {a['browser_download_url']}")
    print('完成：' + rel['html_url'])


if __name__ == '__main__':
    main()