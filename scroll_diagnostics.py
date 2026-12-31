"""Append-only, bounded private shell diagnostics. No public read/list endpoint."""
import json
import math
import os
import re
from pathlib import Path
import sys
import threading
import time
import uuid

LIMIT = 256 * 1024
LOCK = threading.Lock()
PATH = '/wizard-os-home/api/diagnostics/scroll-capture'


# A report is never refused for something new in it (wizard-ux issue 3263: one field a newer app added, "window", refused
# every report for days). Numbers and yes/no values are kept; text is kept only in the fields below and only in their
# short code form, so no page text or URL lands here; whatever is left out is named in the record ("dropped") and the log.
# On a box the Agent Service keeps the reports by the same rule (wizard-agent-service server/phone-reports.mjs).
CODE = re.compile(r'[A-Za-z0-9._:$#<>()/+-]{0,120}')
WORDS = re.compile(r'[A-Za-z0-9 ._$<>:(),#-]{0,200}')
RECT = re.compile(r'(?:|null|Rect\(-?\d+, -?\d+ - -?\d+, -?\d+\))')
SYSTEM = re.compile(r'[^\x00-\x1f\x7f-\x9f]{0,200}')  # Android's own exit record, in the system's words
TEXT = {
    **dict.fromkeys(('id', 'appVersion', 'oneui', 'webviewPackage', 'webviewVersion', 'accessibilityServices', 'kind',
                     'reasonName', 'method', 'callers', 'window', 'decision', 'deviceNet', 'direction', 'action',
                     'source', 'toolType', 'code', 'mode', 'phase', 'db', 'scroller', 'floaters', 'el', 'pos', 'z', 'pe',
                     'up'), CODE),
    **dict.fromkeys(('manufacturer', 'model', 'thread', 'frames', 'error', 'why', 'reason', 'result', 'proxy'), WORDS),
    **dict.fromkeys(('granted', 'ours'), RECT),
    **dict.fromkeys(('process', 'description'), SYSTEM),
}
KEY = re.compile(r'[A-Za-z][A-Za-z0-9_.]{0,79}')
MAX_DEPTH, MAX_NOTES = 8, 40
LEFT_OUT = object()


def _clean(value, name, path, depth, dropped):
    if value is None or isinstance(value, (bool, int)) or (isinstance(value, float) and math.isfinite(value)):
        return value
    if isinstance(value, str) and name in TEXT and TEXT[name].fullmatch(value) and '://' not in value:
        return value
    if isinstance(value, list) and depth < MAX_DEPTH:
        kept = (_clean(item, name, path, depth + 1, dropped) for item in value)
        return [item for item in kept if item is not LEFT_OUT]
    if isinstance(value, dict) and depth < MAX_DEPTH:
        out = {}
        for key, item in value.items():
            known = KEY.fullmatch(key)
            at = f"{path}.{key if known else '?'}"
            kept = _clean(item, key, at, depth + 1, dropped) if known else LEFT_OUT
            if kept is not LEFT_OUT:
                out[key] = kept
            elif not known:
                dropped[at] = True
        return out
    dropped[path] = True
    return LEFT_OUT


def clean(payload):
    """The report as it is kept; ValueError when it is no phone report at all."""
    if not isinstance(payload, dict) or payload.get('schema') != 1 or not isinstance(payload.get('session'), dict) \
            or not isinstance(payload.get('events'), list):
        raise ValueError('schema')
    dropped = {}
    report = {'schema': 1, **{part: _clean(payload[part], part, part, 0, dropped) for part in ('session', 'events')}}
    if set(payload) - set(report):
        dropped['?'] = True
    if dropped:
        report['dropped'] = list(dropped)[:MAX_NOTES]
    return report


def store(body, root=None):
    if not body or len(body) > LIMIT:
        raise ValueError('size')
    try:
        report = clean(json.loads(body))
    except RecursionError:
        raise ValueError('schema') from None
    if 'dropped' in report:
        body = json.dumps(report).encode()
    root = root or Path(os.environ.get('WIZARD_SCROLL_DIAGNOSTICS_DIR',
        str(Path(os.environ.get('HERMES_HOME', Path.home() / '.hermes')) / 'data/apps/wizard-os-diagnostics/scroll-capture')))
    root = Path(root)
    with LOCK:
        root.mkdir(parents=True, exist_ok=True, mode=0o700)
        name = f'{time.time_ns()}-{uuid.uuid4().hex[:8]}.json'
        fd = os.open(root / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'wb') as out:
            out.write(body)
            out.flush()
            os.fsync(out.fileno())
        # Retention removes oldest records only; existing records are never overwritten.
        for old in sorted(root.glob('*.json'))[:-50]:
            old.unlink()
    if 'dropped' in report:
        print(f"[scroll-diagnostics] {name} kept without: {', '.join(report['dropped'])}", file=sys.stderr, flush=True)
    return name
