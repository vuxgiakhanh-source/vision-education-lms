from hashlib import sha256


def reminder_key(teacher_id, student_id, kind, episode):
    key = f"{teacher_id}:{student_id}:{kind}:{episode}"
    return f"coach:{kind}:" + sha256(key.encode()).hexdigest()[:24]


def active_episode(events):
    return episode_state(events)[0]


def episode_state(events):
    """Chronological (stable key, good outcome) pairs. A single reversal keeps the current state."""
    episode = None
    recovered = None
    previous = None
    for key, good in events:
        if good == previous:
            if good and episode is not None:
                recovered, episode = episode, None
            elif not good and episode is None:
                episode = str(key)
        previous = good
    return episode, recovered
