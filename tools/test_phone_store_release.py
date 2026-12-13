"""Phone store release (ux#2666): the send-to-store button on Jan's lanes. Store releases stay a person pressing it
after the device checklist; Android reuses play-promote.yml's job, iOS submits a TestFlight build with fastlane store.
Text checks plus the checklist step's own shell; no network, Xcode or store account."""
from pathlib import Path
import os
import re
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
WFS = ROOT / '.github/workflows'
STORE_WF = WFS / 'phone-store-release.yml'
PROMOTE_WF = WFS / 'play-promote.yml'
FASTFILE = ROOT / 'ios/fastlane/Fastfile'


def jobs(path):
    wf = path.read_text()
    body = wf.split('\njobs:\n', 1)[1]
    parts = re.split(r'^  ([a-z-]+):\n', body, flags=re.M)
    return wf, dict(zip(parts[1::2], parts[2::2]))


def on_block(wf):
    return wf.split('\non:\n', 1)[1].split('\npermissions:', 1)[0]


def run_block(path, step):
    """The inline shell of one workflow step (the `run: |` block under `- name: <step>`)."""
    lines = path.read_text().splitlines()
    start = next(i for i, l in enumerate(lines) if l.strip() == '- name: ' + step)
    run = next(i for i in range(start, len(lines)) if lines[i].strip() == 'run: |')
    indent = len(lines[run + 1]) - len(lines[run + 1].lstrip())
    body = []
    for l in lines[run + 1:]:
        if l.strip() and len(l) - len(l.lstrip()) < indent:
            break
        body.append(l[indent:])
    return '\n'.join(body) + '\n'


class StoreButtonShapeTests(unittest.TestCase):
    def test_only_a_person_starts_it(self):
        wf, j = jobs(STORE_WF)
        on = on_block(wf)
        self.assertIn('workflow_dispatch', on)
        for auto in ('schedule', 'push', 'pull_request', 'workflow_run', 'workflow_call'):
            self.assertNotIn(auto + ':', on)
        self.assertIn('device_checked:', on)
        self.assertEqual(list(j), ['checklist', 'play', 'app-store'])
        self.assertNotIn('secrets.', j['checklist'])

    def test_android_reuses_play_promote_without_a_second_client(self):
        _, j = jobs(STORE_WF)
        play = j['play']
        self.assertIn('    needs: checklist\n', play)
        self.assertIn("    if: inputs.platform == 'android'\n", play)
        self.assertIn('    uses: ./.github/workflows/play-promote.yml\n', play)
        self.assertNotIn('secrets', play, 'the Play key stays in play-promote.yml\'s play-release environment')
        self.assertNotIn('play_publish', STORE_WF.read_text())
        self.assertFalse((ROOT / 'tools/play_publish.py').exists())

    def test_play_promote_takes_its_inputs_from_both_triggers(self):
        wf, j = jobs(PROMOTE_WF)
        on = on_block(wf)
        self.assertIn('  workflow_dispatch:\n', on)
        self.assertIn('  workflow_call:\n', on)
        self.assertNotIn('github.event.inputs', wf, 'a called workflow reads inputs.*, not the caller\'s event')
        self.assertIn('VC: ${{ inputs.version_code }}', j['promote'])
        self.assertIn('ROLLOUT: ${{ inputs.rollout }}', j['promote'])

    def test_ios_submission_holds_only_the_app_store_connect_key(self):
        _, j = jobs(STORE_WF)
        ios = j['app-store']
        self.assertIn('    needs: checklist\n', ios)
        self.assertIn("inputs.platform == 'ios' && github.ref == 'refs/heads/main'", ios)
        self.assertIn('    environment: ios-release\n', ios)
        self.assertEqual(set(re.findall(r'secrets\.(\w+)', ios)), {'ASC_KEY_P8', 'ASC_KEY_ID', 'ASC_ISSUER_ID'})
        self.assertIn('fastlane store', ios)
        self.assertIn('persist-credentials: false', ios)
        self.assertRegex(ios, r"if: always\(\)\n\s+run: rm -f \"\$RUNNER_TEMP/asc\.p8\"")

    def test_actions_are_pinned(self):
        for u in re.findall(r'uses: (\S+)', STORE_WF.read_text()):
            if not u.startswith('./'):
                self.assertRegex(u, r'@[0-9a-f]{40}$', u)

    def test_store_lane_submits_a_build_testers_had(self):
        lane = FASTFILE.read_text().split('lane :store do', 1)[1].split('\n  end\n', 1)[0]
        self.assertIn('version: version', lane)
        self.assertIn('UI.user_error!', lane)
        self.assertIn('build.to_i < 1', lane)
        for setting in ('skip_binary_upload: true', 'submit_for_review: true', 'skip_metadata: true',
                        'build_number: build.to_s'):
            self.assertIn(setting, lane)
        self.assertNotIn('build_app', lane, 'no new binary: the same build TestFlight testers had')
        self.assertNotIn('automatic_release:', lane, 'deliver ignores it with skip_metadata (ux#2884 review)')

    def test_no_other_workflow_releases_to_the_stores(self):
        for wf in WFS.glob('*.yml'):
            text = wf.read_text()
            if 'tracks/production' in text:
                self.assertEqual(wf.name, 'play-promote.yml')
            if re.search(r'fastlane (store|deliver)\b', text):
                self.assertEqual(wf.name, 'phone-store-release.yml')


class ChecklistStepTests(unittest.TestCase):
    def run_step(self, **env):
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as d:
            script = Path(d) / 'step.sh'
            script.write_text(run_block(STORE_WF, 'Device checklist ticked, from main, plain inputs'))
            base = {'PATH': os.environ['PATH'], 'GITHUB_STEP_SUMMARY': str(Path(d) / 'summary'),
                    'GITHUB_REF': 'refs/heads/main', 'GITHUB_ACTOR': 'tester', 'CHECKED': 'true',
                    'PLATFORM': 'ios', 'IOS_VERSION': ''}
            r = subprocess.run(['bash', '-e', str(script)], env=dict(base, **env), capture_output=True, text=True)
            summary = (Path(d) / 'summary').read_text() if (Path(d) / 'summary').exists() else ''
            return r, summary

    def test_ticked_on_main_goes_on(self):
        r, summary = self.run_step()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn('requested by tester after the device checklist', summary)
        r, _ = self.run_step(PLATFORM='android', IOS_VERSION='0.2.0')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_unticked_box_stops(self):
        r, summary = self.run_step(CHECKED='false')
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('Tick the device checklist box first', r.stdout)
        self.assertEqual(summary, '')

    def test_only_from_main(self):
        r, _ = self.run_step(GITHUB_REF='refs/heads/feature/x')
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('only from main', r.stdout)

    def test_a_bad_ios_version_stops(self):
        for bad in ('latest', '1', '0.2.0; rm -rf /', 'v0.2.0'):
            r, _ = self.run_step(IOS_VERSION=bad)
            self.assertNotEqual(r.returncode, 0, bad)


if __name__ == '__main__':
    unittest.main()
