# SpeakMore

SpeakMore transcribes your speech, polishes the text and writes it back to the window where you started dictating. It supports Fedora KDE on Wayland, with beta releases for macOS and Windows.

[简体中文](README.md) · [Install](#install) · [GitHub Releases](https://github.com/warrn666/Speak-more/releases) · [Contribute](CONTRIBUTING.md)

| Model providers · Light | Polishing styles · Dark |
| :---: | :---: |
| ![Settings showing separate transcription and polishing models and where audio and text go](docs/images/settings-light.png) | ![Settings showing four style presets for chat, formal writing, notes and technical writing](docs/images/settings-dark.png) |

## Highlights

- **Switch styles by scene.** Keep messages conversational or turn meeting notes into bullet points. Each scene pairs a polishing style with your choice of dictionaries.
- **Correct names and terms.** Fix a name or product spelling, select the corrected passage and press the correction hotkey. You decide which terms to add to your dictionary.
- **Choose your models.** Transcribe on your computer or in the cloud, pick a separate polishing model or connect a compatible service of your own.

## Install

### Fedora KDE Wayland (x86_64)

Download the main `speakmore` RPM from [GitHub Releases](https://github.com/warrn666/Speak-more/releases). Put the RPMs from this release in an empty directory and run the following command there.

```sh
sudo dnf install ./speakmore-[0-9]*.x86_64.rpm
```

To upgrade, download the new RPMs from GitHub Releases, put them in a new empty directory and run the same command.

Launch SpeakMore from the application menu. Confirm the global shortcuts when KDE asks and allow keyboard access through the Remote Desktop portal for text insertion. If the microphone is unavailable, check the input device and PipeWire service.

The main package supports cloud transcription. For the features below, download the optional RPM from the same release, matching both the version and release number of the main package. Install it with `sudo dnf install ./package-filename.rpm`.

| Optional package | What it does |
| --- | --- |
| `speakmore-local-asr` | Installs CPU and Vulkan libraries. Under model providers, select on-device transcription, download a model and save your settings. |
| `speakmore-follow-mode` | Installs udev rules for keyboards and uinput. **Any program running as the active seat user can read and simulate keystrokes. Turning off follow mode leaves these permissions in place.** Reconnect your keyboard or log in again, then enable follow mode in settings. |

### macOS 14 or later (Apple Silicon and Intel, beta)

1. Download `SpeakMore-0.1.1-universal.dmg` from [GitHub Releases](https://github.com/warrn666/Speak-more/releases), open it and drag SpeakMore into Applications.
2. The app is unsigned and has not been notarized. Once you trust the download, right-click SpeakMore and choose **Open** on first launch. If Gatekeeper still blocks it, use [Open Anyway](https://support.apple.com/guide/mac-help/mh40616/mac) under **System Settings → Privacy & Security**, or run `xattr -dr com.apple.quarantine /Applications/SpeakMore.app` in Terminal and try again.
3. Under **System Settings → Privacy & Security**, grant SpeakMore **Accessibility**, **Input Monitoring** and **Microphone** access for inserting text, listening for hotkeys and recording.

### Windows 10/11 (x64, beta)

1. Download and run `SpeakMore-0.1.1-x64-setup.exe` from [GitHub Releases](https://github.com/warrn666/Speak-more/releases). The installer is unsigned. If SmartScreen blocks it, verify the source before choosing **More info → Run anyway**.
2. Install for the current user and launch SpeakMore from Start. Allow desktop apps to access the microphone under **Settings → Privacy & security → Microphone** (**Settings → Privacy → Microphone** on Windows 10).

### What beta means

The macOS and Windows packages include Node.js and the on-device transcription runtime. The author has no Mac or Windows machine for hands-on testing. CI covers compilation, unit tests and helper protocol smoke tests. Packaging jobs also check startup and status after installation. Hotkeys, permissions, recording and text insertion still need testing on real desktops. If you run into trouble, ask your own agent to help fix it or [file an issue using the template](https://github.com/warrn666/Speak-more/issues/new?template=bug_report.yml). Remove keys and personal information before posting.

## Quick start

1. SpeakMore enables startup at login on first launch. You can disable it in settings. Reopen settings from the menu bar or system tray, or run `speakmore settings`.
2. **Recommended setup.** In the wizard, choose Alibaba Cloud Bailian with `qwen3-asr-flash` for transcription and `deepseek-v4.1-flash` for polishing. Select the region matching your API key. One key covers both steps. You can also choose separate providers or transcribe on your computer.
3. Focus a text field and press the dictation hotkey below to speak. The bar shows your scene and audio level without taking focus. Press the key again or click ✓ to finish recording. SpeakMore uses the scene active at that moment and inserts the result when processing finishes.

| Platform | Dictate | Correct |
| --- | --- | --- |
| Fedora KDE (portal suggestions) | `Meta+H` | `Meta+Shift+H` |
| Linux follow mode (defaults) | Right Alt | Right Alt+Space |
| macOS | Right Option | Right Option+Space |
| Windows | Right Alt | Right Alt+Space |

![Recording bar with cancel on the left, a waveform in the middle and confirm on the right](docs/images/recording.png)

**Window locking.** All three platforms enable window locking by default under Hotkeys. If you switch windows, SpeakMore returns to the original window to insert the result, then restores focus. The lock only tracks the window. The active field within it can still change. If the window closed or insertion failed, SpeakMore copies the result to the clipboard and notifies you. With locking disabled or unavailable, the text goes to the field that has focus at the end.

**Cancel a dictation.** Click ✕ while recording. With KDE portal shortcuts, you can also hold the initial hotkey press for at least 2 seconds and release it. On macOS, you can press Esc while recording. Once processing begins, you can no longer cancel.

**Correct a term.** Make your edit, select the complete text of just that dictation and press the correction hotkey. Check the spelling on the right of the arrow. If the selection is unavailable or unmatched, open “最近听写” (Recent) and choose “纠正” (Correct) on the original entry.

- **Add to dictionary** (“加入词典”) updates the original scene’s designated dictionary for future dictations. The original text stays unchanged.
- **Review later** (“稍后处理”) saves the pair in “待处理” (Pending). The overlay also does this after 12 seconds. Check the spellings and destination in Pending, then choose Add to dictionary to apply the correction.
- **Always ignore** (“以后忽略”) suppresses that pair. Restore individual pairs from the ignore list in Pending.

The Windows and Linux overlays still use the shorter labels “加入”, “记录” and “忽略”.

**Check your hotkeys.** Check the actual bindings in settings. You can assign shortcuts for cancelling dictation and cycling through scenes in KDE System Settings. **Follow mode is Linux-only.** macOS and Windows support single modifier keys natively. In follow mode, hold the dictation key for 2 seconds while recording to cancel. Press `Esc+Backspace+Enter` together to exit follow mode in an emergency.

## Privacy and data

Open the model providers page in settings to see where your audio and text go.

- **Audio** goes to your chosen transcription provider. With on-device transcription, audio stays on your computer. Transcription models that support dictionaries may also receive standard spellings from your dictionaries.
- **Text** goes to your polishing provider along with style instructions and relevant dictionary terms, even after on-device transcription. Corrections involving only punctuation or spacing, such as `Speak More → SpeakMore` or `C → C#`, are compared locally. Other edits send the original result and the entire edited selection to the polishing model used for that dictation. Keep unrelated text out of your selection.
- **Local storage.** SpeakMore saves API keys in the system keyring or Windows Credential Manager. It keeps the last 20 dictations, including failures, and saves failed recordings locally for retries. Usage data includes call counts, audio duration, token counts and wait times. It contains no dictated text.

## Sharing a dictionary with your team

In settings, open **专有词典** (Dictionaries) and select **Export JSON** beside a dictionary. Share the file with your team. Each file contains one dictionary with its standard spellings and commonly misheard forms. Hit data stays on your device.

Choose **Import** to download the JSON or CSV template. In Excel, put the standard spelling in the first column and one misheard form in each subsequent column. Single-column CSV and one term per line also work. Choose an existing dictionary or name a new one, select the file and preview the changes. Check the additions, deletions, changes and skipped rows before confirming. JSON entry numbers and CSV line numbers start at 1.

**Import replaces the entire destination.** Entries missing from the file are removed. Unchanged standard spellings keep their local hits. **Restore backup** returns entries and hits to their state before the last import, replacing any later edits. Enable a new dictionary in your scene.

```sh
speakmore dict export team.json --book Engineering
speakmore dict import team.json --new Engineering
speakmore dict import team.json --book Engineering --yes
```

The CLI defaults to the first dictionary. Omit the export path to print JSON. Import always shows a preview. Use `--yes` to skip confirmation in scripts.

## Creating a dictionary with AI

Use **Copy instructions for AI** in the import dialog or give your AI the following instructions. Review the JSON before importing it.

```text
Find proper names, product names and technical terms in this project’s source code and documentation that are easy to mishear during dictation. Deduplicate them using the project’s standard spelling, preserving case and punctuation. Output only JSON for one SpeakMore dictionary with format "speakmore-dictionary" and version 1. Each item in entries has a standard spelling in standard and an array of commonly misheard strings in misheard. Use an empty array when unsure. Include at most 5000 entries and 50 characters per spelling. Omit hit data, secrets and personal information. Example
{"format":"speakmore-dictionary","version":1,"entries":[{"standard":"SpeakMore","misheard":["Speak More","斯皮克莫"]},{"standard":"KDE","misheard":[]}]}
```

## Command line

Run `speakmore status --json` to check status. Use the command for your installation and substitute the same path for `speakmore` in the examples below.

- Fedora — `speakmore status --json`
- macOS — `/Applications/SpeakMore.app/Contents/MacOS/speakmore status --json`
- Windows (PowerShell) — `& "$env:LOCALAPPDATA\Programs\SpeakMore\speakmore.cmd" status --json`

Run `speakmore key bailian` to enter a key at the hidden prompt. Run `speakmore help` for full usage.

<details>
<summary>Command reference</summary>

| Command | Purpose |
| --- | --- |
| `speakmore` or `speakmore start` | Start the background process or show its status if already running |
| `speakmore --desktop` | Launch from the desktop entry, using a systemd user service on Linux |
| `speakmore stop` / `speakmore restart` | Stop or restart the process |
| `speakmore status [--json]` | Check the process, keys and helper capabilities |
| `speakmore settings` | Open settings in the default browser |
| `speakmore toggle` | Start or finish recording |
| `speakmore history [-n count] [--json]` | View up to 20 recent dictations, including failures, newest first |
| `speakmore usage [--json]` | View monthly and cumulative usage by provider and model |
| `speakmore dict [--json]` | List standard spellings in your dictionaries |
| `speakmore dict add <term>…` / `speakmore dict remove <term>…` | Add or remove terms |
| `speakmore dict export [<file>] [--book <name>]` | Export one dictionary as JSON |
| `speakmore dict import <file> [--book <name>] [--yes]` | Preview and replace from JSON, CSV or text. Use `--new <name>` to create a dictionary |
| `speakmore transcriber [<model>]` | List or select transcription models. Use `custom/<model> --url <url>` for a custom endpoint |
| `speakmore transcriber download <model>` / `speakmore transcriber cancel <model>` | Start or cancel a model download |
| `speakmore transcriber delete <model> [--yes]` | Delete an on-device model that is not in use |
| `speakmore transcriber check [<model>] [--url <url>]` | Check a transcription model |
| `speakmore polish [<provider>[/<model>]]` | List or select polishing models. Use `custom/<model> --url <url> [--params <JSON>]` for a custom endpoint |
| `speakmore polish check [<provider>[/<model>]]` | Check a polishing model. Custom endpoints accept the same options |
| `speakmore key [<provider>]` | Save or change a key. Defaults to the current polishing provider |
| `speakmore key --forget [<provider>]` | Delete a saved key |
| `speakmore config` | Show settings and paths |
| `speakmore config set <name> <value>` / `speakmore config unset <name>` | Change or reset a setting |
| `speakmore theme [name]` | List or select themes |
| `speakmore logs [-n lines] [-f]` | Read the log of a process started from the CLI. Use `-f` to follow it |
| `speakmore purge` | **Immediately clears data.** Attempts to delete keys, stops the process and removes the configuration and data directories. If warned, remove remaining keys manually from the keyring. |
| `speakmore help` / `speakmore --version` | Show help or version |

</details>

## FAQ

**Hotkey not responding?** Run `speakmore status --json` to check the process and shortcuts. Check the actual bindings in settings. Assign missing shortcuts in KDE System Settings or check Accessibility and Input Monitoring on macOS.

**No text at the cursor?** If SpeakMore reports that it copied the text, paste it manually. If transcription or polishing failed and the recording is still available, retry from recent dictations. A retry uses the current scene and model providers and copies the result to the clipboard.

**Missing after login?** Check startup at login in settings. On Fedora, check the user service with `systemctl --user status speakmore.service` and read the current boot’s logs with `journalctl --user -u speakmore.service -b`.

## Development and contributions

See the [contributing guide](CONTRIBUTING.md) to report an issue or propose a change. The [development guide](docs/development.md) covers running from source, testing and packaging on all three platforms. Use the [Fedora desktop checklist](docs/host-checklist.md) to verify desktop integration.

## License and Acknowledgements

SpeakMore uses the [MIT license](LICENSE). Thanks to Zephyr Huang and the contributors to [zephyr4123/speakmore](https://github.com/zephyr4123/speakmore). This independent fork started at upstream version 0.21.0 (commit `176d619`).
