"""Lightweight private diagnostics HTTP/security/retention tests (no Android build)."""
import http.client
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


class DiagnosticsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.body = json.dumps({'schema': 1, 'session': {'model': 'synthetic-fixture'}, 'events': [
            {'seq': 1, 'uptimeMs': 42, 'thread': 'main', 'method': 'scrollBy', 'data': {'y': 120}}]}).encode()

    def test_append_only_private_and_retention(self):
        names = [diag.store(self.body, self.root) for _ in range(55)]
        files = sorted(self.root.glob('*.json'))
        self.assertEqual(50, len(files))
        self.assertEqual(names[5:], [p.name for p in files])
        self.assertTrue(all(p.read_bytes() == self.body and p.stat().st_mode & 0o777 == 0o600 for p in files))

    def test_rejects_size_content_and_schema(self):
        for body in (b'x' * (diag.LIMIT + 1), b'{}', b'{', self.body.replace(b'"y": 120', b'"text": "no"')):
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
        for bad in ({'processExits': [{'reason': '3'}]}, {'processExits': [{'note': 'x'}]},
                    {'processExits': [{'description': 'd' * 201}]}, {'processExits': [{}] * 21},
                    {'processExits': [{'reasonName': 'Low Memory!'}]}, {'batteryExempt': 'no'}):
            p = json.loads(self.body); p['session'].update(bad)
            with self.assertRaises(ValueError, msg=str(bad)[:60]):
                diag.store(json.dumps(p).encode(), self.root)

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
        for bad in ({'hangs': [dict(hang, kind='js')]}, {'hangs': [dict(hang, note='x')]}, {'hangs': [hang] * 11},
                    {'hangs': [dict(hang, frames=['https://box.example/chat?q=secret'])]},
                    {'hangs': [dict(hang, frames=['x' * 201])]}, {'hangs': [dict(hang, frames=['a'] * 41)]},
                    {'hangs': [dict(hang, ms='7s')]}, {'processExits': [{'frames': ['"quoted text"']}]}):
            p = json.loads(self.body); p['session'].update(bad)
            with self.assertRaises(ValueError, msg=str(bad)[:60]):
                diag.store(json.dumps(p).encode(), self.root)

    def test_every_rebuild_kind_the_phone_writes_reaches_the_box(self):
        # Wizard-messenger issue 598: the phone saved "the page ignored taps" as kind "touch" and the box refused the
        # whole report, so no restart reason ever arrived. The box takes exactly the kinds the phone's HangLog writes.
        src = Path(__file__).resolve().parents[1] / 'android/app/src/main/java/ai/wizards/os'
        log = (src / 'HangLog.java').read_text()
        kinds = re.search(r'KINDS = \{([^}]*)\}', log).group(1)
        self.assertEqual(tuple(re.findall(r'"([a-z]+)"', kinds)), diag.HANG_KINDS)
        written = set()
        for name in ('HangWatch.java', 'MainActivity.java', 'HangLog.java'):
            text = (src / name).read_text()
            written |= set(re.findall(r'\.kind = "([a-z]+)"', text))
            written |= set(re.findall(r'pageRebuilt\([^,]+, "([a-z]+)"', text))
        self.assertTrue({'main', 'webview', 'touch', 'renderer', 'silent'} <= written, written)
        self.assertTrue(written <= set(diag.HANG_KINDS), written)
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

    def test_capture_render_pause_flag(self):
        ok = json.dumps({'schema': 1, 'session': {}, 'events': [
            {'seq': 1, 'uptimeMs': 1, 'thread': 'main', 'method': 'capture.render', 'data': {'pauseWanted': True}}]}).encode()
        self.assertTrue(diag.store(ok, self.root))
        for bad in [{'method': 'capture.render', 'data': {'pauseWanted': 'yes'}},
                    {'method': 'scrollBy', 'data': {'pauseWanted': True}}]:
            body = json.dumps({'schema': 1, 'session': {}, 'events': [dict(seq=1, uptimeMs=1, thread='main', **bad)]}).encode()
            with self.assertRaises(ValueError): diag.store(body, self.root)

    def test_capture_detail_rejects_text_urls_and_unbounded_fields(self):
        payload = json.loads(self.body)
        for detail in ({'text':'private'}, 'https://private.invalid',
                       {'scroller':'div','port':[0,0,412,800],'vh':800,'vw':412,'vv':None,
                        'band':[0,800],'floaters':['button#private text'],'blockers':[]}):
            payload['events'] = [{'method':'search.detail','data':{'detail':detail}}]
            with self.assertRaises(ValueError): diag.store(json.dumps(payload).encode(), self.root)
        for data in ({'ok':'private'}, {'granted':'https://private.invalid'}, {'ours':'chat text'}):
            payload['events'] = [{'method':'start.result','data':data}]
            with self.assertRaises(ValueError): diag.store(json.dumps(payload).encode(), self.root)
        self.assertEqual([], list(self.root.glob('*')))

    def test_a_chat_rows_hold_report_is_stored(self):
        # Wizard-ux issue 3181: the page's own chats.hold record (web/core/chats-swipe.js), with the phone's
        # Touch and hold delay inside the result, so a box running an older collector takes it too.
        body = json.dumps({'schema': 1, 'session': {'id': 'web-chats-hold', 'model': 'SM-S938B', 'appVersion': '0.10.144'},
                           'events': [{'method': 'chats.hold', 'data': {'result': {'kind': 'thread', 'out': 'opened',
                                       'via': 'contextmenu', 'marks': [['pointerdown', 0], ['contextmenu', 402]],
                                       'peek': 'shown', 'card': [392, 181], 'seen': True, 'longPressMs': 300}}}]}).encode()
        name = diag.store(body, self.root)
        self.assertEqual(body, (self.root / name).read_bytes())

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
