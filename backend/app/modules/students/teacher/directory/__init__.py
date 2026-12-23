"""Public student directory queries for other business modules."""
from ..results.repository import StudentResultsRepository
from ..results.service import StudentResultsService
from .repository import StudentDirectoryRepository
from .service import StudentDirectoryService


def directory_rows(db, now):
    return StudentDirectoryRepository(db).directory(now)


def directory_service(db, assistant, attendance):
    return StudentDirectoryService(StudentDirectoryRepository(db, assistant), attendance,
                                   StudentResultsService(StudentResultsRepository(db)))
