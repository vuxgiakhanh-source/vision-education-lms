import contextlib
import io
from datetime import datetime
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet, InvalidToken

from deploy import vps_daily
from deploy.daily_backup import Store, VIETNAM, check_path, pull, run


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

    @contextlib.contextmanager
    def ssh(self, cfg, python, flag, script, action, *ids):
        buf = io.BytesIO()
        vps_daily.export(self.vps, action, ids, buf)
        buf.seek(0)
        yield buf

    def seed(self, day):
        with patch("deploy.daily_backup.capture",
                   side_effect=lambda *args, **kw: self.capture(*args)):
            vps_daily.save_day(self.vps, f"2026-12-{day:02}")

    def sync(self, day, hour=3):
        return pull({}, self.local, datetime(2026, 12, day, hour, tzinfo=VIETNAM), command=self.ssh)

    def test_vps_backfill_and_separate_keys(self):
        self.vps = Store(self.root / "server", Fernet(Fernet.generate_key()))
        self.seed(1)
        self.sync(1)
        for day in range(2, 5):
            self.seed(day)
        self.assertEqual(self.sync(4)[1:], (["2026-12-02", "2026-12-03", "2026-12-04"], 3))
        self.assertEqual(self.sync(4)[1:], ([], 0))
        self.seed(4)
        self.sync(5, 1)
        with self.assertRaisesRegex(RuntimeError, "not ready"):
            self.sync(5)
        for day in range(5, 14):
            self.seed(day)
        self.assertEqual(len(self.sync(13)[1]), 7)
        for store in (self.local, self.vps):
            self.assertEqual([p.stem for p in store.snapshots()],
                             [f"2026-12-{d:02}" for d in range(7, 14)])
            self.assertEqual(len(list((store.root / "blocks").glob("*.bin"))), 8)
            for p in store.snapshots():
                store.restore(store.load(p), self.root / (store.root.name + p.stem))
        with self.assertRaises(InvalidToken):
            self.local.load(self.vps.snapshots()[0])

    def test_preserve_first_local_day_and_reject_broken_transfer(self):
        self.vps = self.cloud
        self.seed(1)
        legacy = self.capture({}, self.local, {}, "2026-12-01")
        self.local.publish(legacy)
        self.sync(1)
        self.assertEqual(self.local.load(self.local.snapshots()[0]), legacy)
        self.seed(2)
        data = self.vps.load(self.vps.snapshots()[-1])
        self.vps.blob(data["db"]["blocks"][0]).write_bytes(b"broken")
        self.vps.checked.clear()
        with self.assertRaises(InvalidToken):
            self.sync(2)
        self.assertEqual(len(self.local.snapshots()), 1)
