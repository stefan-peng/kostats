from __future__ import annotations

import logging
import os
import socket
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from .logging import configure_logging, uvicorn_log_config
from .main import app


DIST = Path(os.environ.get("KOSTATS_FRONTEND_DIR", Path(__file__).resolve().parents[2] / "frontend" / "dist"))
logger = logging.getLogger(__name__)


def configure_static_files(target: FastAPI, dist: Path = DIST) -> None:
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(f"Frontend build output is missing: {dist / 'index.html'}. Run: uv run build-frontend")
    target.mount("/", StaticFiles(directory=dist, html=True), name="frontend")


def main() -> int:
    configure_logging()
    try:
        configure_static_files(app, DIST)
    except FileNotFoundError as exc:
        logger.error("%s", exc)
        return 1
    try:
        port = int(os.environ.get("KOSTATS_PROD_PORT", "18745"))
        if not 1 <= port <= 65535:
            raise ValueError
    except ValueError:
        logger.error("KOSTATS_PROD_PORT must be an integer from 1 to 65535")
        return 1

    host = "127.0.0.1"
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        try:
            listener.bind((host, port))
            listener.listen(2048)
        except OSError as exc:
            logger.error(
                "Cannot listen on %s:%s (%s). Check for another server or a Windows port exclusion. "
                "If changing KOSTATS_PROD_PORT, update the Tailscale proxy too.",
                host, port, exc,
            )
            return 1
        config = uvicorn.Config(app, host=host, port=port, log_config=uvicorn_log_config())
        server = uvicorn.Server(config)
        logger.info("Listening at http://%s:%s", host, port)
        server.run(sockets=[listener])
        return 0 if server.started else 1


if __name__ == "__main__":
    raise SystemExit(main())
