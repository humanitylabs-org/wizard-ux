"""Lightweight private diagnostics HTTP/security/retention tests (no Android build)."""
import http.client
import io
import json
import re
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import scroll_diagnostics as diag
import server

ANDROID = Path(__file__).resolve().parents[1] / 'android/app/src/main/java/ai/wizards/os'


class DiagnosticsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.body = json.dumps({'schema': 1, 'session': {'model': 'synthetic-fixture'}, 'events': [
            {'seq': 1, 'uptimeMs': 42, 'thread': 'main', 'method': 'scrollBy', 'data': {'y': 120}}]}).encode()

    def kept(self, body):
        """Stores one report and reads it back."""
        with patch('sys.stderr', new=io.StringIO()) as self.log:
            name = diag.store(body if isinstance(body, bytes) else json.dumps(body).encode(), self.root)
        return json.loads((self.root / name).read_bytes())

    def without(self, session=None, event=None):
        """What is left of one session field, or of one event, after the box took the report; `dropped` names the rest."""
        p = json.loads(self.body)
        p['session'].update(session or {})
        p['events'] = [event] if event else []
        got = self.kept(p)
        return (got['events'][0].get('data') if event else got['session']), got.get('dropped', [])

    def test_append_only_private_and_retention(self):
        names = [diag.store(self.body, self.root) for _ in range(55)]
        files = sorted(self.root.glob('*.json'))
        self.assertEqual(50, len(files))
        self.assertEqual(names[5:], [p.name for p in files])
        self.assertTrue(all(p.read_bytes() == self.body and p.stat().st_mode & 0o777 == 0o600 for p in files))

    def test_refuses_only_what_is_no_phone_report(self):
        for body in (b'x' * (diag.LIMIT + 1), b'{}', b'[]', b'{', b'[' * 100000):
            with self.assertRaises(ValueError):
                diag.store(body, self.root)
        self.assertEqual([], list(self.root.glob('*')))

    def test_capture_diagnostics_fields_persist_exact_bytes(self):
        payload = json.loads(self.body)
        detail = {'scroller':'div.ch-msgs','port':[0,0,412,800],'vh':800,'vw':412,
                  'vv':[0,800],'band':[66,648],'floaters':['button#qaFloatingButton'],
                  'blockers':[{'el':'div#qaHeader','rect':[0,0,412,60],'pos':'fixed',
                               'z':'999999','pe':'auto','up':'div.device<body'}]}
        payload['events'] = [
            {'method':'search.detail','data':{'detail':detail}},
            {'method':'start.result','data':{'ok':True,'granted':'Rect(0, 66 - 412, 714)',
                                           'ours':'Rect(0, 66 - 412, 714)'}}]
        body = json.dumps(payload).encode()
        name = diag.store(body, self.root)
        self.assertEqual(body, (self.root/name).read_bytes())
        # Discovery rejected before geometry still uploads a null detail.
        payload['events'][0]['data']['detail'] = None
        diag.store(json.dumps(payload).encode(), self.root)

    def test_process_exits_and_battery_state_in_the_phone_report(self):
        # wizard-ux#1724: why the last WizardOS processes ended, as the phone sends it after a sudden close.
        payload = json.loads(self.body)
        payload['events'] = [{'seq': 1, 'uptimeMs': 1, 'thread': 'main', 'method': 'arm', 'data': {'reason': 'process-exit'}}]
        payload['session'].update(batteryExempt=False, processExits=[
            {'timestamp': 1795775905000, 'pid': 4242, 'process': 'ai.wizards.os', 'reason': 3, 'reasonName': 'low_memory',
             'status': 0, 'importance': 125, 'pssKb': 312000, 'rssKb': 401000, 'description': 'lmk'}])
        body = json.dumps(payload).encode()
        name = diag.store(body, self.root)
        self.assertEqual(body, (self.root / name).read_bytes())
        for bad, left in (({'processExits': [{'pid': '3', 'status': 7}]}, {'processExits': [{'status': 7}]}),
                          ({'processExits': [{'note': 'x'}]}, {'processExits': [{}]}),
                          ({'processExits': [{'description': 'd' * 201}]}, {'processExits': [{}]}),
                          ({'processExits': [{'reasonName': 'Low Memory!'}]}, {'processExits': [{}]}),
                          ({'batteryExempt': 'no'}, {})):
            got, dropped = self.without(bad)
            self.assertEqual({'model': 'synthetic-fixture', **left}, got)
            self.assertEqual(1, len(dropped), dropped)

    def test_hangs_and_anr_frames_in_the_phone_report(self):
        # wizard-ux#1762: a frozen UI thread (or page process) arrives with the main thread's code locations.
        payload = json.loads(self.body)
        payload['events'] = [{'seq': 1, 'uptimeMs': 1, 'thread': 'WizardHangWatch', 'method': 'arm', 'data': {'reason': 'hang'}}]
        frames = ['android.os.MessageQueue.nativePollOnce', 'ai.wizards.os.mizel.MizelStore.snapshot:110',
                  '- waiting to lock <0x0a1b2c3d> (a ai.wizards.os.mizel.MizelStore) held by thread 27',
                  'ai.wizards.os.MainActivity.onStart(MainActivity.java:1039)']
        payload['session'].update(hangs=[{'at': 1795775905000, 'kind': 'main', 'ms': 7400, 'frames': frames},
                                         {'at': 1795775900000, 'kind': 'webview', 'ms': 0, 'frames': []}],
                                  processExits=[{'timestamp': 1795775905000, 'reason': 6, 'reasonName': 'anr', 'frames': frames}])
        body = json.dumps(payload).encode()
        name = diag.store(body, self.root)
        self.assertEqual(body, (self.root / name).read_bytes())
        hang = {'at': 1, 'kind': 'main', 'ms': 1, 'frames': []}
        # A kind a newer app adds is kept; an unsafe piece goes and the rest of the hang stays (wizard-ux issue 3263).
        self.assertEqual(({'model': 'synthetic-fixture', 'hangs': [dict(hang, kind='gpu-lost')]}, []),
                         self.without({'hangs': [dict(hang, kind='gpu-lost')]}))
        for bad, name in ((dict(hang, note='x'), 'note'), (dict(hang, frames=['https://box.example/chat?q=secret']), 'frames'),
                          (dict(hang, frames=['x' * 201]), 'frames'), (dict(hang, ms='7s'), 'ms'), (dict(hang, frames=['"quoted text"']), 'frames')):
            got, dropped = self.without({'hangs': [bad]})
            self.assertEqual([f'session.hangs.{name}'], dropped)
            self.assertEqual([{k: v for k, v in hang.items() if k != 'ms' or name != 'ms'}], got['hangs'])
            self.assertIn(f'kept without: session.hangs.{name}', self.log.getvalue())

    def test_every_rebuild_kind_the_phone_writes_reaches_the_box(self):
        # Wizard-messenger issue 598: the phone saved "the page ignored taps" as kind "touch" and the box refused the
        # whole report, so no restart reason ever arrived. Every kind HangLog writes is sent here.
        log = (ANDROID / 'HangLog.java').read_text()
        kinds = re.findall(r'"([a-z]+)"', re.search(r'KINDS = \{([^}]*)\}', log).group(1))
        self.assertTrue({'main', 'webview', 'touch', 'renderer', 'silent', 'load'} <= set(kinds), kinds)
        hangs = [{'at': 1795775905000, 'kind': kind, 'ms': 4200, 'frames': ['main window']} for kind in kinds]
        self.assertEqual(({'model': 'synthetic-fixture', 'hangs': hangs}, []), self.without({'hangs': hangs}))
        payload = json.loads(self.body)
        payload['session'].update(hangs=[
            {'at': 1795775905000, 'kind': 'touch', 'ms': 4200, 'frames': [
                'missed tap at div.u-row', 'tap went nowhere at button.u-media click button.u-media nothing changed',
                'centre iframe.appframe div#stage', 'focus body (page not focused)', 'sheet apps']},
            {'at': 1795775906000, 'kind': 'renderer', 'ms': 0, 'frames': [
                'renderer crashed', 'priority important', 'memory 3120 of 11210 MB free (low)', 'main window']},
            {'at': 1795775907000, 'kind': 'silent', 'ms': 10000, 'frames': ['app window']}])
        body = json.dumps(payload).encode()
        self.assertEqual(body, (self.root / diag.store(body, self.root)).read_bytes())

    def test_every_event_and_reach_field_the_app_sends_is_kept(self):
        # Wizard-ux issue 3263: Phone 0.10.140 added "window" to its events and the box refused every report for days.
        # EVENTS holds a real value for each field MainActivity records; a field added there without one here fails.
        window = 'app-session:wizard-messenger'
        events = [('Activity.onWindowFocusChanged', {'hasFocus': True, 'window': 'main'}),
                  ('Activity.onTopResumedActivityChanged', {'top': True, 'window': window}),
                  ('Activity.onConfigurationChanged', {'orientation': 1, 'widthDp': 412, 'heightDp': 915, 'densityDpi': 560}),
                  ('arm', {'reason': 'window-focus-lost'}), ('Reach.connecting', {'window': window, 'skipped': True}),
                  ('Reach.noPaint', {'window': window, 'health': -1, 'hung': False, 'failed': True, 'answered': False, 'marks': 1,
                                     'recoveries': 0, 'decision': 'CANT_REACH', 'deviceNet': 'online'}),
                  ('Reach.fresh', {'window': window, 'why': 'box answers'}), ('Reach.restart', {'window': window, 'safe': True, 'taps': 2}),
                  ('Reach.health', {'window': window, 'status': 502}), ('Reach.landed', {'window': window, 'ms': 812, 'recoveries': 0}),
                  ('Reach.quiet-retry', {'window': window, 'try': 1, 'after': 900, 'error': 'net::ERR_NETWORK_CHANGED'}),
                  ('Reach.offline', {'window': window, 'why': 'TAILSCALE_OFF', 'error': 'other', 'deviceNet': 'offline'})]
        source = (ANDROID / 'MainActivity.java').read_text()
        calls = re.findall(r'reachEvent\("[^"]+", (.*?)\);|ScrollCaptureDiagnostics\.fields\((.*?)\)\);', source, re.S)
        # Keys and values alternate: a key is a quoted word at the start of the list or after a value's comma.
        sent = {key for call in calls for key in re.findall(r'"([A-Za-z]+)"\s*,', ''.join(call))}
        self.assertTrue({'window', 'decision', 'hasFocus', 'densityDpi'} <= sent, sent)
        self.assertEqual(set(), sent - {key for _, data in events for key in data})
        reach = {'at': 1764000000000, 'why': 'NOT_ANSWERING', 'error': 'net::ERR_CONNECTION_TIMED_OUT', 'health': 502, 'network': True,
                 'vpn': True, 'restarts': 1, 'safe': True}
        fields = re.search(r'FIELDS = \{([^}]*)\}', (ANDROID / 'ReachReport.java').read_text()).group(1)
        self.assertEqual(set(re.findall(r'"([a-z]+)"', fields)), set(reach))
        payload = json.loads(self.body)
        payload['session'].update(reach=reach)
        payload['events'] = [{'seq': n, 'uptimeMs': n, 'thread': 'main', 'method': method, 'data': data,
                              'callers': ['android.view.ViewRootImpl.performTraversals']} for n, (method, data) in enumerate(events, 1)]
        body = json.dumps(payload).encode()
        self.assertEqual(body, (self.root / diag.store(body, self.root)).read_bytes())

    def test_page_text_and_urls_never_land(self):
        for data, left, name in (
                ({'detail': {'text': 'private'}}, {'detail': {}}, 'detail.text'), ({'detail': 'https://private.invalid'}, {}, 'detail'),
                ({'detail': {'scroller': 'div', 'floaters': ['button#private text']}}, {'detail': {'scroller': 'div', 'floaters': []}}, 'detail.floaters'),
                ({'ok': 'private'}, {}, 'ok'), ({'granted': 'https://private.invalid'}, {}, 'granted'), ({'ours': 'chat text'}, {}, 'ours'),
                ({'window': 'https://private.invalid'}, {}, 'window'), ({'private chat': 1}, {}, '?'), ({'y': 120, 'text': 'private'}, {'y': 120}, 'text')):
            got, dropped = self.without(event={'method': 'start.result', 'data': data})
            self.assertEqual((left, [f'events.data.{name}']), (got, dropped))
            self.assertNotIn('private', self.log.getvalue())
        self.assertFalse(any(b'private' in p.read_bytes() for p in self.root.glob('*.json')))

    def test_a_chat_rows_hold_report_is_stored_whole(self):
        # Wizard-ux issue 3181: the page's own chats.hold record (web/core/chats-swipe.js). Its text sits under names this
        # collector keeps, so nothing in it is left out.
        payload = {'schema': 1, 'session': {'id': 'web-chats-hold', 'model': 'SM-S938B', 'appVersion': '0.10.144'},
                   'events': [{'method': 'chats.hold', 'data': {'result': {
                       'kind': 'thread', 'source': 'touch', 'pills': True, 'decision': 'opened', 'why': 'contextmenu-after',
                       'ms': 402, 'late': 21, 'far': 0, 'marks': {'pointerdown': 0, 'contextmenu': 402, 'menu': 402},
                       'peek': {'code': 'shown'}, 'sheet': True, 'card': [392, 181], 'seen': True, 'longPressMs': 300,
                       'safe': True, 'release': {'id': 'f1b96410ff82'}}}}]}
        name = diag.store(json.dumps(payload).encode(), self.root)
        self.assertEqual(payload, json.loads((self.root / name).read_text()))

    def test_http_origin_size_append_and_no_read(self):
        httpd = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        def request(method, body=None, origin='http://localhost:9271', content='application/json'):
            c = http.client.HTTPConnection('127.0.0.1', httpd.server_port)
            c.request(method, diag.PATH, body=body, headers={'Origin': origin, 'Content-Type': content})
            r = c.getresponse()
            code, data = r.status, r.read()
            c.close()
            return code, json.loads(data)
        with patch.dict('os.environ', {'WIZARD_SCROLL_DIAGNOSTICS_DIR': str(self.root)}):
            self.assertEqual(403, request('POST', self.body, 'https://untrusted.invalid')[0])
            self.assertEqual(415, request('POST', self.body, content='text/plain')[0])
            self.assertEqual(413, request('POST', b'x' * (diag.LIMIT + 1))[0])
            self.assertEqual(400, request('POST', b'{}')[0])
            code, receipt = request('POST', self.body)
            self.assertEqual(201, code)
            self.assertEqual(self.body, (self.root / receipt['record']).read_bytes())
            self.assertEqual(405, request('GET')[0])


if __name__ == '__main__':
    unittest.main()
