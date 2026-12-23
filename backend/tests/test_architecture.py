"""Keep the LMS dependency boundaries checkable in the normal pytest run."""
import ast
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
MODULES = BACKEND / "app/modules"


def imports(path):
    tree = ast.parse(path.read_text(encoding="utf-8-sig"), filename=str(path))
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            yield from (alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            yield node.module


def test_services_and_repositories_do_not_depend_on_http():
    for name in ("service.py", "repository.py"):
        for path in MODULES.rglob(name):
            for module in imports(path):
                assert module.split(".")[0] not in {"fastapi", "starlette"}, (path, module)


def test_exam_domain_does_not_access_storage():
    for path in (MODULES / "exams/domain").rglob("*.py"):
        for module in imports(path):
            assert not module.startswith(("app.database", "app.models", "sqlalchemy")), (path, module)
            assert module.split(".")[-1] != "repository", (path, module)


def test_shared_fixtures_do_not_require_importing_another_test():
    for path in (BACKEND / "tests").rglob("*.py"):
        for module in imports(path):
            assert not module.split(".")[-1].startswith("test_"), (path, module)


def test_shared_queries_use_public_interfaces():
    app = BACKEND / "app"
    for path in app.rglob("*.py"):
        if path.is_relative_to(MODULES / "admin"):
            continue
        for module in imports(path):
            assert module not in {"app.modules.admin.repository", "app.modules.admin.schemas"}, path
    for area in ("admin", "notifications", "dashboard"):
        for path in (MODULES / area).rglob("*.py"):
            for module in imports(path):
                assert module not in {
                    "app.modules.students.teacher.directory.repository",
                    "app.modules.students.teacher.directory.service",
                }, path
