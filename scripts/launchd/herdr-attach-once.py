#!/usr/bin/env python3
# herdr 서버는 클라이언트가 한 번 붙어야 복원한 칸을 띄운다(2026-11-03 실측). 재부팅 뒤 아무도 안 붙으면 세션이 안 돌아오므로,
# 칸 수보다 서버 자식 프로세스가 적으면 가짜 터미널로 잠깐 붙었다가 그 클라이언트만 끈다. LaunchAgent 가 1분마다 부른다.
import fcntl
import json
import os
import pty
import select
import signal
import struct
import subprocess
import sys
import termios
import time

HERDR = "/opt/homebrew/bin/herdr"


def needs_attach() -> bool:
    server = subprocess.run(["pgrep", "-f", f"^{HERDR} server$"], capture_output=True, text=True).stdout.split()
    if not server:
        return False
    listed = subprocess.run([HERDR, "pane", "list"], capture_output=True, text=True).stdout
    try:
        panes = len(json.loads(listed)["result"]["panes"])
    except (ValueError, KeyError):
        return False
    children = len(subprocess.run(["pgrep", "-P", server[0]], capture_output=True, text=True).stdout.split())
    return children < panes


def attach_briefly() -> None:
    pid, fd = pty.fork()
    if pid == 0:
        os.environ["TERM"] = "xterm-256color"
        os.execv(HERDR, ["herdr"])
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 50, 177, 0, 0))
    end = time.time() + 6
    while time.time() < end:
        ready, _, _ = select.select([fd], [], [], 0.5)
        if ready:
            try:
                os.read(fd, 65536)
            except OSError:
                break
    os.kill(pid, signal.SIGTERM)
    time.sleep(0.5)
    os.waitpid(pid, os.WNOHANG)


if __name__ == "__main__":
    if "--check" in sys.argv:
        print("attach" if needs_attach() else "ok")
    elif needs_attach():
        attach_briefly()
        print(time.strftime("%F %T"), "칸이 안 떠 있어 잠깐 붙음", flush=True)
