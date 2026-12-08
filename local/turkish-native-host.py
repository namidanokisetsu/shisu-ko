"""Start the local Turkish Shisu-ko launcher from its Chrome popup."""

from argparse import ArgumentParser
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys


APP_DATA = Path.home() / ".shisu-ko"
MAC_LAUNCHER = APP_DATA / "Start Shisu-ko Turkish.command"


def launch_turkish(_root, *, options=()):
    if options:
        return {"ok": False, "error": "The Turkish launcher uses its saved settings"}
    launcher = MAC_LAUNCHER if sys.platform == "darwin" else APP_DATA / "Start Shisu-ko Turkish.cmd"
    if not launcher.is_file():
        raise FileNotFoundError(launcher)
    log_path = APP_DATA / "turkish-launcher.log"
    with log_path.open("ab") as log:
        streams = {"cwd": APP_DATA, "stdin": subprocess.DEVNULL, "stdout": log, "stderr": subprocess.STDOUT}
        if sys.platform == "darwin":
            subprocess.Popen(["/bin/zsh", str(launcher)], start_new_session=True, **streams)
        else:
            argv = [os.environ["COMSPEC"], "/d", "/c", "call", launcher.name]
            flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
            try:
                subprocess.Popen(argv, creationflags=flags | subprocess.CREATE_BREAKAWAY_FROM_JOB, **streams)
            except PermissionError:
                subprocess.Popen(argv, creationflags=flags, **streams)
    return {"ok": True, "started": True, "log": str(log_path)}


def register_mac(argv):
    parser = ArgumentParser(description="Register the Turkish launcher for unpacked Chrome on macOS")
    parser.add_argument("chrome_id", help="Shisu-ko extension ID")
    parser.add_argument("companion_id", help="Shisu-ko subtitle controls extension ID")
    parser.add_argument("--model")
    options = parser.parse_args(argv)
    if sys.platform != "darwin":
        parser.error("this registration command requires macOS")
    for identity in (options.chrome_id, options.companion_id):
        if not re.fullmatch(r"[a-p]{32}", identity):
            parser.error("expected a 32-letter Chrome extension ID")
    APP_DATA.mkdir(parents=True, exist_ok=True)
    if not MAC_LAUNCHER.exists() or options.model:
        model = options.model or "large-v3-turbo"
        start = Path(__file__).with_name("start-mac.sh").resolve()
        command = shlex.join(["/bin/bash", str(start), options.companion_id, "--model", model])
        MAC_LAUNCHER.write_text(
            '#!/bin/zsh\nexport PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"\n'
            f"exec {command}\n", encoding="utf-8"
        )
        MAC_LAUNCHER.chmod(0o700)

    wrapper = APP_DATA / "turkish-native-host.sh"
    wrapper.write_text("#!/bin/sh\nexec " + shlex.join(
        [sys.executable, str(Path(__file__).resolve())]
    ) + "\n", encoding="utf-8")
    wrapper.chmod(0o700)
    manifests = Path.home() / "Library/Application Support/Google/Chrome/NativeMessagingHosts"
    manifests.mkdir(parents=True, exist_ok=True)
    manifest = manifests / "shisuko_turkish.json"
    manifest.write_text(json.dumps({
        "name": "shisuko_turkish",
        "description": "Start the Turkish Shisu-ko server",
        "path": str(wrapper),
        "type": "stdio",
        "allowed_origins": [f"chrome-extension://{options.chrome_id}/"],
    }, indent=2) + "\n", encoding="utf-8")
    print(f"Registered {manifest}")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--register-mac"]:
        register_mac(sys.argv[2:])
    else:
        sys.path.insert(0, str(APP_DATA / "app" / "server"))
        import native_host

        native_host.launch = launch_turkish
        raise SystemExit(native_host.main([]))
