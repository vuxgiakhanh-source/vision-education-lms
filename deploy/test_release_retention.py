import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

if __package__:
    from . import release_retention as r
else:
    import release_retention as r


def entry(role, version):
    kind = "web" if role == "web" else "api"
    return (f"{version*10+r.ROLES.index(role):064x}", f"localhost/vlms-live-{kind}:rt{version}",
            "running", f"{version*10+r.ROLES.index(kind):064x}")


def deploy(inv, version, roles):
    for role in roles:
        name = r.PREFIX + role
        cid, tag, _, image = inv[name]
        inv[name + f"-pre-rt{version}"] = (cid, tag, "exited", image)
        inv[name] = entry(role, version)


class Retention(unittest.TestCase):
    def test_inventory_includes_infra_without_image(self):
        with patch.object(r, "run", return_value="qa-infra|abc||running|\napp|def|img|exited|123"):
            inv = r.inventory()
        self.assertEqual(inv["qa-infra"], ("abc", "", "running", ""))
        self.assertEqual(inv["app"], ("def", "img", "exited", "123"))

    def setUp(self):
        self.inv = {r.PREFIX + role: entry(role, 49) for role in r.ROLES}
        for name in ("db", "nginx"):
            self.inv[r.PREFIX + name] = (name, name, "running", name)
        deploy(self.inv, 50, r.ROLES)
        deploy(self.inv, 51, ["web"])
        deploy(self.inv, 52, ["api", "web"])
        self.h = r.seed(self.inv)

    def test_partial_and_retry(self):
        self.assertEqual(r.plan(self.h, self.inv), ([], {}))
        deploy(self.inv, 53, ["web"])
        self.h.append(r.snapshot(self.inv))
        ids, tags = r.plan(self.h, self.inv)
        self.assertEqual(len(ids), 3)
        self.assertEqual(set(tags), {entry(role, 49)[1] for role in r.ROLES})
        del self.inv["vlms-live-web-pre-rt50"]
        self.assertEqual(len(r.plan(self.h, self.inv)[0]), 2)
        deploy(self.inv, 54, ["web"])
        self.h.append(r.snapshot(self.inv))
        ids, tags = r.plan(self.h[1:], self.inv)
        self.assertEqual(ids, [entry("web", 50)[0]])
        self.assertNotIn(entry("api", 50)[1], tags)

    def test_missing_rollback(self):
        del self.inv["vlms-live-api-pre-rt52"]
        with self.assertRaises(KeyError):
            r.plan(self.h, self.inv)

    @unittest.skipUnless(r.shutil.rmtree.avoids_symlink_attacks, "Linux")
    def test_build_paths(self):
        deploy(self.inv, 53, ["web"])
        self.h.append(r.snapshot(self.inv))
        with tempfile.TemporaryDirectory() as tmp, patch.object(r, "run", return_value="") as inspect:
            root = Path(tmp)
            build = root / "rt49" / "frontend"
            build.mkdir(parents=True)
            (root / "rt49" / "production-backup-path").touch()
            (root / "rt50.tgz").touch()
            self.assertEqual([build], r.expired_builds(self.h, self.inv, root))
            inspect.return_value = str(build / "uploads")
            with self.assertRaises(RuntimeError):
                r.expired_builds(self.h, self.inv, root)
            inspect.return_value = ""
            (root / "rt49" / "backend").symlink_to(root)
            with self.assertRaises(RuntimeError):
                r.expired_builds(self.h, self.inv, root)

    def test_running_old(self):
        deploy(self.inv, 53, ["web"])
        self.inv["vlms-live-web-pre-rt50"] = entry("web", 49)
        with self.assertRaises(RuntimeError):
            r.plan(self.h + [r.snapshot(self.inv)], self.inv)

    def test_failed_health(self):
        with patch.object(r, "inventory", return_value=self.inv), patch.object(r, "STATE") as state, \
                patch.object(r, "healthy", side_effect=RuntimeError), patch.object(r, "save") as save:
            state.exists.return_value = False
            with self.assertRaises(RuntimeError):
                r.check(True, True)
            save.assert_not_called()
