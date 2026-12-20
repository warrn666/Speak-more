# SpeakMore

SpeakMore is a dictation tool for Fedora KDE on Wayland that transcribes your speech, polishes the text and inserts it at your cursor.

[简体中文](README.md) · [Download RPMs](https://github.com/warrn666/Speak-more/releases) · [Contribute](CONTRIBUTING.md)

| Model providers · Light | Polishing styles · Dark |
| :---: | :---: |
| ![Settings showing separate transcription and polishing models and where audio and text go](docs/images/settings-light.png) | ![Settings showing four style presets for chat, formal writing, notes and technical writing](docs/images/settings-dark.png) |

## Highlights

- **Switch styles by scene.** Keep messages conversational or turn meeting notes into bullet points. Each scene pairs a polishing style with your choice of dictionaries.
- **Correct names and terms.** Fix a name or product spelling, select the corrected passage and press the correction hotkey. You decide which terms to add to your dictionary.
- **Choose your models.** Transcribe on your computer or in the cloud, pick a separate polishing model or connect a compatible service of your own.

## Install

On **Fedora KDE Wayland (x86_64)**, download the main `speakmore` package from [GitHub Releases](https://github.com/warrn666/Speak-more/releases). Put the RPMs from this release in an empty directory and run the following command there.

```sh
sudo dnf install ./speakmore-[0-9]*.x86_64.rpm
```

The main package supports cloud transcription. For the features below, download the optional RPM from the same release, matching both the version and release number of the main package. Install it with `sudo dnf install ./package-filename.rpm`.

| Optional package | What it does |
| --- | --- |
| `speakmore-local-asr` | Installs CPU and Vulkan libraries. Under model providers, select on-device transcription, download a model and save your settings. |
| `speakmore-follow-mode` | Installs udev rules for keyboards and uinput. **Any program running as the active seat user can read and simulate keystrokes. Turning off follow mode leaves these permissions in place.** Reconnect your keyboard or log in again, then enable follow mode in settings. |

## Quick start

1. Launch **SpeakMore** from the application menu. Confirm the global shortcuts when KDE asks and allow keyboard access through the Remote Desktop portal for text insertion. SpeakMore enables startup at login on first launch. You can turn it off in settings.
2. Enter your own API key in the setup wizard. Transcription and polishing both default to Alibaba Cloud Bailian. Choose the region that matches your key. One key covers both steps. To return to settings, use the system tray menu or run `speakmore settings`.
3. Focus a text field and press `Meta+H` to speak. The bar at the bottom of the screen shows your scene and audio level without taking focus. Press the hotkey again or click ✓ on the right to finish recording. SpeakMore uses the scene active at that moment. When the bar changes from “正在整理” (processing) to “已写好” (done), check the text at your cursor.

![Recording bar with cancel on the left, a waveform in the middle and confirm on the right](docs/images/recording.png)

**Cancel a dictation.** Click ✕ on the left while recording, or hold the initial hotkey press for at least 2 seconds and release it. Once processing begins, you can no longer cancel. By default, Esc stays with the focused application.

**Correct a term.** Select the entire corrected passage and press `Meta+Shift+H`. For each suggestion, choose “加入” (add), “记录” (save for review) or “忽略” (ignore). Adding updates the designated dictionary of the original scene. Saved suggestions appear under “待处理” for later review.

**Check your hotkeys.** The shortcuts above are suggestions for the KDE global shortcuts portal. Check the actual bindings in settings. You can assign shortcuts for cancelling dictation and cycling through scenes in KDE System Settings. Follow mode defaults to Right Alt for dictation and Right Alt+Space for correction. Hold Right Alt for 2 seconds while recording to cancel. Press `Esc+Backspace+Enter` together to exit follow mode in an emergency.

## Privacy and data

Open the model providers page in settings to see where your audio and text go.

- **Audio** goes to your chosen transcription provider. With on-device transcription, audio stays on your computer. Transcription models that support dictionaries may also receive standard spellings from your dictionaries.
- **Text** goes to your polishing provider along with style instructions and relevant dictionary terms, even after on-device transcription. When you request a correction, the polishing model used for that dictation compares the original result with your edited text.
- **Local storage.** SpeakMore saves API keys in the system keyring. It keeps the last 20 dictations, including failures, and saves failed recordings locally for retries. Usage data includes call counts, audio duration, token counts and wait times. It contains no dictated text.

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

After installing the RPM, run `speakmore` to start. Check the status with `speakmore status --json` and enter a key at the hidden prompt with `speakmore key bailian`. Run `speakmore help` for full usage.

<details>
<summary>Command reference</summary>

| Command | Purpose |
| --- | --- |
| `speakmore` or `speakmore start` | Start the background process or show its status if already running |
| `speakmore --desktop` | Start the systemd user service, as the application menu does |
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

**Hotkey not responding?** Run `speakmore status --json` to check the process and shortcuts. Check the actual bindings in settings and assign any missing shortcuts in KDE System Settings.

**No text at the cursor?** If SpeakMore reports that it copied the text, paste it manually. If transcription or polishing failed and the recording is still available, retry from recent dictations. A retry uses the current scene and model providers and copies the result to the clipboard.

**Missing after login?** Check the user service with `systemctl --user status speakmore.service` and read the current boot’s logs with `journalctl --user -u speakmore.service -b`.

## Development and contributions

See the [contributing guide](CONTRIBUTING.md) to report an issue or propose a change. The [development guide](docs/development.md) covers running from source, testing and building RPMs. Use the [Fedora desktop checklist](docs/host-checklist.md) to verify desktop integration.

## License and Acknowledgements

SpeakMore uses the [MIT license](LICENSE). Thanks to Zephyr Huang and the contributors to [zephyr4123/speakmore](https://github.com/zephyr4123/speakmore). This independent Fedora KDE fork started at upstream version 0.21.0 (commit `176d619`).
