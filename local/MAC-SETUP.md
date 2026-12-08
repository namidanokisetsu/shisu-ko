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

Choose a multilingual Whisper model during setup. In Chrome, open `chrome://extensions`, enable Developer mode, and use **Load unpacked** for both `dist/chrome` and `local/Chrome subtitle controls`. Disable any duplicate Shisu-ko extension. Copy the ID shown specifically for **Shisu-ko subtitle controls**.

Stop any running Shisu-ko server. From the shisu-ko folder run the command below, replacing the ID and using the model downloaded during setup. Apple Silicon typically uses `large-v3-turbo`. For CPU, choose `small`.

```bash
bash local/start-mac.sh YOUR_COMPANION_ID --model large-v3-turbo
```

Keep Terminal open, reload the YouTube tab and hover over a Turkish subtitle word to check lookup. Use this launcher each session. The popup's Start server button launches the stock server on macOS.
