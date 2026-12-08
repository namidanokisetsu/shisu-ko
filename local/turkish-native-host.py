"""Start the local Turkish Shisu-ko launcher from its Chrome popup."""

import os
from pathlib import Path
import subprocess
import sys


APP_DATA = Path.home() / ".shisu-ko"


def launch_turkish(_root, *, options=()):
    if options:
        return {"ok": False, "error": "The Turkish launcher uses its saved settings"}
    launcher = APP_DATA / "Start Shisu-ko Turkish.cmd"
    if not launcher.is_file():
        raise FileNotFoundError(launcher)
    log_path = APP_DATA / "turkish-launcher.log"
    argv = [os.environ["COMSPEC"], "/d", "/c", "call", launcher.name]
    flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
    with log_path.open("ab") as log:
        streams = {"cwd": APP_DATA, "stdin": subprocess.DEVNULL, "stdout": log, "stderr": subprocess.STDOUT}
        try:
            subprocess.Popen(argv, creationflags=flags | subprocess.CREATE_BREAKAWAY_FROM_JOB, **streams)
        except PermissionError:
            subprocess.Popen(argv, creationflags=flags, **streams)
    return {"ok": True, "started": True, "log": str(log_path)}


if __name__ == "__main__":
    sys.path.insert(0, str(APP_DATA / "app" / "server"))
    import native_host

    native_host.launch = launch_turkish
    raise SystemExit(native_host.main([]))
