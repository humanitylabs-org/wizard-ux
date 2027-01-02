#!/usr/bin/env python3
"""Gives every shell file its own address per content: ?v=<hash of the file as it is served>.

Run through tools/stamp-assets.sh at image build time on the copied web/ tree (see Dockerfile); git keeps plain links.
A phone can never start one release's shell against another release's cached modules (Robert's iPhone, 24 Oct 2026),
and a release that changes three files asks a phone for three files, not for all of them (wizard-ux#3459).

  - every local <script src> / <link href> .js/.css in each HTML page, and the orb's still picture,
  - every relative static or literal dynamic ES module import in each .js file (import ... from './x.js'),
  - every relative CSS @import in each .css file (wizard-ux#1583),
  - core/file-versions.js, the same versions for the files the shell loads by name at runtime,
  - core/offline-session-config.js, so the pinned-app worker reads the files the page already has,
  - a <meta name="wos-release"> in each page: one token for the whole tree, it names the release and nothing else.
    Its content comes first on purpose: the worker phones ran before this (tests/fixtures/sw-before-3459.js) looks for
    the name first, and threw away every saved file whose ?v= was not that token, so all of them: no start offline.

The two shell pages also get their many small scripts and stylesheets in parts of several files each (bundle/, about 40
requests in place of 300: a phone spends over a second on the requests alone). A part holds whole files in the page's
order, and where one ends depends only on the files themselves, so a changed file renews its own part and no other.
Each file still runs by itself: in its own function, and an error in one is reported and the next one runs. Its text is
never edited: a script that may look at its own address (OWN_ADDRESS: where its worklet, its module or its API sits)
keeps its own tag, and the build stops should one end up in a part.

A file is hashed after its own imports are stamped, so a module whose own bytes are unchanged but whose dependency
changed gets a new address too; sw.js can check a file against its address. Owner-generated data (data.js,
summaries.js) changes at runtime: never hashed, never stamped. An already-stamped tree (a hotfix layered on the last
image) is first returned to its plain form, so running this twice changes nothing.
"""
import hashlib
import json
from pathlib import Path
import posixpath
import re
import sys

RUNTIME = ('data.js', 'summaries.js')
SHELL = '/wizard-os-home/'
V = r'(?:\?v=[0-9a-f]{12})?'
META = re.compile(r'<meta (?:name="wos-release" content="[0-9a-f]+"|content="[0-9a-f]+" name="wos-release")>')
LINK = re.compile(r'((?:src|href)=")((?:/wizard-os-home/)?[A-Za-z0-9._][A-Za-z0-9._/-]*\.(?:js|css)|(?:\.\./)?orb-still\.png)' + V + '"')
IMPORT = re.compile(r"((?:from|import)\s*\(?\s*(['\"]))(\.\.?/[A-Za-z0-9._/-]+\.js)" + V + r"(?=\2)")
CSS_IMPORT = re.compile(r"(@import\s+(?:url\()?\s*(['\"]))((?:\.\.?/)?[A-Za-z0-9._][A-Za-z0-9._/-]*\.css)" + V + r"(?=\2)")
VERSIONS = re.compile(r'/\*versions\*/\{.*?\}/\*end\*/', re.S)
MAPPED = {'.js', '.mjs', '.css', '.json'}
PICTURES = ('orb-still.png', 'robert-listening-galaxy.png') # the orb's, shown at every start: asked for five times without a version
PAGES = ('index.html', 'desktop.html')
# Alone in the page: a pinned app's page stops at pin-doc.js (nothing under it may have run), and the look's own
# stylesheets go in right after the core/skins.css link (core/skin-host-boot.js).
ALONE = {'core/pin-doc.js', 'core/skins.css'}
BIG = 48_000 # bytes
RUN = re.compile(r'(?:[ \t]*(?:<!--(?:(?!-->).)*-->\s*)?<script src="[^"?]+\.js"></script>\s*?\n?)+|(?:[ \t]*(?:<!--(?:(?!-->).)*-->\s*)?<link rel="stylesheet" href="[^"?]+\.css">\s*?\n?)+', re.S)
ONE = re.compile(r'(?:<script src|<link rel="stylesheet" href)="([^"?]+)"')
PART = re.compile(r'(?:<script src|<link rel="stylesheet" href)="bundle/[^"]+" data-files="([^"]+)">(?:</script>)?')
OUTER = re.compile(r'^(?:const|let|var|class|function|async function|return|await|import|export)\b', re.M)
# Words, not exact code: app-capture.js says `W.document?.currentScript?.src`, and hands that address to the microphone.
OWN_ADDRESS = re.compile(r'currentScript|\bimport\.meta\b|\bimport\s*\(|\.scripts\b|\bscript\[|\baddModule\b')
CSS_ASIDE = re.compile(r'/\*.*?\*/|"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'', re.S)
CATALOG = 'tweaks/catalog.json'
FILE_MAP, WORKER_MAP = 'core/file-versions.js', 'core/offline-session-config.js'


def last_of_part(name, size):
    """Whether a part ends after this file: about one file in seven, by its name, and every big one."""
    return size > BIG or hashlib.sha1(name.encode()).digest()[0] % 7 == 0


def tags(names):
    return ''.join(f'  <link rel="stylesheet" href="{n}">\n' if n.endswith('.css') else f'  <script src="{n}"></script>\n' for n in names)


def script_part(names, text):
    for name in names:
        if OWN_ADDRESS.search(text[name]): raise SystemExit(f'stamp_assets: {name} may read its own address, so it cannot share a part')
    return '{\n' + '\n'.join(f'/* {n} */try{{(()=>{{{text[n]}\n}})()}}catch(e){{reportError(e)}}' for n in names) + '\n}\n'


def closed(css):
    """Whether a stylesheet ends where it should: an open block or comment would swallow the next file of its part."""
    rest = CSS_ASIDE.sub('', css)
    return '/*' not in rest and rest.count('{') == rest.count('}')


def style_part(names, text):
    def moved(name):
        folder = posixpath.dirname(name)
        def url(m):
            return m[0] if re.match(r'(?:data:|https?:|#|/)', m[2]) else f'url({m[1]}{posixpath.relpath(posixpath.join(folder, m[2]), "bundle")}{m[1]})'
        return re.sub(r"url\(\s*(['\"]?)([^'\")\s]+)\1\s*\)", url, text[name])
    return '\n'.join(f'/* {n} */\n{moved(n)}' for n in names) + '\n'


def main(root):
    files = {p.relative_to(root).as_posix(): p.read_bytes() for p in sorted(root.rglob('*')) if p.is_file() and p.name not in RUNTIME}
    for name in [n for n in files if n.startswith('bundle/')]: # the parts of an earlier run: made again below
        del files[name]; (root / name).unlink()
    text = {n: b.decode('utf-8') for n, b in files.items() if n.endswith(('.html', '.js', '.css'))}
    found = dict(text)

    # Plain form first.
    for name, body in text.items():
        if name.endswith('.html'):
            body = PART.sub(lambda m: tags(m[1].split()).strip(), body)
            body = LINK.sub(r'\1\2"', META.sub('', body))
            if name in PAGES: body = RUN.sub(lambda m: tags(ONE.findall(m[0])), body)
        elif name.endswith('.js'): body = IMPORT.sub(r'\1\3', body)
        else: body = CSS_IMPORT.sub(r'\1\3', body)
        if name in (FILE_MAP, WORKER_MAP): body = VERSIONS.sub('/*versions*/{}/*end*/', body)
        text[name] = body
    if CATALOG in files: # (its own text, without what an earlier run added)
        catalog = json.loads(files[CATALOG]); catalog.pop('manifests', None); files[CATALOG] = json.dumps(catalog, ensure_ascii=False, separators=(',', ':')).encode()
    whole = hashlib.sha256()
    for name in sorted(files):
        whole.update(name.encode() + b'\0' + (text[name].encode() if name in text else files[name]) + b'\0')
    release = whole.hexdigest()[:12]
    # Every switch's manifest in the one catalog the shell reads at start (core/experience.js manifestOf).
    if CATALOG in files:
        catalog = json.loads(files[CATALOG])
        named = {t: f'tweaks/{t}/manifest.json' for t in catalog.get('tweaks', [])}
        catalog['manifests'] = {t: json.loads(files[f]) for t, f in named.items() if f in files}
        text[CATALOG] = json.dumps(catalog, ensure_ascii=False, separators=(',', ':')); found[CATALOG] = ''

    versions, open_now = {}, []

    def version(name):
        if name in versions: return versions[name]
        if name in open_now: raise SystemExit('stamp-assets: files import each other in a circle: ' + ' > '.join(open_now + [name]))
        open_now.append(name)
        if name in text:
            pattern = IMPORT if name.endswith('.js') else CSS_IMPORT if name.endswith('.css') else None
            if pattern: text[name] = pattern.sub(lambda m: m[1] + stamped(name, m[3]), text[name])
        open_now.pop()
        versions[name] = hashlib.sha1(text[name].encode() if name in text else files[name]).hexdigest()[:12]
        return versions[name]

    def stamped(owner, ref):
        path = ref[len(SHELL):] if ref.startswith(SHELL) else posixpath.normpath(posixpath.join(posixpath.dirname(owner), ref))
        if posixpath.basename(path) in RUNTIME: return ref
        return ref + '?v=' + (version(path) if path in files else release)

    mapped = [n for n in files if (Path(n).suffix in MAPPED or n in PICTURES) and n not in ('sw.js', FILE_MAP, WORKER_MAP)]
    table = {n: version(n) for n in mapped}
    def fill(name, rows):
        if name in text: text[name] = VERSIONS.sub(lambda _: '/*versions*/' + json.dumps(rows, separators=(',', ':'), sort_keys=True) + '/*end*/', text[name])
    fill(FILE_MAP, table)
    if WORKER_MAP in text:
        config = re.search(r'WIZ_OFFLINE_CONFIG = (\{.*?\n\});', text[WORKER_MAP], re.S)
        shell = json.loads(VERSIONS.sub('{}', config[1]))['shell'] if config else []
        fill(WORKER_MAP, {n: version(n) for n in shell if n in files and Path(n).suffix in ('.js', '.css')})
    parts = {}
    def whole_file(name): # one that can share a part: it exists, and leaves nothing of its own in the page's shared scope
        if name in ALONE or name not in text or posixpath.basename(name) in RUNTIME: return False
        if name.endswith('.js'): return not (OUTER.search(text[name]) or OWN_ADDRESS.search(text[name]))
        return closed(text[name]) and '@charset' not in text[name] and '@import' not in text[name]
    def in_parts(m):
        out, held = [], []
        def close():
            if len(held) > 1:
                css, label = held[0].endswith('.css'), posixpath.basename(held[0]).rsplit('.', 1)[0]
                body = style_part(held, text) if css else script_part(held, text)
                path = f'bundle/{label}-{hashlib.sha1(" ".join(held).encode()).hexdigest()[:6]}' + ('.css' if css else '.js')
                parts[path] = body; files[path] = body.encode(); text[path] = body
                tag = f'href="{path}" data-files="{" ".join(held)}">' if css else f'src="{path}" data-files="{" ".join(held)}"></script>'
                out.append(('  <link rel="stylesheet" ' if css else '  <script ') + tag)
            elif held: out.append(tags(held).rstrip())
            held.clear()
        for name in ONE.findall(m[0]):
            if whole_file(name):
                held.append(name)
                if last_of_part(name, len(files[name])): close()
            else:
                close(); held.append(name); close()
        close()
        return '\n'.join(out) + '\n'
    for name in PAGES:
        if name in text: text[name] = RUN.sub(in_parts, text[name])
    if parts: (root / 'bundle').mkdir(exist_ok=True)
    for name in [n for n in text if n.endswith('.html')]:
        body = text[name].replace('<meta charset="utf-8">', f'<meta charset="utf-8"><meta content="{release}" name="wos-release">')
        text[name] = LINK.sub(lambda m: m[1] + stamped(name, m[2]) + '"', body)
    for name, body in text.items():
        if body != found.get(name): (root / name).write_bytes(body.encode('utf-8'))


if __name__ == '__main__':
    if len(sys.argv) != 2: raise SystemExit('usage: stamp_assets.py <web-root>')
    main(Path(sys.argv[1]))
