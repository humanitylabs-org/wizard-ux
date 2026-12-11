"""tools/play_publish.py against a local stand-in for Google's token and Play Developer API endpoints (ux#2666).

Run: python3 -m unittest discover -s tools -p test_play_publish.py -v
"""
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch
import urllib.parse

import play_publish as play

ROOT = Path(play.__file__).resolve().parent.parent


def workflow_jobs(name):
    wf = (ROOT / '.github/workflows' / name).read_text()
    body = wf.split('\njobs:\n', 1)[1]
    parts = re.split(r'^  ([a-z-]+):\n', body, flags=re.M)
    return wf, dict(zip(parts[1::2], parts[2::2]))


def unb64(part):
    return base64.urlsafe_b64decode(part + '=' * (-len(part) % 4))


class FakePlay:
    """Records every call; holds tracks like Play does (a commit makes an edit's track changes real)."""

    def __init__(self, tracks=None, bundle_code='188', draft_app=False, bundles=None):
        self.calls = []
        self.tracks = tracks or {}
        self.bundles = bundles if bundles is not None else [
            {'versionCode': int(c)} for rels in self.tracks.values() for r in rels for c in r.get('versionCodes', [])]
        self.bundle_code = bundle_code
        self.draft_app = draft_app
        self.assertions = []
        self.pending = {}

    def handle(self, method, path, body, headers):
        self.calls.append((method, path.split('?')[0]))
        if path == '/token':
            form = urllib.parse.parse_qs(body.decode())
            self.assertions.append(form['assertion'][0])
            return 200, {'access_token': 'tok-1'}
        if headers.get('Authorization') != 'Bearer tok-1':
            return 401, {'error': 'no token'}
        root = '/androidpublisher/v3/applications/ai.wizards.os/edits'
        if method == 'POST' and path == root:
            return 200, {'id': 'e1'}
        if method == 'POST' and path.startswith('/upload' + root + '/e1/bundles'):
            self.uploaded = body
            return 200, {'versionCode': int(self.bundle_code)}
        if method == 'GET' and path == root + '/e1/bundles':
            return 200, {'bundles': self.bundles}
        if method == 'GET' and path.startswith(root + '/e1/tracks/'):
            name = path.rsplit('/', 1)[1]
            return 200, {'track': name, 'releases': self.tracks.get(name, [])}
        if method == 'PUT' and path.startswith(root + '/e1/tracks/'):
            sent = json.loads(body)
            if self.draft_app and any(r['status'] != 'draft' for r in sent['releases']):
                return 400, {'error': {'message': 'Only releases with status draft may be created on draft app.'}}
            self.pending[sent['track']] = sent['releases']
            return 200, sent
        if method == 'POST' and path == root + '/e1:commit':
            self.tracks.update(self.pending)
            return 200, {'id': 'e1'}
        if method == 'DELETE' and path == root + '/e1':
            return 204, None
        return 404, {'error': 'unexpected ' + method + ' ' + path}


class PlayPublishTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR'))
        cls.key = Path(cls.tmp.name) / 'sa.pem'
        subprocess.run(['openssl', 'genrsa', '-out', str(cls.key), '2048'], check=True, capture_output=True)
        cls.pub = Path(cls.tmp.name) / 'sa.pub'
        subprocess.run(['openssl', 'rsa', '-in', str(cls.key), '-pubout', '-out', str(cls.pub)], check=True,
                       capture_output=True)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def serve(self, fake):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, format, *args):
                pass

            def respond(self):
                body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
                code, out = fake.handle(self.command, self.path, body, self.headers)
                data = b'' if out is None else json.dumps(out).encode()
                self.send_response(code)
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            do_GET = do_POST = do_PUT = do_DELETE = respond

        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        root = 'http://127.0.0.1:%d' % server.server_port
        account = {'client_email': 'ci@example.iam.gserviceaccount.com', 'private_key': self.key.read_text(),
                   'token_uri': root + '/token'}
        for p in (patch.object(play, 'API', root),
                  patch.dict(os.environ, {'PLAY_SERVICE_ACCOUNT_JSON': json.dumps(account)})):
            p.start()
            self.addCleanup(p.stop)
        return fake

    def aab(self):
        path = Path(self.tmp.name) / 'app-release.aab'
        path.write_bytes(b'PK\x03\x04 bundle bytes')
        return str(path)

    def upload_argv(self, *extra):
        return ['upload', '--aab', self.aab(), '--version', '0.10.124', '--version-code', '188', *extra]

    def test_upload_puts_the_bundle_on_internal_and_commits(self):
        fake = self.serve(FakePlay(tracks={'production': [{'name': '0.10.100', 'versionCodes': ['150']}]}))
        self.assertEqual(play.main(self.upload_argv('--notes', 'WizardOS Android 0.10.124.')), 0)
        self.assertEqual(fake.uploaded, b'PK\x03\x04 bundle bytes')
        self.assertEqual(fake.tracks['internal'], [{'name': '0.10.124', 'versionCodes': ['188'], 'status': 'completed',
                                                    'releaseNotes': [{'language': 'en-US',
                                                                      'text': 'WizardOS Android 0.10.124.'}]}])
        self.assertEqual(fake.tracks['production'], [{'name': '0.10.100', 'versionCodes': ['150']}], 'production untouched')
        self.assertEqual(fake.calls[-1], ('POST', '/androidpublisher/v3/applications/ai.wizards.os/edits/e1:commit'))

    def test_the_token_is_a_signed_service_account_assertion(self):
        fake = self.serve(FakePlay())
        play.main(self.upload_argv())
        head, claims, sig = fake.assertions[0].split('.')
        self.assertEqual(json.loads(unb64(head)), {'alg': 'RS256', 'typ': 'JWT'})
        c = json.loads(unb64(claims))
        self.assertEqual((c['iss'], c['scope'], c['exp'] - c['iat']),
                         ('ci@example.iam.gserviceaccount.com', 'https://www.googleapis.com/auth/androidpublisher', 3600))
        self.assertTrue(c['aud'].endswith('/token'))
        sig_file = Path(self.tmp.name) / 'sig'
        sig_file.write_bytes(unb64(sig))
        ok = subprocess.run(['openssl', 'dgst', '-sha256', '-verify', str(self.pub), '-signature', str(sig_file)],
                            input=(head + '.' + claims).encode(), capture_output=True)
        self.assertEqual(ok.returncode, 0, ok.stdout + ok.stderr)

    def test_a_version_code_play_already_has_is_a_clean_no_op(self):
        fake = self.serve(FakePlay(tracks={'internal': [{'name': '0.10.124', 'versionCodes': ['188']}]}))
        self.assertEqual(play.main(self.upload_argv()), 0)
        self.assertFalse(any(m == 'POST' and (path.endswith('/bundles') or path.endswith(':commit'))
                             for m, path in fake.calls))

    def test_a_superseded_version_code_no_track_holds_is_still_a_no_op(self):
        fake = self.serve(FakePlay(tracks={'internal': [{'name': '0.10.125', 'versionCodes': ['189']}]},
                                   bundles=[{'versionCode': 188}, {'versionCode': 189}]))
        self.assertEqual(play.main(self.upload_argv()), 0)
        self.assertFalse(any(m == 'POST' and path.endswith('/bundles') for m, path in fake.calls))
        self.assertEqual(fake.tracks['internal'][0]['name'], '0.10.125', 'the newer internal release stays')

    def test_a_draft_play_app_gets_a_draft_internal_release(self):
        fake = self.serve(FakePlay(draft_app=True))
        self.assertEqual(play.main(self.upload_argv()), 0)
        self.assertEqual(fake.tracks['internal'][0]['status'], 'draft')

    def test_a_bundle_with_another_version_code_fails_and_drops_the_edit(self):
        fake = self.serve(FakePlay(bundle_code='190'))
        self.assertEqual(play.main(self.upload_argv()), 1)
        self.assertNotIn('internal', fake.tracks)
        self.assertEqual(fake.calls[-1], ('DELETE', '/androidpublisher/v3/applications/ai.wizards.os/edits/e1'))

    def test_promote_moves_the_named_internal_release_to_production(self):
        internal = [{'name': '0.10.124', 'versionCodes': ['188'], 'status': 'completed',
                     'releaseNotes': [{'language': 'en-US', 'text': 'n'}]},
                    {'name': '0.10.123', 'versionCodes': ['187'], 'status': 'completed'}]
        fake = self.serve(FakePlay(tracks={'internal': internal}))
        self.assertEqual(play.main(['promote', '--version', '0.10.124']), 0)
        self.assertEqual(fake.tracks['production'], [{'name': '0.10.124', 'versionCodes': ['188'], 'status': 'completed',
                                                      'releaseNotes': [{'language': 'en-US', 'text': 'n'}]}])
        self.assertEqual(fake.tracks['internal'], internal)

    def test_promote_refuses_a_version_that_is_not_on_internal(self):
        fake = self.serve(FakePlay(tracks={'internal': [{'name': '0.10.123', 'versionCodes': ['187']}]}))
        self.assertEqual(play.main(['promote', '--version', '0.10.124']), 1)
        self.assertNotIn('production', fake.tracks)

    def test_missing_or_broken_service_account_fails_without_calls(self):
        for raw in ('', 'not json', json.dumps({'client_email': 'x'})):
            with self.subTest(raw=raw[:10]), patch.dict(os.environ, {'PLAY_SERVICE_ACCOUNT_JSON': raw}):
                self.assertEqual(play.main(self.upload_argv()), 1)


class PhoneStoreWorkflowTests(unittest.TestCase):
    """The keys stay where wizard-os#680 put them: secrets only in environment jobs, the signing key never next to
    project code, and the sideload release left exactly as it was."""

    def test_play_lane_follows_a_published_phone_release(self):
        wf, jobs = workflow_jobs('play-internal.yml')
        self.assertEqual(list(jobs), ['regression', 'gate', 'build', 'sign-bundle', 'upload'])
        self.assertIn("workflows: [Phone release]", wf)
        self.assertIn("github.event.workflow_run.head_branch == 'main'", jobs['gate'])
        self.assertNotIn('workflow_run.event', jobs['gate'], 'a Phone release started by hand publishes too')
        self.assertIn("github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main'", jobs['gate'])
        self.assertIn('if [ "$target" = "$SHA" ]; then publish=true', jobs['gate'])
        for name in ('sign-bundle', 'upload'):
            self.assertIn("needs.gate.outputs.publish == 'true'", jobs[name])
            self.assertIn("github.ref == 'refs/heads/main'", jobs[name])

    def test_play_signing_key_reaches_only_the_sign_bundle_job(self):
        wf, jobs = workflow_jobs('play-internal.yml')
        for name in ('regression', 'gate', 'build'):
            self.assertNotIn('secrets.', jobs[name], name)
            self.assertNotIn('environment:', jobs[name], name)
        sign = jobs['sign-bundle']
        self.assertIn('    environment: phone-release\n', sign)
        self.assertIn('    permissions: {}\n', sign)
        for banned in ('actions/checkout', 'setup-java', 'gradlew', 'python', 'github.token', 'GH_TOKEN'):
            self.assertNotIn(banned, sign, banned)
        self.assertNotRegex(sign, r'(?<![-\w])tools/', 'no repository scripts next to the key')
        self.assertEqual({u.split('@')[0] for u in re.findall(r'uses: (\S+)', sign)},
                         {'actions/download-artifact', 'actions/upload-artifact'})
        self.assertIn('rm -f "$RUNNER_TEMP/play-upload.keystore"', sign)
        upload = jobs['upload']
        self.assertIn('    environment: play-store\n', upload)
        self.assertEqual(re.findall(r'secrets\.(\w+)', upload), ['PLAY_SERVICE_ACCOUNT_JSON'])
        self.assertIn('tools/play_publish.py upload', upload)
        self.assertIn('exit 0', upload, 'no service account yet: warn and skip')
        store = workflow_jobs('phone-store-release.yml')[1]['play']
        for job in (upload, store):
            self.assertIn('    concurrency:\n      group: play-store-edits\n', job, 'one Play edit at a time')
        self.assertNotIn('contents: write', wf)

    def test_sideload_release_and_promote_are_untouched(self):
        for name in ('phone-release.yml', 'phone-promote.yml'):
            self.assertNotIn('play', (ROOT / '.github/workflows' / name).read_text().lower(), name)

    def test_testflight_runs_only_for_a_native_ios_bump_on_main(self):
        wf, jobs = workflow_jobs('ios-testflight.yml')
        self.assertEqual(list(jobs), ['gate', 'sim', 'testflight'])
        self.assertIn('tools/native_version_guard.py ios-release --base "$BEFORE" --head "$GITHUB_SHA"', jobs['gate'])
        tf = jobs['testflight']
        self.assertIn("if: needs.gate.outputs.bumped == 'true' && github.ref == 'refs/heads/main'", tf)
        self.assertIn('runs-on: macos-15', tf)
        self.assertIn('    environment: ios-release\n', tf)
        self.assertIn('fastlane beta', tf)
        self.assertIn('rm -f "$RUNNER_TEMP/AuthKey.p8"', tf)
        for name in ('gate', 'sim'):
            self.assertNotIn('secrets.', jobs[name], name)
        self.assertIn('distribute_external: false', (ROOT / 'ios/fastlane/Fastfile').read_text())
        on = wf.split('\njobs:\n', 1)[0]
        self.assertNotIn("'web/", on, 'web-only changes never start an upload')

    def test_store_releases_are_a_button_behind_the_device_checklist(self):
        wf, jobs = workflow_jobs('phone-store-release.yml')
        on = wf.split('\njobs:\n', 1)[0]
        self.assertEqual(re.findall(r'(?m)^  (\w+):', on.split('\non:\n', 1)[1].split('\npermissions:', 1)[0]),
                         ['workflow_dispatch'])
        self.assertIn('[ "$CHECKED" = true ]', jobs['checklist'])
        self.assertIn('needs: checklist', jobs['play'])
        self.assertIn('needs: checklist', jobs['app-store'])
        self.assertIn('tools/play_publish.py promote', jobs['play'])
        self.assertIn('fastlane store', jobs['app-store'])
        doc = (ROOT / 'docs/phone-store-release.md').read_text().lower()
        for item in ('qr code', 'address', 'microphone', 'push notification', 'lock screen', 'back', 'tailscale',
                     'three store releases in a row'):
            self.assertTrue(item in doc, item)


if __name__ == '__main__':
    unittest.main()
