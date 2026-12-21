import io
import tarfile
import tempfile
import unittest
from hashlib import sha256
from pathlib import Path
from unittest.mock import Mock

from cryptography.fernet import Fernet, InvalidToken

from deploy.backup_lms import backup, hashes, verify


def package(path="1/exam.pdf"):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        item = tarfile.TarInfo(path)
        item.size = 3
        tar.addfile(item, io.BytesIO(b"abc"))
    return buf.getvalue()


class BackupTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dest = Path(folder.name)
        self.cipher = Fernet(Fernet.generate_key())
        self.sql = b"CREATE TABLE `alembic_version`"
        self.index = ('{"1/exam.pdf":"' + sha256(b"abc").hexdigest() + '"}').encode()

    def test_verified_round_trip_and_corruption(self):
        run = Mock(side_effect=[self.index, self.sql, package(), self.sql, self.index])
        payload = backup(run, "rt27-test", self.cipher, self.dest).read_bytes()
        self.assertEqual(verify(payload, self.cipher)["sql"], sha256(self.sql).hexdigest())
        with self.assertRaises(InvalidToken):
            verify(payload[:-20], self.cipher)

    def test_unstable_source_never_publishes(self):
        for sql, index in ((self.sql + b"changed", self.index), (self.sql, b"{}")):
            run = Mock(side_effect=[self.index, self.sql, package(), sql, index])
            with self.assertRaises(ValueError):
                backup(run, "rt27-test", self.cipher, self.dest)
            self.assertEqual(list(self.dest.iterdir()), [])

    def test_invalid_path_rejected(self):
        with self.assertRaises(ValueError):
            hashes(package("../outside"))


if __name__ == "__main__":
    unittest.main()
