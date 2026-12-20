"""Choose ports for `just dev` / `just api` so parallel worktrees don't collide.

    python3 dev/ports.py 8080= 5173=5273   ->   "8080 5273"   (or a free port for each busy default)

Each argument is DEFAULT=EXPLICIT. An empty EXPLICIT means "the default if it's free, otherwise
any free port". A non-empty EXPLICIT is used as-is and must be free: someone who asked for a
port should get an error, not a surprise.
"""

import socket
import sys


def is_busy(port):
    # Connect catches listeners on either loopback; bind catches the macOS case where a
    # wildcard bind succeeds even though 127.0.0.1:port is taken (Vite listens there).
    for family, host in ((socket.AF_INET, "127.0.0.1"), (socket.AF_INET6, "::1")):
        with socket.socket(family, socket.SOCK_STREAM) as s:
            s.settimeout(0.2)
            try:
                if s.connect_ex((host, port)) == 0:
                    return True
            except OSError:
                pass
    for host in ("127.0.0.1", "0.0.0.0"):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind((host, port))
            except OSError:
                return True
    return False


def free_port(taken):
    while True:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        if port not in taken and not is_busy(port):
            return port


def pick(specs):
    """specs: [(default, explicit_or_None)] -> list of ports, in order."""
    chosen = []
    for default, explicit in specs:
        if explicit is not None:
            if explicit in chosen or is_busy(explicit):
                raise SystemExit(f"port {explicit} is already in use; pick another or omit it")
            chosen.append(explicit)
        elif default not in chosen and not is_busy(default):
            chosen.append(default)
        else:
            chosen.append(free_port(chosen))
    return chosen


def main(args):
    specs = []
    for arg in args:
        default, _, explicit = arg.partition("=")
        specs.append((int(default), int(explicit) if explicit else None))
    print(" ".join(str(p) for p in pick(specs)))


if __name__ == "__main__":
    main(sys.argv[1:])
