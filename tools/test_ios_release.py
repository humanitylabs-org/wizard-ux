"""iOS release workflow guard (Jan and James, 9 Dec 2026): TestFlight from CI, keys in one gated job only.
Text checks of .github/workflows/ios-release.yml and ios/fastlane/Fastfile; no Xcode, network or Apple account."""
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parent.parent
WF = ROOT / '.github/workflows/ios-release.yml'
FASTFILE = ROOT / 'ios/fastlane/Fastfile'
SECRETS = {'IOS_DIST_P12', 'IOS_DIST_P12_PASSWORD', 'ASC_KEY_P8', 'ASC_KEY_ID', 'ASC_ISSUER_ID'}


def jobs():
    wf = WF.read_text()
    body = wf.split('\njobs:\n', 1)[1]
    parts = re.split(r'^  ([a-z]+):\n', body, flags=re.M)
    return wf, dict(zip(parts[1::2], parts[2::2]))


class IosReleaseWorkflowTests(unittest.TestCase):
    def test_two_jobs_compile_then_testflight(self):
        _, j = jobs()
        self.assertEqual(list(j), ['compile', 'testflight'])
        self.assertIn('    needs: compile\n', j['testflight'])
        self.assertIn('fastlane sim', j['compile'])
        self.assertIn('ios/tests/origin/run.sh', j['compile'])
        self.assertIn('ios/tests/audio/run.sh', j['compile'])

    def test_keys_only_in_the_gated_main_only_job(self):
        wf, j = jobs()
        self.assertEqual(set(re.findall(r'secrets\.(\w+)', j['testflight'])), SECRETS)
        self.assertNotIn('secrets.', j['compile'])
        self.assertNotIn('environment:', j['compile'])
        self.assertEqual(wf.count('environment:'), 1)
        self.assertIn('    environment: ios-release\n', j['testflight'])
        self.assertIn("    if: vars.WOS_IOS_RELEASE == 'on' && github.event_name != 'pull_request' && github.ref == 'refs/heads/main'\n",
                      j['testflight'])

    def test_keys_are_removed_even_on_failure(self):
        _, j = jobs()
        cleanup = j['testflight'].split('- name: Remove the keychain and key files', 1)[1]
        self.assertIn('if: always()', cleanup)
        self.assertIn('security delete-keychain', cleanup)
        self.assertIn('asc.p8', cleanup)
        self.assertIn('rm -f "$RUNNER_TEMP/dist.p12"', j['testflight'])

    def test_only_the_humanity_llc_distribution_identity_signs(self):
        _, j = jobs()
        self.assertIn("'Apple Distribution: HUMANITY LLC (GK2QXA7WX6)'", j['testflight'])
        self.assertIn('DEVELOPMENT_TEAM: GK2QXA7WX6', j['testflight'])
        self.assertIn('APP_IDENTIFIER: ai.wizards.os', j['testflight'])
        self.assertIn("WIZARD_ORIGIN: ''", j['testflight'], 'no owner address is built into a store build')

    def test_third_party_actions_are_pinned(self):
        wf, _ = jobs()
        for use in re.findall(r'uses: (\S+)', wf):
            self.assertRegex(use, r'@[0-9a-f]{40}$', use)

    def test_ci_lane_uploads_only_a_new_marketing_version(self):
        fastfile = FASTFILE.read_text()
        lane = fastfile.split('lane :ci_beta do', 1)[1].split('\n  end\n', 1)[0]
        self.assertIn('latest_testflight_build_number', lane)
        self.assertIn('version: version', lane)
        self.assertIn('ENV["FORCE"] != "1"', lane)
        self.assertIn('next', lane)
        self.assertIn('beta', lane)
        self.assertRegex((ROOT / 'ios/native/App/App.xcodeproj/project.pbxproj').read_text(), r'MARKETING_VERSION = [0-9][0-9.]*;')


if __name__ == '__main__':
    unittest.main()
