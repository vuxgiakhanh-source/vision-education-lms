class EmptyNewPasswordException(Exception):
    pass
class PasswordUnchangedException(Exception):
    pass
class IncorrectCurrentPasswordError(Exception):
    pass


class UserNotFoundException(Exception):
    pass

class UserLockedException(Exception):
    pass
class LoginVersionChanged(Exception):
    """The account login changed while this request was in progress."""
