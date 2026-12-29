from backup_pull_only import SCRIPT, allowed

KEY = "a" * 64
BASE = f"python3 -B {SCRIPT} "


def test_accepts_only_the_backup_commands():
    assert allowed(BASE + "list")
    assert allowed(BASE + f"blocks {KEY} {KEY}")


def test_rejects_everything_else():
    for command in ("", "bash", "id", BASE + "capture", BASE + "list x", BASE + "blocks", BASE + "blocks ../x",
                    BASE + "blocks " + " ".join([KEY] * 65), BASE + "list; id", BASE + "list && id", BASE + "list\nid",
                    BASE + f"blocks {KEY}\n", f"python3 -c {SCRIPT} list", BASE + "'list"):
        ok = allowed(command)
        # Xuống dòng cuối bị shlex bỏ, lệnh còn lại vẫn đúng khuôn và không qua shell.
        assert ok is None or ok == ["python3", "-B", SCRIPT, "blocks", KEY]
