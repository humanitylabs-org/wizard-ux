"""tools/native_version_guard.py on a throwaway git repository (ux#2666).

Run: python3 -m unittest discover -s tools -p test_native_version_guard.py -v
"""
import contextlib
import io
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

import native_version_guard as guard

GRADLE = """android {
    defaultConfig {
        applicationId 'ai.wizards.os'
        versionCode %d
        versionName '%s'
    }
}
"""
PBX = """\t\t\t\tCURRENT_PROJECT_VERSION = %d;
\t\t\t\tMARKETING_VERSION = %s;
\t\t\t\tPRODUCT_BUNDLE_IDENTIFIER = ai.wizards.os;
\t\t\t\tCURRENT_PROJECT_VERSION = %d;
\t\t\t\tMARKETING_VERSION = %s;
"""


class NativeVersionGuardTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR'))
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name)
        cwd = os.getcwd()
        os.chdir(self.repo)
        self.addCleanup(os.chdir, cwd)
        self.git('init', '-q', '-b', 'main')
        self.git('config', 'user.email', 'ci@example.com')
        self.git('config', 'user.name', 'ci')
        self.write(guard.ANDROID_VERSION_FILE, GRADLE % (187, '0.10.123'))
        self.write(guard.IOS_VERSION_FILE, PBX % (1, '0.1.0', 1, '0.1.0'))
        self.write('android/app/src/main/java/Main.java', 'class Main {}\n')
        self.write('ios/native/App/App/AppDelegate.swift', '// app\n')
        self.write('web/core/shell.js', '// shell\n')
        self.base = self.commit()

    def git(self, *args):
        return subprocess.run(['git', *args], check=True, capture_output=True, text=True).stdout.strip()

    def write(self, path, text):
        (self.repo / path).parent.mkdir(parents=True, exist_ok=True)
        (self.repo / path).write_text(text)

    def commit(self):
        self.git('add', '-A')
        self.git('commit', '-q', '-m', 'change')
        return self.git('rev-parse', 'HEAD')

    def run_guard(self, *argv):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = guard.main(list(argv))
        return code, out.getvalue()

    def check(self):
        return self.run_guard('check', '--base', self.base, '--head', self.commit())

    def test_web_only_change_with_an_android_bump_fails(self):
        self.write('web/core/shell.js', '// shell 2\n')
        self.write(guard.ANDROID_VERSION_FILE, GRADLE % (188, '0.10.124'))
        code, out = self.check()
        self.assertEqual(code, 1)
        self.assertIn('::error::android:', out)

    def test_web_only_change_with_an_ios_bump_fails(self):
        self.write('web/core/shell.js', '// shell 2\n')
        self.write(guard.IOS_VERSION_FILE, PBX % (1, '0.2.0', 1, '0.2.0'))
        code, out = self.check()
        self.assertEqual(code, 1)
        self.assertIn('::error::ios:', out)
        self.assertNotIn('::error::android', out)

    def test_a_build_number_alone_is_a_bump_too(self):
        self.write(guard.IOS_VERSION_FILE, PBX % (2, '0.1.0', 2, '0.1.0'))
        self.assertEqual(self.check()[0], 1)

    def test_a_readme_next_to_the_app_is_not_a_native_change(self):
        self.write('android/README.md', 'notes\n')
        self.write(guard.ANDROID_VERSION_FILE, GRADLE % (188, '0.10.124'))
        self.assertEqual(self.check()[0], 1)

    def test_bump_with_native_code_passes(self):
        self.write('android/app/src/main/java/Main.java', 'class Main { int x; }\n')
        self.write(guard.ANDROID_VERSION_FILE, GRADLE % (188, '0.10.124'))
        self.write('ios/www/index.html', '<p>fallback</p>\n')
        self.write(guard.IOS_VERSION_FILE, PBX % (1, '0.2.0', 1, '0.2.0'))
        code, out = self.check()
        self.assertEqual(code, 0, out)

    def test_other_edits_in_the_version_file_count_as_native(self):
        self.write(guard.ANDROID_VERSION_FILE, (GRADLE % (188, '0.10.124')).replace('ai.wizards.os', 'ai.wizards.os2'))
        self.assertEqual(self.check()[0], 0)

    def test_web_only_change_without_a_bump_passes(self):
        self.write('web/core/shell.js', '// shell 2\n')
        self.assertEqual(self.check()[0], 0)

    def test_check_compares_with_the_merge_base_not_a_moved_main(self):
        self.git('switch', '-q', '-c', 'pr')
        self.write('web/core/shell.js', '// shell 2\n')
        head = self.commit()
        self.git('switch', '-q', 'main')
        self.write('android/app/src/main/java/Main.java', 'class Main { int y; }\n')
        self.write(guard.ANDROID_VERSION_FILE, GRADLE % (188, '0.10.124'))
        main = self.commit()
        self.assertEqual(self.run_guard('check', '--base', main, '--head', head)[0], 0)

    def test_ios_release_only_for_a_new_marketing_version_with_native_code(self):
        self.write('ios/native/App/App/AppDelegate.swift', '// app 2\n')
        self.write(guard.IOS_VERSION_FILE, PBX % (1, '0.2.0', 1, '0.2.0'))
        head = self.commit()
        self.assertEqual(self.run_guard('ios-release', '--base', self.base, '--head', head)[1],
                         'bumped=true\nversion=0.2.0\n')
        self.write('ios/native/App/App/AppDelegate.swift', '// app 3\n')
        later = self.commit()
        self.assertEqual(self.run_guard('ios-release', '--base', head, '--head', later)[1],
                         'bumped=false\nversion=0.2.0\n')
        self.write('web/core/shell.js', '// shell 2\n')
        self.write(guard.IOS_VERSION_FILE, PBX % (1, '0.3.0', 1, '0.3.0'))
        web_only = self.commit()
        self.assertEqual(self.run_guard('ios-release', '--base', later, '--head', web_only)[1],
                         'bumped=false\nversion=0.3.0\n')

    def test_ios_release_with_an_unknown_base_is_no_release(self):
        code, out = self.run_guard('ios-release', '--base', '0' * 40, '--head', self.base)
        self.assertEqual((code, out), (0, 'bumped=false\nversion=0.1.0\n'))

    def test_the_real_version_files_parse(self):
        root = Path(guard.__file__).resolve().parent.parent
        android = guard.versions('android', (root / guard.ANDROID_VERSION_FILE).read_text())
        ios = guard.versions('ios', (root / guard.IOS_VERSION_FILE).read_text())
        self.assertRegex(android[0], r'^\d+$')
        self.assertRegex(android[1], r'^\d+\.\d+\.\d+$')
        self.assertEqual(len(ios), 4)
        self.assertRegex(ios[0], r'^\d+\.\d+(\.\d+)?$')


if __name__ == '__main__':
    unittest.main()
