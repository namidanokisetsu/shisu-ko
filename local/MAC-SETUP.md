# Turkish Shisu-ko + Wordcel on macOS

Use Chrome, Python 3.11 or newer, and Node.js 22 or newer. In Terminal, clone the two projects side by side. These commands pin Wordcel to the version used with this mod.

```bash
git clone --branch turkish-wordcel --single-branch https://github.com/namidanokisetsu/shisu-ko.git
git clone https://github.com/namidanokisetsu/wordcel.git
git -C wordcel checkout 9121dd511a437df1711bb066ec9056051a9540bd
python3 -m venv wordcel/.venv
wordcel/.venv/bin/python -m pip install -e ./wordcel
wordcel/.venv/bin/wordcel
```

In Wordcel, select the Turkish profile and import your Turkish dictionaries. For mining, configure the deck and fields in the profile and start Anki with AnkiConnect. Close Wordcel or open another Terminal in the same parent folder for the next steps.

```bash
cd shisu-ko
bash server/setup.sh
npm ci
npm run build:chrome
```

Choose a multilingual Whisper model during setup. In Chrome, open `chrome://extensions`, enable Developer mode, and use **Load unpacked** for both `dist/chrome` and `local/Chrome subtitle controls`. Disable any duplicate Shisu-ko extension. Copy the IDs for **Shisu-ko** and **Shisu-ko subtitle controls**.

From the Shisu-ko folder, use those IDs to enable the Mac launcher. Apple Silicon typically uses `large-v3-turbo`. For CPU, pass `--model small` to the registration command.

```bash
SHISUKO_TURKISH_CHROME_ID=YOUR_SHISUKO_ID npm run build:chrome
~/.shisu-ko/venv/bin/python local/turkish-native-host.py --register-mac YOUR_SHISUKO_ID YOUR_COMPANION_ID
```

Reload **Shisu-ko** on `chrome://extensions`. When the server is offline, click **Start server** in its popup and grant Chrome's launcher permission when prompted. The same setup provides `~/.shisu-ko/Start Shisu-ko Turkish.command` for starting from Finder.

Reload YouTube and hover over a Turkish subtitle word to check lookup.
