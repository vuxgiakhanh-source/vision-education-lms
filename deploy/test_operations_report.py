import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

if __package__:
    from . import operations_report as report
else:
    import operations_report as report


class DailyReportTests(unittest.TestCase):
    def test_empty_storage_and_missing_blocks(self):
        db, file = "a" * 64, "b" * 64
        first = dict(captured="2026-12-27T02:00:00+07:00", db={"blocks": [db]},
                     files={"private.pdf": {"blocks": [file]}})
        second = dict(first, captured="2026-12-28T02:00:00+07:00", files={})
        with tempfile.TemporaryDirectory() as folder, patch.object(
            report, "check_output", return_value=json.dumps([first, second])
        ):
            root = Path(folder)
            self.assertFalse(report.daily_archives(root)[0]["complete"])
            (root / (db + ".bin")).write_bytes(b"sql")
            latest, older = report.daily_archives(root)
            self.assertEqual(latest, dict(at=1798398000, database=3, files=0, complete=True))
            self.assertFalse(older["complete"])
            (root / (file + ".bin")).write_bytes(b"file")
            older = report.daily_archives(root)[1]
            self.assertTrue(older["complete"])
            self.assertEqual(older["files"], 4)
            self.assertNotIn("private.pdf", json.dumps(older))

    def test_unavailable_catalog_is_distinct_from_empty(self):
        with patch.object(report, "check_output", side_effect=OSError):
            self.assertIsNone(report.daily_archives())
        with patch.object(report, "check_output", return_value="[]"):
            self.assertEqual(report.daily_archives(), [])
