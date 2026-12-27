// 英文：默认的语言，也是别的语言缺了哪句时的退路。别的语言照着这一份的结构写，名字和参数一一对上。
// {名字} 是参数；{ one, other } 是按 count 分单复数（Intl.PluralRules 的分法）。
// 给人看的一句话句尾不带标点（它常要接在别的话后面），整句的说明才带。

export default {
  common: {
    sentence: "{text}.",
  },

  units: {
    seconds: "{value}s",
    minutesSeconds: "{minutes}m {seconds}s",
    minutes: "{minutes} min",
    hoursMinutes: "{hours} hr {minutes} min",
  },

  periods: {
    month: "This month",
    total: "All time",
  },

  // Key names, short names inside a combination, and keycaps (codes from src/hotkeys/keys.mjs). Letters, digits, F keys and
  // punctuation read the same in every language: their text is in the key table and named builds the name.
  keys: {
    named: "{label}",
    ControlLeft: { name: "Left Control", short: "Left Control", keycap: "Left ⌃" },
    ControlRight: { name: "Right Control", short: "Right Control", keycap: "Right ⌃" },
    ShiftLeft: { name: "Left Shift", short: "Left Shift", keycap: "Left ⇧" },
    ShiftRight: { name: "Right Shift", short: "Right Shift", keycap: "Right ⇧" },
    AltLeft: { name: "Left Option", short: "Left Option", keycap: "Left ⌥" },
    AltRight: { name: "Right Option", short: "Right Option", keycap: "Right ⌥" },
    MetaLeft: { name: "Left Command", short: "Left Command", keycap: "Left ⌘" },
    MetaRight: { name: "Right Command", short: "Right Command", keycap: "Right ⌘" },
    Fn: { name: "Globe (fn)", short: "fn", keycap: "fn" },
    ContextMenu: { name: "Menu key", short: "Menu", keycap: "Menu" },
    Space: { name: "Space", short: "Space", keycap: "Space" },
    Escape: { name: "esc", short: "esc", keycap: "esc" },
    Enter: { name: "Return", short: "Return", keycap: "↩" },
    Tab: { name: "Tab", short: "Tab", keycap: "⇥" },
    Backspace: { name: "Delete", short: "Delete", keycap: "⌫" },
    Delete: { name: "Forward Delete", short: "Forward Delete", keycap: "⌦" },
    Insert: { name: "Insert", short: "Insert", keycap: "Insert" },
    Home: { name: "Home", short: "Home", keycap: "Home" },
    End: { name: "End", short: "End", keycap: "End" },
    PageUp: { name: "Page Up", short: "Page Up", keycap: "Page Up" },
    PageDown: { name: "Page Down", short: "Page Down", keycap: "Page Down" },
    ArrowUp: { name: "Up Arrow", short: "Up", keycap: "↑" },
    ArrowDown: { name: "Down Arrow", short: "Down", keycap: "↓" },
    ArrowLeft: { name: "Left Arrow", short: "Left", keycap: "←" },
    ArrowRight: { name: "Right Arrow", short: "Right", keycap: "→" },
    CapsLock: { name: "Caps Lock", short: "Caps Lock", keycap: "⇪" },
    NumLock: { name: "Num Lock", short: "Num Lock", keycap: "Num Lock" },
    ScrollLock: { name: "Scroll Lock", short: "Scroll Lock", keycap: "Scroll Lock" },
    Pause: { name: "Pause", short: "Pause", keycap: "Pause" },
    PrintScreen: { name: "Print Screen", short: "Print Screen", keycap: "PrtSc" },
  },

  winKeys: {
    AltLeft: { name: "Left Alt", short: "Left Alt", keycap: "Left Alt" },
    AltRight: { name: "Right Alt", short: "Right Alt", keycap: "Right Alt" },
    MetaLeft: { name: "Left Win", short: "Left Win", keycap: "Left Win" },
    MetaRight: { name: "Right Win", short: "Right Win", keycap: "Right Win" },
  },

  chord: {
    named: "{first}+{second}",
    // Mac menus put no plus sign between keys; our keycaps carry Left/Right, so a space keeps them readable
    text: "{first} {second}",
    empty: "No keys",
    unknown: "Unknown key {code}",
    tooMany: "Two keys at most",
    twice: "{key} is listed twice",
    blocked: "{key} can't be part of a shortcut",
    typingAlone: "{key} needs a modifier: on its own it types",
    shiftAlone: "Shift on its own can't be a shortcut: input methods use it to switch languages",
    twoPlain: "One of the two keys has to be a modifier",
    escapeCombo: "esc can't be combined with other keys",
    shiftTyping: "Shift with a typing key types capitals or symbols; pick another modifier",
  },

  dictation: {
    startTimeout: "The microphone took too long to start.",
    stopTimeout: "The recording took too long to finish.",
    retrySaved: "Dictation failed. The recording was saved. Retry it in Recent dictations.",
    retrying: "This dictation is already being retried.",
    tooLong: "The recording is too long.",
    switched: "Switched to {name}",
  },
  correction: {
    question: "Use this spelling next time?",
    destination: "Dictionary · {name}",
    add: "Add to dictionary",
    later: "Review later",
    ignore: "Always ignore",
    countdown: "Pending in {seconds}s. No automatic dictionary changes.",
    openPending: "View pending",
    openRecent: "Correct in Recent",
    timedOut: "Saved for review automatically. Not added to the dictionary.",
    summary: "Added {add} · Pending {record} · Ignored {ignore}",
    added: "Added to “{name}” for future dictations.",
    noDictionary: "The destination dictionary could not be found.",
    unavailable: "This dictation is no longer available.",
    unchanged: "The text is unchanged. Nothing to record.",
    punctuation: "Only punctuation or spacing changed. Nothing to record.",
    noModel: "The polishing model for this dictation could not be found.",
    addressChanged: "The custom service address has changed. Restore the original address first.",
    incomplete: "The model response was incomplete. No corrections to record.",
    none: "No name or term corrections found.",
    previouslyIgnored: "These spellings were ignored. Restore them in Pending.",
    alreadyPending: "Already pending review. Not yet in the dictionary.",
    alreadyAdded: "These spellings are already in “{name}”.",
    checkPair: "Check the correction.",
    ignored: "Ignored. Restore this spelling in Pending.",
    recorded: "Saved for review. Not added to the dictionary.",
    invalid: "Invalid correction action.",
    handled: "This correction has already been handled.",
    different: "Enter two different spellings, each up to 50 characters.",
    recordFailed: "Some corrections could not be recorded. Try again.",
    select: "No selection received. Select the corrected text of one dictation.",
    noAccess: "Selection access unavailable. Check accessibility or open Recent.",
    readFailed: "Could not read the selection. Retry or open Recent.",
    noMatch: "No match in Recent. Select just one complete dictation.",
    pending: "Saved in Pending. Review in Settings to add to the dictionary.",
    failed: "Correction failed. Try again.",
    saveFailed: "The correction was not saved. Try again.",
  },
  autostart: {
    readFailed: "Could not read the launch at login setting.",
    launchAgent: "Could not change launch at login. Check the LaunchAgent.",
    windows: "Could not change launch at login. Check the Windows startup entry.",
    systemd: "Could not change launch at login. Check the systemd user service.",
  },
  clipboard: {
    copied: "Text copied. Paste it manually.",
    copyFailed: "Could not copy the text. Retrieve it from Recent Dictations.",
  },
  targetWindow: {
    copied: "Could not confirm delivery. Text copied. Paste it manually.",
    copyFailed: "Could not confirm delivery or copy the text. Retrieve it from Recent Dictations.",
    noKwin: "KWin scripting is unavailable. Dictation goes to the current window.",
    unsupported: "This helper cannot lock windows. Dictation goes to the current window.",
    label: "Lock the window where dictation starts",
  },
  follow: {
    rules_missing:
      "Keyboard permission rules are missing. After installing them, reconnect your keyboard or sign in again, then check again.",
    uinput_denied: "No read/write access to /dev/uinput. Sign in again.",
    no_uinput: "Cannot find /dev/uinput. Check the uinput kernel module.",
    keyboard_denied: "No read/write access to the keyboard. Reconnect it or sign in again.",
    waiting_release: "Release all keys to let SpeakMore take control.",
    no_keyboard: "Waiting for a keyboard.",
    grab_failed: "Cannot take control of the keyboard. Check whether another app is using it.",
    watchdog: "The keyboard process stopped responding. The keyboard has been released.",
    emergency: "Emergency exit. The keyboard has been released.",
    uinput_failed: "Cannot create a virtual keyboard.",
    input_failed: "Failed to read keyboard input. The keyboard has been released.",
    write_failed: "Failed to forward keystrokes. The keyboard has been released.",
    child_exit: "The keyboard process exited.",
    starting: "Taking control of the keyboard…",
    unavailable: "The helper does not support follow mode.",
    inactive: "The keyboard is not under SpeakMore control.",
    invalid_key: "Press a single modifier, F1 through F24, or the Menu key.",
    invalidSettings: "Invalid follow mode settings.",
  },
  followKeys: {
    ControlLeft: "Left Ctrl",
    ControlRight: "Right Ctrl",
    ShiftLeft: "Left Shift",
    ShiftRight: "Right Shift",
    AltLeft: "Left Alt",
    AltRight: "Right Alt",
    MetaLeft: "Left Meta",
    MetaRight: "Right Meta",
    ContextMenu: "Menu key",
  },
  customService: {
    transcriberAddress: "Enter the transcription service URL.",
    polishAddress: "Enter the polishing service URL.",
  },
  levels: {
    primary: "Primary selection",
  },
  portal: { unbound: "No shortcut assigned for {actions}. Open System Settings to assign one." },
  // What a shortcut can do (src/hotkeys/actions.mjs): one row per action in Settings, name on the left, chords on the right
  actions: {
    dictate: { name: "Dictate" },
    correct: { name: "Correct" },
    cancel: { name: "Cancel dictation" },
    switchScene: { name: "Switch scene" },
  },

  // The shortcut settings (src/hotkeys/settings.mjs)
  hotkeySetting: {
    describe: "Shortcut for {action}: any combination of up to two keys; see the README for how to write it",
    notList: 'must be one combination (AltRight, ControlRight+F9) or a list of them (["AltRight","ControlRight"])',
    problem: "{chord}: {reason}",
  },

  hotkeyRecord: {
    unknownKey: "Key not recognized",
  },

  // Found before handing the shortcuts to the helper, or reported back by it (src/hotkeys/bindings.mjs); listed under what's missing
  hotkeyProblem: {
    chord: "{action}'s {chord} doesn't work: {reason}",
    fallback: "{action} uses the default {chord} for now",
    registerFailed: "the system wouldn't register it; another app may be using it",
    invalid: "the helper doesn't recognize this combination",
  },

  // Why a combination can't be bound, or what to watch out for (src/hotkeys/validate.mjs)
  binding: {
    notAvailable: "{key} isn't available on this system",
    capturingSingle: "{action} takes a single key that isn't a modifier (an F key, the Menu key or esc)",
    escapeOnlyCapturing: "esc on its own is only for actions that work while you talk",
    macCommandTyping: "Command with a typing key is an app shortcut (copy, paste, save…)",
    macControlTyping:
      "Control with a typing key is a system or text-editing shortcut (switching input sources, moving the cursor…)",
    macFnTyping: "Globe with a letter, digit or symbol is a system shortcut",
    macFnFKey: "fn with an F key is just that F key; bind the F key on its own",
    macControlF: "Control with F1–F8 is a system keyboard-navigation shortcut",
    macCommandF: "Command with F1–F12 is a system shortcut (Command-F5 turns VoiceOver on and off)",
    macF11: "F11 is the system's Show Desktop",
    winMeta: "The Windows key and its combinations belong to Windows",
    winControlTyping: "Ctrl with a typing key is an app shortcut (copy, paste, save…)",
    winAltSpace: "Left Alt+Space opens the window menu",
    winAltEnter: "Left Alt+Enter adds a line break inside a spreadsheet cell",
    winCloses: "This closes the window",
    winShiftSwitch: "Ctrl+Shift and Alt+Shift switch input languages and keyboard layouts",
    winF12: "Windows reserves F12 on its own for debuggers",
    winShiftF10: "Shift+F10 opens the context menu",
    winLeftOnly:
      "Everyday shortcuts like Ctrl+C and Alt+Tab often start with left-hand modifiers. Use a right-hand modifier to avoid triggering this shortcut by accident.",
    leftOnly:
      "Everyday shortcuts start with left-hand modifiers (Command-C, Shift-Command-Z), so this would fire by accident all the time: use a right-hand modifier, or add fn",
    tooMany: "An action takes {count} combinations at most",
    repeated: "Listed twice",
    taken: "Already used by {action}",
    usesCapturingKey: "{key} is the key for {action}: while you talk, pressing it only cancels",
    capturingKeyUsed: "{key} is part of a {action} combination: an action that works only while you talk can't use it",
    fnSystem:
      "If the Globe key has another job in System Settings (switching input sources, emoji, dictation), that fires too; most external keyboards have no fn",
    // Said precisely when the helper can read the system setting (refineWarning in src/hotkeys/validate.mjs)
    fnSystemUse: "Pressing Globe also {use}; set it to “Do Nothing” in System Settings › Keyboard",
    fnUses: { inputSource: "changes the input source", emoji: "shows Emoji & Symbols", dictation: "starts Dictation" },
    macOptionTyping:
      "Option with a typing key normally types a special character (Option-Space is a non-breaking space); bound, it no longer will",
    macOptionEnter:
      "In spreadsheets Option-Return adds a line break inside a cell; bound, it takes the Option key on the other side",
    altGr: "Some keyboard layouts (German, French…) use Right Alt as AltGr for typing; pressing it fires this too",
    winAltLetter: "Alt with a letter normally opens an app's menu (Alt+F for File); bound, it no longer will",
    prefix: "It's part of {action}'s combination {chord}: pressing that one fires this first",
  },

  themes: {
    ink: { name: "Ink", describe: "Black and white. Shape and motion show the state; color only for errors" },
    cinnabar: { name: "Cinnabar", describe: "A warm red on the wave and the main buttons" },
    indigo: { name: "Indigo", describe: "Color shows the stage: green listening, indigo refining, amber trouble" },
  },

  providers: {
    openai: { name: "OpenAI" },
    siliconflow: { name: "SiliconFlow" },
    groq: { name: "Groq" },
    openrouter: { name: "OpenRouter" },
    deepseek: { name: "DeepSeek" },
    "custom-transcriber": { name: "Custom transcription" },
    custom: { name: "Custom polishing service" },
    bailian: { name: "Alibaba Cloud Bailian" },
  },

  language: {
    system: "System",
  },

  settings: {
    describe: {
      transcriber:
        "which model turns speech into text; on-device models need downloading first (speakmore transcriber download)",
      polish: "which provider and model refines the text, as provider/model; for a custom service write custom/<model>",
      bailianRegion: "Bailian region for transcription and polishing (beijing / singapore)",
      customTranscriberUrl: "Custom transcription service URL",
      customPolishUrl: "Custom polishing service URL (OpenAI-compatible), e.g. https://api.example.com/v1",
      customParams:
        'Extra request parameters for the custom service, as one JSON object, e.g. {"reasoning_effort": "minimal"}; sent with checks and refining alike. model, messages, and stream can\'t be set',
      modelSource:
        "Where on-device models download from: cn is the mirror in China (ModelScope), original is Hugging Face. If the chosen one stalls, the other is tried, picking up where the download stopped",
      acceleration:
        "Whether on-device models use the GPU: auto uses it when there is one and falls back to the CPU if it fails; cpu uses only the CPU (for GPU driver trouble, or to leave the GPU to other programs)",
      localModelMemory:
        "Whether the on-device speech-to-text model stays in memory: resident keeps it loaded; 1m, 5m, 10m, or 30m releases it after that much idle time and loads it again when you next speak (the first sentence after a long pause takes a second or two longer)",
      outputScript:
        "Whether dictated Chinese comes out simplified or traditional: English, numbers, and Cantonese-only characters stay as they are",
      theme: "Which theme the windows use",
      language: "Interface language; system follows your Mac",
    },
    unknown: "There's no setting called {name}. You can change: {names}",
    notText: "must be text",
    oneOf: "must be one of {choices}",
    invalid: "{where} is {value}: {reason}",
    whereEnv: "The {variable} env var",
    whereFile: "{name} in the settings file {file}",
    unreadable: "Can't read the settings file {file} ({reason}). Fix it, or delete it and set things again.",
    notObject:
      'The settings file {file} isn\'t a set of "name": value pairs. Fix it, or delete it and set things again.',
  },

  models: {
    empty: "is empty",
    unknownProvider: "unknown provider {name}; available: {providers}",
  },
  modes: {
    notDownloaded: "{model} isn't downloaded yet ({size}): download it first",
  },
  local: {
    modelDownloading: "The local model is still downloading ({percent}%); it'll work once it's done",
    modelLoading: "The local model is loading; give it a few seconds",
    modelFailed: "The local model couldn't be set up: {reason}",
    modelMissing: "The local model {model} isn't downloaded: run speakmore transcriber download {id}",
    undecodable: "Couldn't read the recording: {reason}",
    transcribeFailed: "On-device transcription failed: {reason}",
  },
  modelSources: {
    cn: "ModelScope",
    original: "Hugging Face",
  },
  accelerations: {
    auto: "Automatic",
    cpu: "CPU only",
  },
  localModelMemories: {
    resident: "Keep in memory",
    "1m": "Release after 1 min idle",
    "5m": "Release after 5 min idle",
    "10m": "Release after 10 min idle",
    "30m": "Release after 30 min idle",
  },
  outputScripts: {
    simplified: "Simplified",
    "traditional-hk": "Traditional (Hong Kong)",
    "traditional-tw": "Traditional (Taiwan)",
  },
  localModels: {
    unsupportedPlatform: "Local transcription is not supported on {platform}-{arch}.",
    missingRuntime: "The local transcription runtime @transcribe-cpp/{name} is missing. Reinstall {product}.",
    tags: {
      "apple-silicon": "suits Apple silicon",
      "windows-x64": "suits Windows",
      metal: "Metal-accelerated",
      vulkan: "GPU-accelerated (Vulkan)",
      cpu: "runs on CPU alone",
      "zh-en": "strong on mixed Chinese–English",
      fast: "fast",
      small: "small",
    },
    chips: {
      "apple-silicon": "Apple silicon",
      "intel-mac": "Intel Macs",
      "windows-x64": "Windows (x64)",
      "windows-arm64": "Windows (ARM)",
    },
    backends: { metal: "Metal", vulkan: "Vulkan", cpu: "CPU" },
    measured: "Measured on {chip} ({backend}): {score}/5 · {realtime}× real time · {memory} memory",
    figures: { score: "score", speed: "speed", memory: "memory" },
    measuredOn: "Measured on {chip} · {backend}",
    notMeasured: "Not yet measured on {chip}",
    unknownChip: "Not yet measured on this kind of machine",
    unknown: "There's no model called {id}",
    noSpace: "Not enough disk space: {model} needs {need} more, and only {free} is free",
    downloadFailed: "{model} didn't download: {reason}",
    inUse: "{model} is in use and can't be deleted: switch to another model first",
    checkNoSpeech: "Couldn't read the speech sample: {reason}",
    checkFailed: "{model} failed to transcribe: {reason}",
    checkEmpty: "{model} didn't transcribe a single word",
  },
  chat: {
    modelRequired: "{vendor} has no default model; write it as {vendor}/<model name>",
    badModelName: "model name {model} is invalid: only letters, digits, and . _ : / @ + - are allowed",
    urlEmpty: "the address is empty",
    urlNotHttp: "{url} isn't a web address; it should start with https:// or http://",
    urlCredentials: "don't put a username or password in the address; the key goes in separately",
    urlQuery: "the address can't contain ? or #",
    urlMissing: "no address set for the custom service",
    endpointNotFound:
      "{provider} has no chat API at this address (HTTP 404). Check the address is complete; most end in /v1",
    paramsNotJson:
      'the extra parameters aren\'t valid JSON: keys and strings need straight double quotes, e.g. {"reasoning_effort": "minimal"}',
    paramsNotObject: 'the extra parameters must be one JSON object in braces, e.g. {"reasoning_effort": "minimal"}',
    paramsReserved: "the extra parameters can't set {name}: SpeakMore sends {names} itself",
  },

  setup: {
    openSettings: "menu bar icon › Settings",
    missing: {
      key: "{provider} API key",
      check: "{provider} check",
      microphone: "recording",
      listen: "global shortcuts",
      helper: "key listener",
      localModel: "local model",
      localModelDownloading: "local model (downloading, {percent}%)",
    },
    blocker: {
      noKey: "No {provider} API key: {where}",
      checkFailed: "{provider} check failed: {problem}",
      keyRejected: "API key not working: {problem}",
      checking: "Checking the API key, one moment",
      noMicrophone: "Microphone unavailable. Check your microphone and PipeWire service.",
      noMicrophoneMac:
        "Microphone unavailable. Allow SpeakMore access in System Settings → Privacy & Security → Microphone.",
      noMicrophoneWindows:
        "Microphone unavailable. Allow desktop apps access in Settings → Privacy & security → Microphone.",
    },
    degraded: "Automatic paste unavailable. Paste manually from the clipboard.",
  },

  key: {
    empty: "No key entered",
    deleteFailed: "Could not delete the key from the system keychain",
    routeChanged: "The recognition mode just changed, so this key wasn't saved. Save it again",
    tooLong: "This key is too long ({length} characters). Looks like a copy mistake",
    whitespace: "This key has spaces or line breaks. Looks like extra text got copied",
    badCharacters: "This key has characters that don't belong. Looks like a copy mistake",
    unreadable: "The saved key can't be read anymore. Enter it again",
    unreadableFor: "The saved {provider} key can't be read anymore. Enter it again",
    notSaved: "The key works but wasn't saved ({reason})",
    keychainUnavailable: "The system keychain isn't available, so the key can't be stored safely",
    external: "Connected to a separately started server (SPEAKMORE_SERVER_URL); set the key there",
    externalModel: "Connected to a separately started server (SPEAKMORE_SERVER_URL); the model is chosen there",
    noKeyFor: "No {provider} key",
    noKeyForCli: "No {provider} key yet: run speakmore key {id}",
    unknownProvider: "Unknown model provider: {id}",
    noKeyService:
      "No {provider} API key yet: run speakmore key in a terminal, or open Settings from the SpeakMore menu bar icon",
    noKeyServiceFor:
      "No {provider} API key yet: run speakmore key {id} in a terminal, or open Settings from the SpeakMore menu bar icon",
    failedFor: "{provider} key failed: {reason}",
  },

  model: {
    timeout: "{provider} took too long to reply. Try again later",
    unreachable: "Can't reach {provider}. Check your network",
    keyInvalid: "This key is invalid. Check it was copied in full",
    unavailable: "{provider} is unavailable right now ({said}). Try again later",
    rejected: "{provider} rejected the request: {said}",
    noQuota: "This key's account is out of credit. Top up or use another key",
    forbidden: "This key lacks permission: {said}",
    notFound: "{provider} doesn't have this model, or this key can't use it: {said}",
    blocked: "{provider} didn't process this recording: {reason}",
    notActivated: "This model isn't activated on {provider}. Activate it in the console, then try again",
    unfinished: "{provider} didn't finish normally: {reason}",
  },

  audio: {
    undecodable: "Couldn't decode the recording ({type}): {reason}",
    empty: "Couldn't decode the recording ({type}): it has no audio",
  },

  voice: {
    noAudio: "No audio received",
  },

  delivery: {
    silent: "Didn't hear anything",
  },

  bar: {
    noHold: "No need to hold: press once to start, again to finish",
    noSignal: "The microphone isn't picking anything up: check the input device and mute",
  },

  tray: {
    settings: "Open Settings",
    quit: "Quit SpeakMore",
  },

  notes: {
    settingNotSaved: "Switched, but couldn't save {name} to settings ({reason}) · next launch goes back",
    envNextLaunch: "The {variable} env var takes priority · next launch still uses it",
  },

  vocabulary: {
    entryCount: { one: "{count} entry", other: "{count} entries" },
    missingBook: "Dictionary not found",
    invalidJson: "Invalid dictionary JSON format or version",
    transfer: {
      open: "Import",
      title: "Import dictionary",
      export: "Export JSON",
      restore: "Restore backup",
      restoreHint: "Replace all entries and hits with the last pre-import backup",
      restored: "Dictionary restored",
      imported: "Dictionary imported",
      csv: "CSV template",
      json: "JSON template",
      copy: "Copy instructions for AI",
      copied: "Instructions copied",
      copyError: "Allow clipboard access to copy the instructions",
      target: "Destination",
      create: "New dictionary",
      name: "Dictionary name",
      choose: "Choose file",
      cancel: "Cancel",
      preview: "Preview",
      replace: "Replace",
      confirm: "Create",
      backup: "Local backup before replacement · Unchanged spellings keep their hits",
      added: "Added",
      deleted: "Deleted",
      changed: "Changed",
      duplicates: "Duplicates",
      invalid: "Invalid",
      lines: "Skip lines",
      indices: "Skip entry numbers",
      failed: "Cannot read file",
      required: "Choose a file first",
      csvHeader: "Standard spelling,Misheard 1,Misheard 2",
      instructions:
        'Find proper names, product names and technical terms in this project’s source code and documentation that are easy to mishear during dictation. Deduplicate them using the project’s standard spelling, preserving case and punctuation. Output only JSON for one SpeakMore dictionary with format "speakmore-dictionary" and version 1. Each item in entries has a standard spelling in standard and an array of commonly misheard strings in misheard. Use an empty array when unsure. Include at most 5000 entries and 50 characters per spelling. Omit hit data, secrets and personal information. Example',
    },
    defaultBookHint: "If no dictionary is selected, saving will create “{name}” for corrections.",
    noTranscription:
      "The current transcription model doesn't accept a word list. Only relevant entries are sent for polishing.",
    relevance: {
      byAdded: "By date added",
      byHits: "By hits",
      sort: "Sort entries",
      always: "Always sent",
      relevant: "When relevant",
      status: "Delivery",
      hits: "Hits",
      lastHit: "Last hit",
      never: "Never",
      term: "Standard spelling",
      misheard: "Misheard as",
      local: "Hit data stays on this device",
      preview: "Inactive in this scene · Preview for this dictionary alone",
    },
    problems: {
      empty: "Enter a word",
      tooLong: "A word can have at most {max} characters",
    },
    duplicate: "“{term}” is already in the dictionary",
    full: "The dictionary is full ({max} words)",
    tooMany: "A dictionary holds up to {max} entries",
    invalidSort: "Invalid entry sort order",
    invalidName: "Enter a unique dictionary name",
    previewAgain: "File or dictionary changed. Preview again",
    noEntries: "No valid entries",
    noBackup: "No backup available",
    notFound: "“{term}” isn't in the dictionary",
    fileTooLarge: "The file is too large; the limit is {max} MB",
    unreadable: "Couldn't read the dictionary file {file}: {reason}",
    unwritable: "Couldn't save the dictionary file {file}: {reason}",
    importUnreadable: "Couldn't read {file}: {reason}",
    notText: "{file} isn't a text file",
    fileErrors: {
      ENOENT: "the file doesn't exist",
      EACCES: "permission denied",
      EPERM: "permission denied",
      EISDIR: "it's a folder",
    },
    malformed: 'The dictionary file {file} isn\'t in the expected format: {"terms": ["word", …]}',
  },

  // The SpeakMore running in this home (src/instance.mjs): what to say when it can't be stopped
  instance: {
    stuckNoPid:
      "SpeakMore is stuck and not answering, and its process can't be identified. Find the process running src/app/main.mjs in Activity Monitor and quit it.",
    cantStop: "Can't stop SpeakMore (PID {pid}). Quit it in Activity Monitor.",
  },

  paths: {
    invalidHome: "HOME must be an absolute path to locate the configuration and data folders.",
    socketTooLong: "Control socket path too long to safely contact the daemon. Current path is {socket}",
  },

  control: {
    notRunning: "SpeakMore isn't running",
    timeout: "SpeakMore didn't reply within {seconds} seconds (command {command})",
    unreadable: "Couldn't understand SpeakMore's reply (command {command})",
  },

  storage: {
    historyTooNew:
      "The history database is version {found}, newer than this program knows ({known}), so it won't touch it",
    historyTooOld:
      "The history database is version {found}, but this program expects {known}: start SpeakMore once, or update to the latest version",
  },

  cli: {
    help: `SpeakMore: press a hotkey, speak, and refined text is pasted into the current text box.

  speakmore                     Start (just shows status if already running). First run asks for an API key
  speakmore start               Same as above
  speakmore stop                Stop
  speakmore restart             Restart
  speakmore status [--json]     Status: running or not, key, helper capabilities, today's dictations in the last 20
  speakmore settings            Open settings in the default browser
  speakmore toggle              Start dictation or finish recording

  speakmore history [-n count] [--json]
                                What you said, grouped by day, newest first (latest {limit} by default)
  speakmore dict [--json]       The dictionary: names, products and terms you say often, spelled as written. Stored on this device only
  speakmore dict add|remove <word>…
                                Add or delete words, several at once (quote words with spaces)
  speakmore dict export [<file>] [--book <name>]
                                Export one dictionary as JSON (default: first dictionary, stdout)
  speakmore dict import <file> [--book <name> | --new <name>] [--yes]
                                Preview JSON, CSV or text and replace the first or named dictionary, or create a new one. --yes skips confirmation
  speakmore dict restore [--book <name>] [--yes]
                                Restore entries and hits from before the last import for the first or named dictionary. The backup can be used once. --yes skips confirmation
  speakmore usage [--json]      Usage, tokens and model response times
  speakmore transcriber [<model>]
                                List or switch transcription models
  speakmore transcriber custom/<model> --url <url>
                                Use a custom transcription service with its own URL
  speakmore transcriber download|cancel|delete <model> [--yes]
                                Download, stop downloading, or delete an on-device model (the one in use can't be deleted)
  speakmore transcriber check [<model>] [--url <url>]
                                Check a transcription model. Defaults to the selected one.
  speakmore polish [<provider>[/<model>] [--url <url>] [--params <JSON>]]
                                refining: list or switch the refining model ({polishers}). custom is any OpenAI-compatible service;
                                --params adds request parameters for it, e.g. '{"reasoning_effort": "minimal"}'
  speakmore polish check [<provider>[/<model>] [--url <url>] [--params <JSON>]]
                                Check the refining step works
  speakmore key [<provider>]    Replace a key for the selected polishing provider or a provider you specify
                                Use custom-transcriber for transcription and custom-polish for polishing.
  speakmore key --forget [<provider>]
                                Delete the saved key
  speakmore config              Settings: hotkey, model, theme, language, and where data and logs live
  speakmore config set <name> <value>
                                Change one directly, with no checks (the model commands above check first)
  speakmore config unset <name> Reset to the default
  speakmore theme               List themes and the one in use
  speakmore theme <name>        Switch theme ({themes}); applies right away, no restart
  speakmore logs [-n lines] [-f]
                                Show logs; -f keeps following
  speakmore purge               Stop SpeakMore and delete all user data and keychain keys

  speakmore help                This help
  speakmore --version           Version
`,
    nodeVersion: "SpeakMore needs Node 22.13 or newer (23.4 or newer on the 23 line); this is {version}.",
    unknownCommand: "There's no command called {name}.",
    seeHelp: "Run speakmore help to see all commands.",
    stuck: "It may be stuck. Run speakmore stop to force it to stop, then run speakmore to start it again.",
    badArgs: "Invalid arguments: {reason}",
    extraArgs: "Unexpected argument {args}. Usage: {usage}",
    positiveInteger: "{flag} needs a positive integer",
    starting: "Starting SpeakMore…",
    runRestart: "run speakmore restart",
    packagedRelaunch: "click the SpeakMore menu bar icon → Quit SpeakMore, then open SpeakMore.app again",
    syntax: {
      start: "speakmore start",
      stop: "speakmore stop",
      restart: "speakmore restart",
      toggle: "speakmore toggle",
      status: "speakmore status [--json]",
      history: "speakmore history [-n count] [--json]",
      usage: "speakmore usage [--json]",
      logs: "speakmore logs [-n lines] [-f]",
      purge: "speakmore purge",
      config: "Usage: speakmore config | speakmore config set <name> <value> | speakmore config unset <name>",
      theme: "Usage: speakmore theme | speakmore theme <name>",
      transcriber:
        "Usage: speakmore transcriber | speakmore transcriber <model> | speakmore transcriber custom/<model> --url <url> | speakmore transcriber download|cancel|delete <model> [--yes] | speakmore transcriber check [<model>] [--url <url>]",
      polish:
        "Usage: speakmore polish | speakmore polish <provider>[/<model>] [--url <url>] [--params <JSON>] | speakmore polish check [<provider>[/<model>] [--url <url>] [--params <JSON>]]",
    },

    lifecycle: {
      notRunning: "SpeakMore wasn't running.",
      stopped: "SpeakMore stopped.",
      killed: "SpeakMore was stuck and has been force-quit.",
      packagedRestart:
        "The running SpeakMore is SpeakMore.app in Applications. Restarting it from the command line would swap in a terminal-launched copy with separate permissions and keys.",
      howToRestart: "To restart it: {relaunch}.",
    },
    key: {
      prompt: "Paste the key and press Enter (input is hidden): ",
      need: "SpeakMore needs a {provider} API key: recordings are sent to {provider} to become text.",
      getOne: "Don't have one? Get one here: {url}",
      storage: "The system keychain stores your key.",
      skip: "Press Enter to skip for now.",
      legacyDaemon:
        "The running SpeakMore is an old version that doesn't know {provider} keys yet: {restart} first, then try again.",
      verifying: "Verifying…",
      saved: "Key saved and verified.",
      rejected: "This key didn't pass: {problem}",
      notInline:
        "Don't put the key after the command: it would stay in your shell history. Run speakmore key and paste it, or pipe it in: pbpaste | speakmore key. To set one for a specific provider, add its name: {providers}",
      forgotten: "Deleted the saved {provider} key.",
      cancelled: "Cancelled; the key is unchanged.",
      nothingRead: "No key read; the old one is unchanged.",
      badShapeUnchanged: "{problem}. The old one is unchanged.",
      switchHint: "To use it: {command}",
      needText: "You need a {provider} API key.",
      customWithModel:
        "A custom service's key goes in together with its model and address: speakmore polish custom/<model> --url <url>",
    },
    config: {
      nextLaunch: "Takes effect next launch.",
      packaged: "The running SpeakMore is SpeakMore.app in Applications. To apply the new settings: {relaunch}.",
      restarting: "Restarting SpeakMore to apply…",
      restartedBroken: "Restarted, but it can't be used now: {problem}",
      undo: "To undo this change: {undo}",
      restartedKeyBad:
        "Restarted, but the {provider} key doesn't work: {problem}. Run speakmore key {id} to replace it",
      restartedNoKey: "Restarted, but there's no {provider} key yet, so it can't be used: run speakmore key {id}",
      restartedStarting: "Restarted, but not ready yet: run speakmore status to check.",
      restartedUnverified:
        "Restarted, but couldn't reach {provider}, so the new settings aren't verified yet: run speakmore status in a bit.",
      applied: "Applied.",
      oldDaemonLive: "The running SpeakMore is an old version and won't switch on the fly: run speakmore restart.",
      appliedLive: "Applied, no restart needed.",
      themeOverridden:
        "The running SpeakMore still uses {theme}: {variable} is set where it was started, and it overrides the settings file.",
      languageOverridden:
        "The running SpeakMore still uses {language}: {variable} is set where it was started, and it overrides the settings file.",
      modelSourceOverridden:
        "The running SpeakMore still uses {source}: {variable} is set where it was started, and it overrides the settings file.",
      hotkeyOverridden:
        "The running SpeakMore still uses {hotkey}: {variable} is set where it was started, and it overrides the settings file.",
      envWarning: "Note: the {variable} env var is set and overrides this value.",
      warning: "Note: {warning}",
      changed: "{name} set to {value}.",
      modeCommand:
        "This is usually changed with {command}, which checks it works first and leaves it alone if not. config set skips the checks and writes it straight in.",
      unset: "{name} reset to the default, {value}.",
      themeChanged: "Theme set to {theme}.",
      title: "Settings",
      choices: "{describe}. Options: {choices}",
      hintSet: "Change one: speakmore config set hotkey.dictate Fn+Space",
      hintUnset: "Reset one: speakmore config unset hotkey.dictate",
      hintKey: "Replace the key: speakmore key",
      hintTheme: "Switch theme: speakmore theme",
      configDir: "Configuration folder",
      dataDir: "Data folder",
      settingsFile: "Settings file",
      log: "Log",
    },
    source: {
      default: "default",
      file: "from the settings file",
      env: "from the {variable} env var this run",
    },
    themeTitle: "{name} ({id})",
    themes: {
      title: "Themes",
      current: "Using {theme} · {source}",
      switch: "Switch: speakmore theme {id} (applies right away, no restart)",
    },
    modes: {
      notSwitched: "Not switched: {problem}",
      applied: "Switched, no restart needed.",
      notUsable: "But it doesn't work yet: {problem}",
      downloading:
        "The local model is downloading in the background ({percent}%); it'll work once it's done. Progress: speakmore status",
      loading: "The local model is loading; a few seconds.",
      localRoute: "{transcriber} → {polish}",
    },
    local: {
      cloudNoDownload: "{model} is a cloud model; there's nothing to download",
      cloudCheckOk: "{model} works; the request took {seconds}.",
      transcribersTitle: "On-device speech-to-text models",
      installed: "downloaded",
      notInstalled: "not downloaded",
      downloading: "downloading {percent}%",
      partial: "{percent}% downloaded",
      downloadFailed: "download failed",
      summary: "{count} of {all} downloaded on this Mac, {size} in total",
      freeSpace: "{size} free on disk",
      transcriberCurrent: "In use: {model}",
      transcriberSwitch: "Switch: speakmore transcriber {id}",
      transcriberCustom: "speakmore transcriber custom/<model> --url <url>",
      transcriberManage: "Download: speakmore transcriber download {id} · stop: cancel · remove: delete · check: check",
      downloadStart: "Downloading {model} ({size}, from {source})…",
      downloadBackground:
        "SpeakMore is downloading it in the background: Ctrl-C only stops watching; to stop the download, run speakmore transcriber cancel {id}",
      downloadProgress: "Downloading {percent}% ({received} / {total})",
      downloadDone: "{model} is downloaded.",
      downloadAlready: "{model} is already downloaded.",
      downloadStopped:
        "The {model} download stopped (cancelled elsewhere). Finished files are kept; a half-done file starts over next time.",
      downloadInterrupted:
        "SpeakMore quit during the download. Finished files are kept; run speakmore transcriber download {id} to continue.",
      nothingToCancel: "{model} isn't downloading.",
      cancelled: "Stopped downloading {model}. Finished files are kept; a half-done file starts over next time.",
      notOnDisk: "{model} isn't downloaded, so there's nothing to delete.",
      deleteConfirm: "Delete {model} ({size})? You'll need to download it again to use it. Type y to confirm: ",
      deleteNeedsConfirm:
        "Deleting needs confirmation: run it in a terminal, or add --yes (speakmore transcriber delete {id} --yes)",
      deleteAborted: "Nothing deleted.",
      deleted: "Deleted {model}, freeing {size}.",
      oldDaemonDelete:
        "The running SpeakMore is an old version that can't tell which model is in use, so nothing was deleted: run speakmore restart, then try again.",
      checking: "Checking {model}…",
      checkOk: "{model} works. The sample says “{said}”. The model transcribed it as “{text}” in {seconds}.",
      checkLoaded: "It wasn't in use: loading it took {seconds}, and it's unloaded again.",
      oldDaemonCheck:
        "The running SpeakMore is an old version that can't check on-device models: run speakmore restart, then check again.",
      notDownloadedAsk: "{model} isn't downloaded yet ({size}, from {source}). Download it now? Type y to download: ",
      notDownloadedHint: "{model} isn't downloaded yet: run speakmore transcriber download {id} first",
      notDownloadedLater:
        "Nothing downloaded or switched. To download it later, run speakmore transcriber download {id}",
      transcriberSwitched: "Speech to text now uses {model}.",
      polishTitle: "Refining models",
      customName: "Custom service",
      modelId: "{vendor}/<model ID>",
      customModel: "your own model and address",
      alsoModels: "also: {models}",
      polishCurrent: "In use: {model}",
      polishSwitch: "Switch: speakmore polish deepseek/deepseek-v4-pro",
      polishCustom:
        "Custom service (OpenAI-compatible): speakmore polish custom/<model> --url <url> [--params '<JSON>']",
      polishParams: "Extra parameters: {params}",
      polishCheck: "Check it works: speakmore polish check",
      polishSwitched: "Refining now uses {model}.",
      transcriberUrlNeeded: "Specify the custom transcription service address with --url <url>",
      urlNeeded: "A custom refining service needs its address: --url <url> (OpenAI-compatible; most end in /v1)",
      paramsCustomOnly: "--params is only for the custom service: use it when refining goes to custom/<model>",
      sourceCurrent: "Downloads from: {source}",
      sourceSwitch: "Change: speakmore config set modelSource {other} (falls back to the other if one stalls)",
    },
    model: {
      describe: "{provider} {model}",
      noKeyNonInteractive: "No {provider} key yet, so nothing changed: run speakmore key {id} first, then switch.",
      notSwitched: "Not switched: no {provider} key yet.",
      checking: "Checking {model}…",
      oldDaemonCheck:
        "The running SpeakMore is an old version and can't check: run speakmore restart, then check again.",
      unusable: "Not usable: {problem}",
      usable: "Works: {model}, using {from}, round trip {seconds}s.",
      fromEnv: "the key in the {variable} env var",
      fromStored: "the saved key",
    },
    models: {
      default: "{model} (default)",
      keyStored: "key saved",
      keyEnv: "key from the {variable} env var",
      noKey: "no key yet",
    },
    status: {
      notRunning: "not running",
      runToStart: "Run {command} to start it.",
      starting: "starting",
      running: "running",
      missingCount: { one: "running, {count} thing missing", other: "running, {count} things missing" },
      preparing: "running, getting ready",
      ready:
        "Ready: click into any text box, press {hotkey} to start talking, press it again to finish, and the text gets pasted in.",
      missing: "Missing: {items}.",
      key: "Key",
      capabilities: {
        hotkeys: "Global shortcuts",
        paste: "Paste",
        selection: "Selection",
        recording: "Recording",
        bar: "Voice bar",
        tray: "System tray",
        secrets: "Key storage",
        notifications: "Notifications",
      },
      hotkey: "Hotkey",
      model: "Model",
      theme: "Theme",
      language: "Language",
      today: "Today (last 20)",
      localModel: "Local model",
      localReady: "ready · {backend}",
      localDownloading: "downloading {percent}% ({received} / {total} MB)",
      localLoading: "loading",
      localIdle: "released while idle, loads when you speak",
      localMissing: "not downloaded: speakmore transcriber download {id}",
      keyEnv: "Using the one in the {variable} env var this run, not saved",
      keyEnvUnverified:
        "Using the one in the {variable} env var this run, not saved; couldn't reach {provider} at launch, so it isn't verified yet",
      modelExternal: "decided by the separately started server",
      keyExternal: "Connected to a separately started server; the key is set there",
      keySaved: "Saved and verified",
      keySavedUnverified: "Saved; couldn't reach {provider} at launch, so it isn't verified yet",
      keyChecking: "Verifying…",
      keyCheckFailed: "Check failed: {problem}. The key may be fine; check the {what} first: speakmore config",
      modelOnly: "model",
      keyEnvRejected:
        "The key in the {variable} env var doesn't work: {problem}. Fix it or remove the variable, then restart",
      keyRejected: "Not working: {problem}. Run speakmore key to replace it",
      keyUnreadable: "{problem}: run speakmore key",
      keyMissing: "Not set: run speakmore key",
      keyMissingFor: "{provider} key not set: run speakmore key {id}",
      dictations: { one: "{count} dictation", other: "{count} dictations" },
      characters: { one: "{count} character", other: "{count} characters" },
      pending: "Changed in settings but not applied yet ({names}): {relaunch}.",
      helperStopped:
        "The key-listening helper stopped, so the hotkey won't work: {relaunch}. If it keeps happening, see speakmore logs.",
      footer: `speakmore history  what you said     speakmore config  view and change settings
speakmore usage    usage    speakmore stop    stop it
speakmore help     all commands`,
    },
    dict: {
      usage:
        "Usage: speakmore dict [--json] | speakmore dict add|remove <word>… | speakmore dict export [<file>] [--book <name>] | speakmore dict import <file> [--book <name> | --new <name>] [--yes] | speakmore dict restore [--book <name>] [--yes]",
      empty: "The dictionary is empty. Add words: speakmore dict add <word>…",
      header: {
        one: "{count} word in the dictionary ({file}, stored on this device only):",
        other: "{count} words in the dictionary ({file}, stored on this device only):",
      },
      added: "Added: {term}",
      notAdded: "Didn't add {term}: {reason}",
      removed: { one: "Deleted {count} word.", other: "Deleted {count} words." },
      exported: "Exported to {file}",
      overwrite: "Replace “{name}” · Automatically backed up on this device before import",
      create: "Create “{name}”",
      preview: "Added {added} · Deleted {deleted} · Changed {changed} · Duplicates {duplicates} · Invalid {invalid}",
      lines: "Invalid lines {numbers}",
      indices: "Invalid entry numbers {numbers}",
      restoreNeedsConfirm: "Non-interactive restore requires --yes",
      confirmRestore:
        "Restore entries and hits for “{name}” to their state before the last import? This consumes the backup. [y/N] ",
      restoreCancelled: "Restore cancelled",
      restored: "Restored “{name}”",
      needsConfirm: "Non-interactive import requires --yes",
      confirm: "Confirm import? [y/N] ",
      cancelled: "Import cancelled",
      imported: "Imported “{name}”",
    },
    history: {
      empty: "No dictations yet. Run {command} to start, then press the hotkey and say something.",
      today: "Today · {date}",
      yesterday: "Yesterday · {date}",
      completed: "Completed",
      failed: "Failed",
      original: "Transcript  {text}",
      refined: "Result  {text}",
      recording: "Recording kept at {path}",
      notSaved: "Recording deleted",
      more: "Showing the latest {shown} of {total}. Run speakmore history -n {total} to see all.",
    },
    usage: {
      empty: "No usage yet.",
      model: "Provider / model",
      median: "Median wait this month",
      local: "On-device",
      transcribe: "Transcription × {count} · {duration}",
      polish: "Polish × {count} · {input} / {output}",
      note: "Polish includes corrections and style trials. Tokens are shown as input / output.\nCounts include failed calls. Median wait includes only successful calls.",
    },
    logs: {
      none: "No logs yet: SpeakMore writes them to {file} once it has started",
    },
    purge: {
      done: "All local SpeakMore user data has been deleted.",
      keysLeft:
        "Keys may remain in the keychain. Search for SpeakMore in the system keychain and delete the entries manually, or start SpeakMore with key storage available and run speakmore purge again.",
    },
    daemon: {
      emptyLog: "(the log is empty)",
      verifying: "Verifying key…",
      signal: "ended by signal {signal}",
      exitCode: "exit code {code}",
      exitedEarly: "exited midway",
      failed: "SpeakMore failed to start ({reason}). Last lines of the log {file}:\n{tail}",
      noAnswer: "SpeakMore didn't respond within {seconds} seconds of starting. Check the log: {file}",
    },
  },
};
