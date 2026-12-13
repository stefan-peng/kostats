import logging

from backend.app.dev import parse_output


def test_uvicorn_level_is_preserved_without_duplicate_prefix() -> None:
    assert parse_output("INFO     Server started", logging.ERROR) == (logging.INFO, "Server started")
    assert parse_output("WARNING  Reloading", logging.INFO) == (logging.WARNING, "Reloading")


def test_error_output_is_promoted() -> None:
    assert parse_output("Error: address in use", logging.INFO) == (logging.ERROR, "Error: address in use")
    assert parse_output("  traceback follows", logging.INFO) == (logging.ERROR, "  traceback follows")


def test_continuation_keeps_current_level() -> None:
    assert parse_output("    stack frame", logging.ERROR) == (logging.ERROR, "    stack frame")


def test_backend_port_reaches_frontend_proxy(monkeypatch, tmp_path) -> None:
    from backend.app import dev

    started = []
    monkeypatch.setattr(dev, "configure_logging", lambda: None)
    monkeypatch.setattr(dev, "require_command", lambda name: name)
    (tmp_path / "node_modules").mkdir()
    monkeypatch.setattr(dev, "FRONTEND", tmp_path)
    monkeypatch.setattr(dev.signal, "signal", lambda *args: None)
    monkeypatch.setattr(dev.ManagedProcess, "start", lambda process: started.append(process))
    monkeypatch.setattr("sys.argv", ["dev", "--backend-port", "8787", "--smoke-seconds", "0"])
    assert dev.main() == 0
    backend, frontend = started
    assert backend.command[-1] == "8787"
    assert frontend.environment["KOSTATS_BACKEND_PORT"] == "8787"
