class StudentCreationForbidden(Exception):
    pass


class StudentClassNotFound(Exception):
    pass


class ImportProblem(Exception):
    """File cannot be imported without corrections or another preview."""


class StudentPhoneTaken(Exception):
    """The phone number already belongs to an account."""


class StudentClassUnavailable(Exception):
    """The selected class cannot accept this student."""
