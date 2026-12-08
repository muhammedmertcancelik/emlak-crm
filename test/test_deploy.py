import importlib.util
import io
from pathlib import Path
import tarfile
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('deployment', Path(__file__).resolve().parents[1] / 'deploy/github-deploy.py')
deployment = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deployment)


class DeploymentTests(unittest.TestCase):
    def archive(self, path, extra=None):
        with tarfile.open(path, 'w:gz') as tar:
            for name in ['package.json', 'package-lock.json', 'server/index.js', 'public/index.html', 'scripts/backup-local.js', 'data/locations.json']:
                payload = b'{}'
                item = tarfile.TarInfo(name)
                item.size = len(payload)
                tar.addfile(item, io.BytesIO(payload))
            if extra:
                tar.addfile(extra, io.BytesIO(b'x' * extra.size) if extra.isreg() else None)

    def test_release_excludes_private_data_and_unsafe_tar_entries(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            archive = base / 'release.tar.gz'
            self.archive(archive)
            target = base / 'good'
            target.mkdir()
            deployment.unpack(archive, target)
            self.assertTrue((target / 'server/index.js').exists())
            for index, name in enumerate(['../outside', '/tmp/outside', 'data/database.json', '.env', 'data/uploads/photo.png', 'server/../../outside', 'server\\escape']):
                with self.subTest(name=name):
                    item = tarfile.TarInfo(name)
                    item.size = 1
                    self.archive(archive, item)
                    with self.assertRaises(ValueError):
                        deployment.unpack(archive, base / ('bad' + str(index)))
            link = tarfile.TarInfo('server/link')
            link.type = tarfile.SYMTYPE
            link.linkname = '/etc/payidarcrm.env'
            self.archive(archive, link)
            with self.assertRaises(ValueError):
                deployment.unpack(archive, base / 'link')
            self.assertFalse((base / 'outside').exists())

    def test_failed_backup_does_not_touch_current_service(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            old, new = base / 'old', base / 'new'
            old.mkdir()
            new.mkdir()
            current = base / 'current'
            current.symlink_to(old)
            calls = []
            def command(*args):
                calls.append(args)
                raise RuntimeError('Backup failed')
            with self.assertRaisesRegex(RuntimeError, 'Backup failed'):
                deployment.activate(new, current, base / 'previous', command, lambda: None)
            self.assertEqual(current.resolve(), old)
            self.assertEqual(len(calls), 1)

    def test_unhealthy_release_rolls_back_without_replacing_data(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            old, new = base / 'old', base / 'new'
            old.mkdir()
            new.mkdir()
            data = base / 'production-data'
            data.write_text('records created by live users')
            current = base / 'current'
            current.symlink_to(old)
            calls = []
            def check():
                if current.resolve() == new:
                    raise RuntimeError('Unhealthy')
            with self.assertRaisesRegex(RuntimeError, 'Unhealthy'):
                deployment.activate(new, current, base / 'previous', lambda *args: calls.append(args), check)
            self.assertEqual(current.resolve(), old)
            self.assertEqual(data.read_text(), 'records created by live users')
            self.assertIn(('/usr/bin/systemctl', 'restart', 'payidarcrm.service'), calls)

    def test_successful_release_retains_previous_code(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            old, new = base / 'old', base / 'new'
            old.mkdir()
            new.mkdir()
            current, previous = base / 'current', base / 'previous'
            current.symlink_to(old)
            deployment.activate(new, current, previous, lambda *args: None, lambda: None)
            self.assertEqual(current.resolve(), new)
            self.assertEqual(previous.resolve(), old)


if __name__ == '__main__':
    unittest.main()
