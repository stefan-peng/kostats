"""Windowless Task Scheduler entry point."""
import os
import sys


def main() -> int:
    # pythonw has no console streams. Persistent diagnostics still run.
    with open(os.devnull, "w") as sink:
        sys.stdout = sys.stderr = sink
        os.environ["KOSTATS_PROD_PORT"] = sys.argv[1]
        os.environ["KOSTATS_SERVE_ORIGIN"] = sys.argv[2] if len(sys.argv) > 2 else ""
        from .prod import main as serve

        return serve()


if __name__ == "__main__":
    raise SystemExit(main())
