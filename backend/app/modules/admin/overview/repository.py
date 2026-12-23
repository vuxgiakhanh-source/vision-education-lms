from collections import Counter
from datetime import timedelta

from sqlalchemy import func, select

from app.core.clock import center_local_now, to_center_iso
from app.models.admin import Activity, MetricSample
from app.models.exam import Exam
from app.models.exam_attempt import ExamAttempt
from app.models.practice import PracticeAttempt, PracticeRandomSet
from app.models.user import FORMER_STUDENT, User

from ..monitor.repository import warnings
from app.core.activity import online


def activity(db, start, end):
    users, views, materials = db.execute(select(func.count(func.distinct(Activity.uid)), func.sum(Activity.views),
        func.sum(Activity.materials)).where(Activity.day >= start.date(), Activity.day < end.date())).one()
    attempts = sum(db.scalar(select(func.count()).select_from(model).where(
        model.started_at >= start, model.started_at < end)) for model in (ExamAttempt, PracticeAttempt, PracticeRandomSet))
    return [users, views or 0, attempts, materials or 0]


def roles(db, start, end):
    rows = db.execute(select(User.role, func.count(func.distinct(Activity.uid)))
                      .join(User, User.id == Activity.uid)
                      .where(Activity.day >= start.date(), Activity.day < end.date()).group_by(User.role))
    return {role.value: count for role, count in rows}


def active_areas(db, now):
    active = online(db, now)
    for model, area in ((PracticeAttempt, "practice"), (ExamAttempt, "exams")):
        q = select(model.student_id).where(model.status == "in_progress", model.deadline_at >= now)
        if model is ExamAttempt:
            q = q.where(model.last_seen_at >= now - timedelta(seconds=60))
        for uid in db.scalars(q):
            if uid in active:
                active[uid] = area
    # A visit to an exam list is not an attempt.
    return active


def presence(db, now):
    active = active_areas(db, now)
    groups = Counter(active.values())
    by_role = Counter(role.value for role in db.scalars(select(User.role).where(User.id.in_(active.keys()))))
    return dict(at=to_center_iso(now), online=len(active), groups=groups, by_role=by_role)


def overview(service, days, chart_days):
    config, _, _ = service.access()
    db = service.db
    now = center_local_now()
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    end = today + timedelta(days=1)
    start = end - timedelta(days=days)
    directory = service.repo.directory(now)
    current = presence(db, now)
    count = current["online"]
    records = select(MetricSample.online, MetricSample.at).where(MetricSample.source.like("api-%"))
    def peak(q):
        best = db.execute(q.order_by(MetricSample.online.desc(), MetricSample.at.desc()).limit(1)).first()
        return [best.online, to_center_iso(best.at)] if best and best.online >= count else [count, to_center_iso(now)]
    fmt = "%H:%M" if chart_days == 1 else "%d/%m"
    at = MetricSample.at
    # Keep one maximum per five minutes today or per calendar day on wider ranges.
    if chart_days == 1:
        minute = (func.strftime("%M", at) if db.get_bind().dialect.name == "sqlite" else func.minute(at))
        bucket = (func.hour(at) if db.get_bind().dialect.name != "sqlite" else func.strftime("%H", at),
                  func.floor(minute / 5))
    else:
        bucket = (func.date(at),)
    query = select(func.min(at), func.max(MetricSample.online)).where(
        MetricSample.source.like("api-%"), at >= end - timedelta(days=chart_days),
        at <= now).group_by(*bucket).order_by(func.min(at))
    points = []
    for stamp, value in db.execute(query):
        if chart_days == 1:
            stamp = stamp.replace(minute=stamp.minute // 5 * 5)
        points.append([stamp.strftime(fmt), value])
    label = (now.replace(minute=now.minute // 5 * 5) if chart_days == 1 else now).strftime(fmt)
    if points and points[-1][0] == label:
        points[-1][1] = max(points[-1][1], count)
    else:
        points.append([label, count])
    return dict(**current, total=db.scalar(select(func.count(User.id)).where(~User.phone_number.startswith(FORMER_STUDENT))),
                active_roles=roles(db, start, end),
                previous_roles=roles(db, start - timedelta(days=days), start),
                students=len(directory), studying=sum(bool(x["classroom"] and not x["withdrawn_at"]) for x in directory.values()),
                rooms=db.scalar(select(func.count(Exam.id)).where(
                    Exam.status == "published", Exam.opens_at <= now, Exam.closes_at > now)),
                today=peak(records.where(MetricSample.at >= today)), peak=peak(records), points=points,
                activity=activity(db, start, end), previous=activity(db, start - timedelta(days=days), start),
                alerts=warnings(db, config, now) if service.root else None)
