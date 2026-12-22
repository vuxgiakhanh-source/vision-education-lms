import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet, InvalidToken

from deploy.daily_backup import Store, check_path, run


class DailyBackupTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        cipher = Fernet(Fernet.generate_key())
        self.local = Store(self.root / "local", cipher)
        self.cloud = Store(self.root / "cloud", cipher)

    def capture(self, cfg, local, previous, day):
        return dict(source="vision_lms", date=day,
                    db=local.put(io.BytesIO(b"CREATE TABLE " + day.encode()), sql=True),
                    files={"a.pdf": local.put(io.BytesIO(b"shared")),
                           "b.pdf": local.put(io.BytesIO(b"shared"))})

    def test_eighth_day_and_retry(self):
        with patch("deploy.daily_backup.capture", side_effect=self.capture) as capture:
            for day in range(1, 9):
                run({}, self.local, self.cloud, f"2026-12-{day:02}")
            run({}, self.local, self.cloud, "2026-12-08")
            self.assertEqual(capture.call_count, 8)
        for store in (self.local, self.cloud):
            self.assertEqual(len(store.snapshots()), 7)
            self.assertEqual(store.snapshots()[0].stem, "2026-12-02")
            self.assertEqual(len(list((store.root / "blocks").glob("*.bin"))), 8)
            for path in store.snapshots():
                out = self.root / (store.root.name + path.stem)
                store.restore(store.load(path), out)
                self.assertEqual((out / "exam-sources/b.pdf").read_bytes(), b"shared")
                self.assertTrue((out / "database.sql").read_bytes().endswith(path.stem.encode()))

    def test_failed_copy_retries_from_local_and_detects_corruption(self):
        with patch("deploy.daily_backup.capture", side_effect=self.capture) as capture:
            with patch.object(self.cloud, "publish", side_effect=OSError):
                with self.assertRaises(OSError):
                    run({}, self.local, self.cloud, "2026-12-01")
            self.assertEqual(self.cloud.snapshots(), [])
            data = run({}, self.local, self.cloud, "2026-12-01")
            self.assertEqual(capture.call_count, 1)
        self.cloud.blob(data["db"]["blocks"][0]).write_bytes(b"corrupt")
        with self.assertRaises(InvalidToken):
            self.cloud.restore(data, self.root / "corrupt")
        with self.assertRaises(FileExistsError):
            self.local.restore(data, self.root)

    def test_local_only_retention_and_damage(self):
        with patch("deploy.daily_backup.capture", side_effect=self.capture) as capture:
            for day in range(1, 9):
                run({}, self.local, None, f"2026-12-{day:02}")
            last = run({}, self.local, None, "2026-12-08")
            self.assertEqual(capture.call_count, 8)
        self.assertFalse(self.cloud.root.exists())
        self.assertEqual(len(self.local.snapshots()), 7)
        self.assertEqual(len(list((self.local.root / "blocks").glob("*.bin"))), 8)
        self.local.restore(last, self.root / "restored")
        self.local.blob(last["db"]["blocks"][0]).write_bytes(b"corrupt")
        fresh = Store(self.local.root, self.local.cipher)
        with self.assertRaisesRegex(ValueError, "corrupt local block"):
            run({}, fresh, None, "2026-12-08")

    def test_paths(self):
        for name in ("../escape", "x/../y", "/abs", "CON", "D:/outside", "dir\\out"):
            with self.assertRaises(ValueError):
                check_path(name)
