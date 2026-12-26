# Turkish Shisu-ko + Wordcel on macOS

Use Chrome, Python 3.11 or newer, Node.js 22 or newer and Rust 1.101 or newer.

The registered Turkish Chrome build uses Shisu-ko's local server for subtitle transcription and keeps Wordcel lookups and Anki mining tied to its subtitle sessions.

```bash
git clone --branch turkish-wordcel --single-branch https://github.com/namidanokisetsu/shisu-ko.git
git clone --branch experiment/rust-html-parity --recurse-submodules https://github.com/namidanokisetsu/wordcel.git
cd wordcel/experiments/wordcel-web
cargo build --release --locked --bin wordcel-lookup
install -d "$HOME/.shisu-ko"
install -m 755 target/release/wordcel-lookup "$HOME/.shisu-ko/wordcel-lookup"
```

Import the enhanced bilingual Turkdict ZIP from [Turkdict Releases](https://github.com/namidanokisetsu/turkdict/releases) in Wordcel's Turkish profile. Shisu-ko reads that profile's installed dictionaries. Its default directory is `~/Library/Application Support/org.Wordcel.Wordcel-Rust-Dev/dictionaries`. Set `SHISUKO_WORDCEL_DICTIONARIES` in the launcher if your Wordcel build uses a different directory. Restart the Shisu-ko server after importing a dictionary so the lookup worker reopens the library.

```bash
cd ../../../shisu-ko
bash server/setup.sh
npm ci
npm run build:chrome
```

Choose a multilingual Whisper model during setup. In Chrome, open `chrome://extensions`, enable Developer mode, and use **Load unpacked** for both `dist/chrome` and `local/Chrome subtitle controls`. Disable any duplicate Shisu-ko extension and copy the IDs of these two extensions.

```bash
SHISUKO_TURKISH_CHROME_ID=YOUR_SHISUKO_ID npm run build:chrome
~/.shisu-ko/venv/bin/python local/turkish-native-host.py --register-mac YOUR_SHISUKO_ID YOUR_COMPANION_ID
```

Reload **Shisu-ko** in Chrome. Click **Start server** in its popup and grant launcher permission. The same setup provides `~/.shisu-ko/Start Shisu-ko Turkish.command` for starting from Finder. Reload YouTube, then hover over a subtitle word for English glosses and click it to pin the full entry.

In a pinned lookup, use Wordcel's Replay shortcut (default **R**) or right-click text and choose **Read aloud**. The companion reads the Turkish profile's recording database, voice, volume and Replay shortcut. EMA uses the installed Wordcel app's resources. Set `SHISUKO_WORDCEL_RESOURCES` or `SHISUKO_WORDCEL_PROFILE` in the launcher if you installed the app elsewhere or use a custom Turkish profile.

To enable **Add to Anki**, open Anki with AnkiConnect and create `~/.shisu-ko/wordcel-anki.json`. Set `deck` and `model` to existing names in Anki. Map the note type's field names to `word`, `reading`, `sentence`, `glossary`, `english`, `selection`, `source`, `sentence_audio` and `picture` as applicable. The first field of your note type should map to `word` for duplicate detection.

```json
{"deck":"Turkish","model":"Basic","fields":{"Front":"word","Back":"glossary"}}
```
