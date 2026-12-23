"""Merge staff knowledge paths into the shared document tree."""
import sqlalchemy as sa
from alembic import op

revision = "b61ef2c3a458"
down_revision = "9fc42a86de71"
branch_labels = None
depends_on = None


def merge_paths(documents, trees):
    nodes = list(documents)
    by_path = {(n["parent"], n["name"].strip().casefold()): n for n in nodes}
    ids = {n["id"] for n in nodes}
    mapping = {}
    for owner, source in trees:
        aliases = {}
        pending = list(source)
        while pending:
            later = []
            for node in pending:
                parent = node["parent"]
                if parent not in ("10", "11", "12") and parent not in aliases:
                    later.append(node)
                    continue
                parent = aliases.get(parent, parent)
                path = (parent, node["name"].strip().casefold())
                match = by_path.get(path)
                if match is None:
                    if node["id"] in ids:
                        raise ValueError("Conflicting folder ID across different paths")
                    match = dict(node, parent=parent)
                    nodes.append(match)
                    by_path[path] = match
                    ids.add(node["id"])
                elif match["kind"] != node["kind"]:
                    raise ValueError("Conflicting folder and exercise type at the same path")
                aliases[node["id"]] = match["id"]
            if len(later) == len(pending):
                raise ValueError("Cycle or missing parent in knowledge tree")
            pending = later
        mapping[owner] = aliases
    if len(nodes) > 2000:
        raise ValueError("Merged knowledge tree exceeds the editor limit")
    return nodes, mapping


def upgrade():
    db = op.get_bind()
    meta = sa.MetaData()
    shared = sa.Table("document_folder_tree", meta, autoload_with=db)
    private = sa.Table("teacher_folder_trees", meta, autoload_with=db)
    papers = sa.Table("exam_papers", meta, autoload_with=db)
    row = db.execute(sa.select(shared).with_for_update()).first()
    trees = db.execute(sa.select(private).where(private.c.scope == "questions")
                       .order_by(private.c.teacher_id).with_for_update()).all()
    if not trees:
        return
    nodes, aliases = merge_paths(row.nodes if row else [], [(t.teacher_id, t.nodes) for t in trees])
    version = max([row.version if row else 0, *(t.version for t in trees)]) + 1
    if row:
        db.execute(shared.update().where(shared.c.id == 1).values(nodes=nodes, version=version))
    else:
        db.execute(shared.insert().values(id=1, nodes=nodes, assignments={}, version=version))
    for tree in trees:
        lookup = aliases[tree.teacher_id]
        assignments = {key: lookup.get(value, value) for key, value in tree.assignments.items()}
        db.execute(private.update().where(private.c.teacher_id == tree.teacher_id, private.c.scope == "questions")
                   .values(nodes=[], assignments=assignments, version=version))
    query = sa.select(papers.c.id, papers.c.created_by, papers.c.question_classification).where(
        papers.c.question_classification.is_not(None))
    for paper in db.execute(query):
        tags = paper.question_classification
        changed = False
        for item in (tags or {}).values():
            lookup = aliases.get(item.get("teacher_id", paper.created_by), {})
            for key in ("chapter_id", "knowledge_id", "type_id"):
                value = item.get(key)
                if value in lookup and lookup[value] != value:
                    item[key] = lookup[value]
                    changed = True
        if changed:
            db.execute(papers.update().where(papers.c.id == paper.id).values(question_classification=tags))


def downgrade():
    raise RuntimeError("Shared paths cannot be split reliably. Restore the pre-merge backup.")
