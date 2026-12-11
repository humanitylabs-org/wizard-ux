"""Google Play release regressions (Jan, 10 Dec 2026): the Play bundle audit, and the upload / promote workflows'
inline shell run against a fake Google API. Unit fixtures only: no SDK, no Gradle, no network, no Play account."""
import json
import os
from pathlib import Path
import re
import stat
import struct
import subprocess
import tempfile
import unittest
import zipfile

import play_bundle_audit as audit

ROOT = Path(__file__).resolve().parent.parent
RELEASE_WF = ROOT / '.github/workflows/phone-release.yml'
PROMOTE_WF = ROOT / '.github/workflows/play-promote.yml'


def dex(fields, extra_strings=()):
    """Minimal explicit unit fixture: a DEX whose only class is BuildConfig with these static values, not an app."""
    names = list(fields)
    strings = ['Lai/wizards/os/BuildConfig;', 'Ljava/lang/String;'] + names + [v for v in fields.values() if isinstance(v, str)] + list(extra_strings)
    index = {}
    for i, value in enumerate(strings):
        index.setdefault(value, i)
    nf = len(names)
    so = 112
    to = so + len(strings) * 4
    fo = to + 8
    co = fo + nf * 8
    data = bytearray(co + 32)
    struct.pack_into('<8s', data, 0, b'dex\n035\0')
    struct.pack_into('<IIIIIIIIIIII', data, 56, len(strings), so, 2, to, 0, 0, nf, fo, 0, 0, 1, co)
    for i, value in enumerate(strings):
        raw = value.encode()
        struct.pack_into('<I', data, so + 4 * i, len(data))
        data.extend(bytes([len(raw)]) + raw + b'\0')
    struct.pack_into('<II', data, to, 0, 1)
    for i, name in enumerate(names):
        struct.pack_into('<HHI', data, fo + 8 * i, 0, 1, index[name])
    class_data = len(data)
    # class_data: 4 counts, then per static field (field_idx_diff: 0 for the first, then 1; access public static final)
    data.extend(bytes([nf, 0, 0, 0]) + b''.join(bytes([0 if i == 0 else 1, 25]) for i in range(nf)))
    values = len(data)
    encoded = bytearray([nf])
    for value in fields.values():
        if isinstance(value, bool):
            encoded.append((int(value) << 5) | 0x1f)
        elif isinstance(value, int):
            raw = value.to_bytes(4, 'little')
            encoded.append((3 << 5) | 0x04)
            encoded.extend(raw)
        else:
            encoded.extend([0x17, index[value]])
    data.extend(encoded)
    struct.pack_into('<IIIIIIII', data, co, 0, 1, 0, 0, 0, 0, class_data, values)
    return bytes(data)


GOOD = dict(APPLICATION_ID='ai.wizards.os', BUILD_TYPE='play', DEBUG=False, HOME_URL='', ORIGIN='', PHOTOS_SERVER='',
            VERSION_CODE=1000178, VERSION_NAME='0.10.114')


def bundle(path, fields=GOOD, manifest=b'\x0aai.wizards.os\x12android.permission.INTERNET', extra_strings=(), dexes=1):
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('base/manifest/AndroidManifest.xml', manifest)
        z.writestr('base/dex/classes.dex', dex(fields, extra_strings))
        for i in range(2, dexes + 1):
            z.writestr('base/dex/classes%d.dex' % i, dex(fields))
    return path


def run_block(workflow, step):
    """The inline shell of one workflow step, as GitHub runs it (the `run: |` block under `- name: <step>`)."""
    lines = workflow.read_text().splitlines()
    start = next(i for i, l in enumerate(lines) if l.strip() == '- name: ' + step)
    run = next(i for i in range(start, len(lines)) if lines[i].strip() == 'run: |')
    indent = len(lines[run + 1]) - len(lines[run + 1].lstrip())
    body = []
    for l in lines[run + 1:]:
        if l.strip() and len(l) - len(l.lstrip()) < indent:
            break
        body.append(l[indent:])
    return '\n'.join(body) + '\n'


FAKE_CURL = r'''#!/usr/bin/env python3
"""Fake curl for the Google Play API: logs each call, answers like Google would for FAKE_MODE."""
import json, os, sys
args = sys.argv[1:]
url = next(a for a in args if a.startswith('https://'))
method = args[args.index('-X') + 1] if '-X' in args else ('POST' if any(a in args for a in ('-d', '--data-urlencode', '--data-binary')) else 'GET')
data = [args[i + 1] for i, a in enumerate(args) if a in ('-d', '--data-urlencode', '--data-binary')]
with open(os.environ['FAKE_LOG'], 'a') as log:
    log.write(json.dumps({'method': method, 'url': url, 'data': data, 'auth': [a for a in args if a.startswith('Authorization')]}) + '\n')
mode = os.environ.get('FAKE_MODE', '')
def fail(body):
    print(json.dumps(body)); sys.exit(22)
if url == 'https://oauth2.googleapis.com/token':
    print(json.dumps({'access_token': 'fake-token', 'expires_in': 3599})); sys.exit(0)
if url.endswith('/edits') and method == 'POST':
    print(json.dumps({'id': 'edit-1'})); sys.exit(0)
if '/bundles?uploadType=media' in url:
    print(json.dumps({'versionCode': int(os.environ.get('FAKE_VC', '1000178')), 'sha1': 'x'})); sys.exit(0)
if url.endswith('/tracks/internal') and method == 'PUT':
    body = json.loads(data[0])
    if mode == 'draft-app' and body['releases'][0]['status'] != 'draft':
        fail({'error': {'code': 400, 'message': 'Only releases with status draft may be created on draft app.'}})
    if mode == 'refuse':
        fail({'error': {'code': 403, 'message': 'The caller does not have permission'}})
    print(json.dumps(body)); sys.exit(0)
if url.endswith('/tracks/internal'):
    print(json.dumps({'track': 'internal', 'releases': [
        {'name': '0.10.113', 'versionCodes': ['1000177'], 'status': 'completed'},
        {'name': '0.10.114', 'versionCodes': ['1000178'], 'status': 'completed'}]})); sys.exit(0)
if url.endswith('/tracks/production') and method == 'GET':
    print(json.dumps({'track': 'production', 'releases': [{'versionCodes': [os.environ.get('FAKE_LIVE', '1000069')], 'status': 'completed'}]})); sys.exit(0)
if url.endswith('/tracks/production') and method == 'PUT':
    print(data[0]); sys.exit(0)
if url.endswith(':commit'):
    print(json.dumps({'id': 'edit-1'})); sys.exit(0)
fail({'error': {'message': 'unexpected call ' + method + ' ' + url}})
'''


class PlayBundleAuditTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR'))
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)

    def test_a_clean_play_bundle_passes(self):
        got = audit.audit(bundle(self.dir / 'ok.aab'), '0.10.114')
        self.assertEqual(got, dict(app='ai.wizards.os', versionCode=1000178, versionName='0.10.114'))

    def test_install_permissions_are_refused(self):
        for perm in audit.FORBIDDEN_PERMISSIONS:
            aab = bundle(self.dir / 'perm.aab', manifest=b'ai.wizards.os ' + perm.encode())
            with self.assertRaisesRegex(ValueError, perm):
                audit.audit(aab)

    def test_sideload_updater_classes_and_feed_are_refused(self):
        for needle in audit.FORBIDDEN_IN_DEX:
            with self.assertRaisesRegex(ValueError, re.escape(needle)):
                audit.audit(bundle(self.dir / 'cls.aab', extra_strings=[needle]))

    def test_an_owner_address_is_refused(self):
        for key in ('ORIGIN', 'HOME_URL', 'PHOTOS_SERVER'):
            with self.assertRaisesRegex(ValueError, key):
                audit.audit(bundle(self.dir / 'o.aab', dict(GOOD, **{key: 'https://unit.test'})))

    def test_version_code_must_be_in_the_play_range(self):
        with self.assertRaisesRegex(ValueError, '1,000,000'):
            audit.audit(bundle(self.dir / 'vc.aab', dict(GOOD, VERSION_CODE=178)))

    def test_build_type_debug_and_version_name(self):
        with self.assertRaisesRegex(ValueError, 'BUILD_TYPE'):
            audit.audit(bundle(self.dir / 'bt.aab', dict(GOOD, BUILD_TYPE='release')))
        with self.assertRaisesRegex(ValueError, 'debuggable'):
            audit.audit(bundle(self.dir / 'dbg.aab', dict(GOOD, DEBUG=True)))
        with self.assertRaisesRegex(ValueError, 'expected 0.10.115'):
            audit.audit(bundle(self.dir / 'vn.aab'), '0.10.115')

    def test_exactly_one_build_config(self):
        with self.assertRaisesRegex(ValueError, 'exactly one BuildConfig'):
            audit.audit(bundle(self.dir / 'two.aab', dexes=2))

    def test_not_a_bundle(self):
        apk = self.dir / 'x.apk'
        with zipfile.ZipFile(apk, 'w') as z:
            z.writestr('AndroidManifest.xml', b'ai.wizards.os')
        with self.assertRaisesRegex(ValueError, 'Not an app bundle'):
            audit.audit(apk)

    def test_cli_exit_codes(self):
        ok = subprocess.run(['python3', str(ROOT / 'tools/play_bundle_audit.py'), str(bundle(self.dir / 'c.aab'))], capture_output=True, text=True)
        self.assertEqual(ok.returncode, 0, ok.stderr)
        self.assertEqual(json.loads(ok.stdout)['versionCode'], 1000178)
        bad = subprocess.run(['python3', str(ROOT / 'tools/play_bundle_audit.py'), str(bundle(self.dir / 'd.aab', dict(GOOD, VERSION_CODE=5)))], capture_output=True, text=True)
        self.assertEqual(bad.returncode, 1)
        self.assertIn('Play bundle audit failed', bad.stderr)


class PlayWorkflowTests(unittest.TestCase):
    @staticmethod
    def jobs(path):
        wf = path.read_text()
        body = wf.split('\njobs:\n', 1)[1]
        parts = re.split(r'^  ([a-z]+):\n', body, flags=re.M)
        return wf, dict(zip(parts[1::2], parts[2::2]))

    def assert_keyed_job(self, job):
        """The Play credential's job: its own environment, no project code, pinned actions only."""
        self.assertIn('    environment: play-release\n', job)
        self.assertIn('    permissions: {}\n', job)
        self.assertEqual(re.findall(r'secrets\.(\w+)', job), ['PLAY_SERVICE_ACCOUNT_JSON'])
        for banned in ('actions/checkout', 'setup-java', 'setup-gradle', 'gradlew', 'python', 'github.token', 'GH_TOKEN', 'WOS_KEY'):
            self.assertNotIn(banned, job, banned)
        self.assertNotRegex(job, r'(?<![-\w])tools/', 'no repository scripts next to the Play credential')
        for u in re.findall(r'uses: (\S+)', job):
            self.assertEqual(u.split('@')[0], 'actions/download-artifact')
            self.assertRegex(u, r'@[0-9a-f]{40}$')

    def test_upload_job_is_gated_and_keyed_alone(self):
        wf, jobs = self.jobs(RELEASE_WF)
        self.assertEqual(list(jobs), ['regression', 'build', 'sign', 'publish', 'play'])
        play = jobs['play']
        self.assert_keyed_job(play)
        self.assertIn("    if: vars.WOS_PLAY_RELEASE == 'on' && github.event_name != 'pull_request' && github.ref == 'refs/heads/main'"
                      " && needs.build.outputs.new == 'true' && needs.sign.result == 'success'\n", play)
        self.assertIn('    needs: [build, sign]\n', play)
        self.assertIn('name: play-signed', play)
        code = '\n'.join(l for l in wf.replace(play, '').splitlines() if not l.lstrip().startswith('#'))
        self.assertNotIn('PLAY_SERVICE_ACCOUNT_JSON', code, 'only the play job names the Play credential')
        self.assertIn('play_bundle_audit.py', jobs['build'])
        self.assertIn(':app:bundlePlay', jobs['build'])
        self.assertIn('jarsigner', jobs['sign'])
        self.assertIn('3bf74d0b597bc170761079909d3692428702ba057f753ee1ffd62da3c76ed1fd', jobs['sign'])

    def test_promote_is_a_manual_button_keyed_alone(self):
        wf, jobs = self.jobs(PROMOTE_WF)
        self.assertEqual(list(jobs), ['promote'])
        self.assert_keyed_job(jobs['promote'])
        on = wf.split('\non:\n', 1)[1].split('\npermissions:', 1)[0]
        self.assertIn('workflow_dispatch', on)
        for auto in ('schedule', 'push', 'pull_request', 'workflow_run'):
            self.assertNotIn(auto + ':', on, 'production is a person pressing the button')
        self.assertIn("if: github.ref == 'refs/heads/main'", jobs['promote'])


@unittest.skipUnless(all(map(lambda t: subprocess.run(['which', t], capture_output=True).returncode == 0, ('bash', 'jq', 'openssl'))), 'needs bash, jq and openssl')
class PlayApiShellTests(unittest.TestCase):
    """The workflows' own inline shell against a fake Google API (FAKE_CURL)."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR'))
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        bindir = self.dir / 'bin'
        bindir.mkdir()
        curl = bindir / 'curl'
        curl.write_text(FAKE_CURL)
        curl.chmod(curl.stat().st_mode | stat.S_IEXEC)
        key = self.dir / 'sa.pem'
        subprocess.run(['openssl', 'genrsa', '-out', str(key), '2048'], check=True, capture_output=True)
        self.pub = self.dir / 'sa.pub'
        subprocess.run(['openssl', 'rsa', '-in', str(key), '-pubout', '-out', str(self.pub)], check=True, capture_output=True)
        self.sa = json.dumps({'type': 'service_account', 'client_email': 'wizardos-play-release@unit.iam.gserviceaccount.com',
                              'private_key': key.read_text()})
        self.log = self.dir / 'calls.jsonl'
        self.summary = self.dir / 'summary.md'
        self.env = dict(os.environ, PATH=str(bindir) + os.pathsep + os.environ['PATH'], RUNNER_TEMP=str(self.dir),
                        GITHUB_STEP_SUMMARY=str(self.summary), FAKE_LOG=str(self.log), SA=self.sa)

    def run_step(self, workflow, step, **env):
        script = self.dir / 'step.sh'
        script.write_text(run_block(workflow, step))
        return subprocess.run(['bash', '-e', str(script)], env=dict(self.env, **env), capture_output=True, text=True)

    def calls(self):
        return [json.loads(l) for l in self.log.read_text().splitlines()]

    def check_jwt(self, call):
        assertion = dict(a.split('=', 1) for a in call['data'])['assertion']
        head, claims, sig = assertion.split('.')
        pad = lambda s: s + '=' * (-len(s) % 4)
        import base64
        c = json.loads(base64.urlsafe_b64decode(pad(claims)))
        self.assertEqual(c['iss'], 'wizardos-play-release@unit.iam.gserviceaccount.com')
        self.assertEqual(c['scope'], 'https://www.googleapis.com/auth/androidpublisher')
        self.assertEqual(c['aud'], 'https://oauth2.googleapis.com/token')
        self.assertEqual(c['exp'] - c['iat'], 1800)
        signed, sigfile = self.dir / 'signed', self.dir / 'sig'
        signed.write_bytes((head + '.' + claims).encode())
        sigfile.write_bytes(base64.urlsafe_b64decode(pad(sig)))
        v = subprocess.run(['openssl', 'dgst', '-sha256', '-verify', str(self.pub), '-signature', str(sigfile), str(signed)], capture_output=True, text=True)
        self.assertEqual(v.returncode, 0, 'the JWT is signed with the service account key: ' + v.stdout + v.stderr)

    def upload(self, **env):
        aab = self.dir / 'app-play.aab'
        aab.write_bytes(b'unit fixture bundle bytes')
        return self.run_step(RELEASE_WF, 'Upload to Google Play internal testing', V='0.10.114', AAB=str(aab), **env)

    def test_upload_goes_to_internal_testing(self):
        r = self.upload()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        calls = self.calls()
        self.assertEqual([(c['method'], c['url'].split('/applications/')[-1]) for c in calls], [
            ('POST', 'https://oauth2.googleapis.com/token'),
            ('POST', 'ai.wizards.os/edits'),
            ('POST', 'ai.wizards.os/edits/edit-1/bundles?uploadType=media'),
            ('PUT', 'ai.wizards.os/edits/edit-1/tracks/internal'),
            ('POST', 'ai.wizards.os/edits/edit-1:commit')])
        self.check_jwt(calls[0])
        self.assertEqual(calls[0]['auth'], [], 'the token request carries no bearer token')
        for c in calls[1:]:
            self.assertEqual(c['auth'], ['Authorization: Bearer fake-token'])
        self.assertEqual(calls[2]['data'], ['@' + str(self.dir / 'app-play.aab')])
        track = json.loads(calls[3]['data'][0])
        self.assertEqual(track, {'track': 'internal', 'releases': [{'name': '0.10.114', 'versionCodes': ['1000178'], 'status': 'completed'}]})
        self.assertIn('0.10.114 (versionCode 1000178), status completed', self.summary.read_text())
        self.assertFalse((self.dir / 'play-key.pem').exists(), 'the private key is removed')

    def test_a_draft_app_gets_a_draft_release(self):
        r = self.upload(FAKE_MODE='draft-app')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        puts = [json.loads(c['data'][0])['releases'][0]['status'] for c in self.calls() if c['method'] == 'PUT']
        self.assertEqual(puts, ['completed', 'draft'])
        self.assertIn('roll this release out there once by hand', self.summary.read_text())

    def test_refusals_fail_without_committing(self):
        r = self.upload(FAKE_MODE='refuse')
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('does not have permission', r.stdout + r.stderr)
        self.assertFalse(any(c['url'].endswith(':commit') for c in self.calls()))

    def test_a_sideload_version_code_is_refused(self):
        r = self.upload(FAKE_VC='178')
        self.assertNotEqual(r.returncode, 0)
        self.assertFalse(any(c['method'] == 'PUT' for c in self.calls()))

    def test_missing_credential_fails(self):
        r = self.upload(SA='')
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('PLAY_SERVICE_ACCOUNT_JSON is missing', r.stdout)
        self.assertFalse(self.log.exists())

    def promote(self, **env):
        return self.run_step(PROMOTE_WF, 'Send the internal testing build to production', **env)

    def test_promote_sends_the_newest_internal_build(self):
        r = self.promote(VC='', ROLLOUT='1')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        put = [c for c in self.calls() if c['method'] == 'PUT'][0]
        self.assertTrue(put['url'].endswith('/tracks/production'))
        self.assertEqual(json.loads(put['data'][0]), {'track': 'production', 'releases': [{'name': '0.10.114', 'versionCodes': ['1000178'], 'status': 'completed'}]})
        self.assertTrue(self.calls()[-1]['url'].endswith(':commit'))
        self.check_jwt(self.calls()[0])

    def test_promote_staged_rollout_of_a_chosen_build(self):
        r = self.promote(VC='1000177', ROLLOUT='0.2')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        put = [c for c in self.calls() if c['method'] == 'PUT'][0]
        self.assertEqual(json.loads(put['data'][0])['releases'], [{'name': '0.10.113', 'versionCodes': ['1000177'], 'status': 'inProgress', 'userFraction': 0.2}])

    def test_promote_refuses_untested_or_older_builds(self):
        r = self.promote(VC='1000999', ROLLOUT='1')
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('not in Google Play internal testing', r.stdout)
        r = self.promote(VC='', ROLLOUT='1', FAKE_LIVE='1000178')
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('not newer than production', r.stdout)
        for bad in ('2', 'abc', '-1'):
            r = self.promote(VC='', ROLLOUT=bad)
            self.assertNotEqual(r.returncode, 0, bad)
        self.assertFalse(any(c['method'] == 'PUT' for c in self.calls()))


if __name__ == '__main__':
    unittest.main()
