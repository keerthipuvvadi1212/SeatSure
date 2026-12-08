import threading
from flask import Flask
from app.services.reservation_engine.expiration_engine import sweep_all_expired_holds

_sweeper_lock = threading.Lock()
_sweeper_started = False


def start_hold_sweeper(app: Flask) -> None:
    """Start a daemon background thread that periodically expires stale holds across all domains."""
    global _sweeper_started
    with _sweeper_lock:
        if _sweeper_started:
            return
        _sweeper_started = True

    interval = max(1, int(app.config.get("SWEEPER_INTERVAL_SECONDS", 10)))

    def _run_loop() -> None:
        stop_event = threading.Event()
        while not stop_event.wait(interval):
            try:
                with app.app_context():
                    sweep_all_expired_holds()
            except Exception as exc:  # pragma: no cover - defensive logging
                app.logger.warning("Hold sweeper iteration failed: %s", exc)

    thread = threading.Thread(target=_run_loop, name="seatsure-hold-sweeper", daemon=True)
    thread.start()
