// 简体中文。结构、名字、参数和 en.mjs 一一对上（测试会查）。

export default {
  common: {
    sentence: "{text}。",
  },

  units: {
    seconds: "{value} 秒",
    minutesSeconds: "{minutes} 分 {seconds} 秒",
    minutes: "{minutes} 分钟",
    hoursMinutes: "{hours} 小时 {minutes} 分",
  },

  periods: {
    month: "本月",
    total: "累计",
  },

  // 键的名字、组合里的叫法、键帽（src/hotkeys/keys.mjs 里的 code）。字母、数字、F 键、标点的字和语言无关，写在键表里，
  // 名字用 named 拼。名字要能嵌进句子（"按一下右 Option 键开始说话"），所以以"键"结尾。
  keys: {
    named: "{label} 键",
    ControlLeft: { name: "左 Control 键", short: "左 Control", keycap: "左⌃" },
    ControlRight: { name: "右 Control 键", short: "右 Control", keycap: "右⌃" },
    ShiftLeft: { name: "左 Shift 键", short: "左 Shift", keycap: "左⇧" },
    ShiftRight: { name: "右 Shift 键", short: "右 Shift", keycap: "右⇧" },
    AltLeft: { name: "左 Option 键", short: "左 Option", keycap: "左⌥" },
    AltRight: { name: "右 Option 键", short: "右 Option", keycap: "右⌥" },
    MetaLeft: { name: "左 Command 键", short: "左 Command", keycap: "左⌘" },
    MetaRight: { name: "右 Command 键", short: "右 Command", keycap: "右⌘" },
    Fn: { name: "地球仪（fn）键", short: "fn", keycap: "fn" },
    ContextMenu: { name: "菜单键", short: "菜单", keycap: "菜单" },
    Space: { name: "空格键", short: "空格", keycap: "空格" },
    Escape: { name: "esc 键", short: "esc", keycap: "esc" },
    Enter: { name: "Return 键", short: "Return", keycap: "↩" },
    Tab: { name: "Tab 键", short: "Tab", keycap: "⇥" },
    Backspace: { name: "Delete 键", short: "Delete", keycap: "⌫" },
    Delete: { name: "向前删除键", short: "向前删除", keycap: "⌦" },
    Insert: { name: "Insert 键", short: "Insert", keycap: "Insert" },
    Home: { name: "Home 键", short: "Home", keycap: "Home" },
    End: { name: "End 键", short: "End", keycap: "End" },
    PageUp: { name: "Page Up 键", short: "Page Up", keycap: "Page Up" },
    PageDown: { name: "Page Down 键", short: "Page Down", keycap: "Page Down" },
    ArrowUp: { name: "上方向键", short: "上", keycap: "↑" },
    ArrowDown: { name: "下方向键", short: "下", keycap: "↓" },
    ArrowLeft: { name: "左方向键", short: "左", keycap: "←" },
    ArrowRight: { name: "右方向键", short: "右", keycap: "→" },
    CapsLock: { name: "大写锁定键", short: "大写锁定", keycap: "⇪" },
    NumLock: { name: "Num Lock 键", short: "Num Lock", keycap: "Num Lock" },
    ScrollLock: { name: "Scroll Lock 键", short: "Scroll Lock", keycap: "Scroll Lock" },
    Pause: { name: "Pause 键", short: "Pause", keycap: "Pause" },
    PrintScreen: { name: "Print Screen 键", short: "Print Screen", keycap: "PrtSc" },
  },

  winKeys: {
    AltLeft: { name: "左 Alt 键", short: "左 Alt", keycap: "左 Alt" },
    AltRight: { name: "右 Alt 键", short: "右 Alt", keycap: "右 Alt" },
    MetaLeft: { name: "左 Win 键", short: "左 Win", keycap: "左 Win" },
    MetaRight: { name: "右 Win 键", short: "右 Win", keycap: "右 Win" },
  },

  chord: {
    named: "{first}+{second}",
    // Mac 的菜单里修饰键和键之间不加号；我们的键帽带左右，挨在一起不好认，空一格
    text: "{first} {second}",
    empty: "没写键",
    unknown: "不认识的键 {code}",
    tooMany: "最多两个键",
    twice: "{key}写了两次",
    blocked: "{key}不能放进快捷键",
    typingAlone: "{key}要和一个修饰键一起按：单按会打出字",
    shiftAlone: "单按 Shift 不能当快捷键：输入法常用它切换中英文",
    twoPlain: "两个键里要有一个是修饰键",
    escapeCombo: "esc 不能和别的键组合",
    shiftTyping: "Shift 加打字的键会打出大写或符号，换一个修饰键",
  },

  dictation: {
    startTimeout: "麦克风启动超时",
    stopTimeout: "录音结束超时",
    retrySaved: "没写成，录音已保留，可在最近听写里重试",
    retrying: "正在重试这条听写",
    tooLong: "录音过长",
    switched: "已切换至 {name}",
  },
  correction: {
    question: "下次听写采用新写法？",
    destination: "收录词典 · {name}",
    add: "加入词典",
    later: "稍后处理",
    ignore: "以后忽略",
    countdown: "{seconds} 秒后转入待处理，不会自动加入词典",
    openPending: "查看待处理",
    openRecent: "从最近听写纠正",
    timedOut: "已自动转入待处理，尚未加入词典",
    summary: "已加入 {add} 项 · 待处理 {record} 项 · 已忽略 {ignore} 项",
    added: "已加入「{name}」，下次听写时使用",
    noDictionary: "找不到收录词典",
    unavailable: "这条听写已不可用",
    unchanged: "成品没有改动，无需记录",
    punctuation: "只改了标点或空白，无需记录",
    noModel: "找不到这次听写的润色模型",
    addressChanged: "自建服务地址已变更，请先恢复原地址",
    incomplete: "模型回复不完整，没有可记录的纠错",
    none: "没有找到需要记录的专有词改动",
    previouslyIgnored: "这些写法已在忽略名单中，可到「待处理」恢复",
    alreadyPending: "这对写法已在待处理，尚未加入词典",
    alreadyAdded: "「{name}」已收录这次纠正的写法",
    checkPair: "请检查纠错写法",
    ignored: "已忽略这对写法，可在「待处理」恢复提示",
    recorded: "已记录到待处理，尚未加入词典",
    invalid: "无效的纠正操作",
    handled: "这条纠错已处理",
    different: "请填写不同的听错写法和正确写法，每项最多 50 字",
    recordFailed: "纠错未能全部记录，请重试",
    select: "取不到选区，请先选中改好的整段成品",
    noAccess: "无法读取选区，请检查辅助功能或从最近听写纠正",
    readFailed: "未能读到选区，请重试或从最近听写纠正",
    noMatch: "选区与最近听写对不上，请只选中一次听写的完整成品",
    pending: "已记录到待处理，请在设置页确认后加入词典",
    failed: "纠正失败，请重试",
    saveFailed: "纠错未保存，请重试",
  },
  autostart: {
    readFailed: "无法读取登录时启动状态",
    launchAgent: "登录时启动设置失败，请检查 LaunchAgent",
    windows: "登录时启动设置失败，请检查 Windows 登录启动项",
    systemd: "登录时启动设置失败，请检查 systemd 用户服务",
  },
  clipboard: {
    copied: "文字已复制，请手动粘贴",
    copyFailed: "未能复制，请从最近听写取回文字",
  },
  targetWindow: {
    copied: "未能确认写回，文字已复制，请手动粘贴",
    copyFailed: "未能确认写回或复制，请从最近听写取回文字",
    noKwin: "KWin 脚本不可用，成品写入当前窗口",
    unsupported: "小帮手不支持锁定窗口，成品写入当前窗口",
    label: "锁定开始听写时的窗口",
  },
  follow: {
    rules_missing: "缺少键盘权限规则。安装后请重新插拔键盘或重新登录，再重新检查。",
    uinput_denied: "没有读写 /dev/uinput 的权限，请重新登录。",
    no_uinput: "找不到 /dev/uinput，请检查 uinput 内核模块。",
    keyboard_denied: "没有键盘设备的读写权限，请重新插拔键盘或重新登录。",
    waiting_release: "请松开所有按键，等待接管键盘。",
    no_keyboard: "等待连接键盘。",
    grab_failed: "无法接管键盘，请检查是否有其他程序占用。",
    watchdog: "键盘进程没有响应，已释放键盘。",
    emergency: "已紧急退出并释放键盘。",
    uinput_failed: "无法创建虚拟键盘。",
    input_failed: "读取键盘设备失败，已释放键盘。",
    write_failed: "转发按键失败，已释放键盘。",
    child_exit: "键盘进程已退出。",
    starting: "正在接管键盘…",
    unavailable: "小帮手暂不支持跟手模式。",
    inactive: "未接管键盘",
    invalid_key: "请单按一个修饰键、F1 至 F24 或菜单键",
    invalidSettings: "无效的跟手模式设置",
  },
  followKeys: {
    ControlLeft: "左 Ctrl",
    ControlRight: "右 Ctrl",
    ShiftLeft: "左 Shift",
    ShiftRight: "右 Shift",
    AltLeft: "左 Alt",
    AltRight: "右 Alt",
    MetaLeft: "左 Meta",
    MetaRight: "右 Meta",
    ContextMenu: "菜单键",
  },
  customService: {
    transcriberAddress: "请填写转写服务地址",
    polishAddress: "请填写润色服务地址",
  },
  levels: {
    primary: "主选区",
  },
  portal: { unbound: "{actions}热键未绑定，请前往系统设置修改" },
  // 能按快捷键做的事（src/hotkeys/actions.mjs）：设置页每个动作一行，名字在左、组合在右
  actions: {
    dictate: { name: "听写" },
    correct: { name: "纠正" },
    cancel: { name: "取消听写" },
    switchScene: { name: "切换场景" },
  },

  // 热键的设置项（src/hotkeys/settings.mjs）
  hotkeySetting: {
    describe: "「{action}」的快捷键：两键以内的任意组合，写法见 README",
    notList: '要写一个组合（AltRight、ControlRight+F9），或者一组组合（["AltRight","ControlRight"]）',
    problem: "{chord}：{reason}",
  },

  hotkeyRecord: {
    unknownKey: "无法识别此键",
  },

  // 下发给小帮手之前查出来的、小帮手说装不上的（src/hotkeys/bindings.mjs），放进"还差什么"
  hotkeyProblem: {
    chord: "「{action}」的 {chord} 用不了：{reason}",
    fallback: "「{action}」先用默认的 {chord}",
    registerFailed: "系统没让注册，可能被别的应用占了",
    invalid: "小帮手认不出这个组合",
  },

  // 一个组合为什么不能绑、为什么要提醒（src/hotkeys/validate.mjs）
  binding: {
    notAvailable: "这个系统上没有{key}",
    capturingSingle: "「{action}」只能绑一个非修饰键（F 键、菜单键或 esc）",
    escapeOnlyCapturing: "单按 esc 只能给说话时才生效的动作用",
    macCommandTyping: "⌘ 加打字的键是各个应用的快捷键（拷贝、粘贴、保存……）",
    macControlTyping: "⌃ 加打字的键是系统和文本编辑的快捷键（切换输入法、移动光标……）",
    macFnTyping: "地球仪键加字母、数字、符号是系统的快捷键",
    macFnFKey: "按着 fn 按 F 键就是这个 F 键，直接绑 F 键即可",
    macControlF: "⌃ 加 F1–F8 是系统的键盘导航快捷键",
    macCommandF: "⌘ 加 F1–F12 是系统的快捷键（⌘F5 开关旁白）",
    macF11: "F11 是系统的“显示桌面”",
    winMeta: "Win 键和它的组合都归 Windows 自己用",
    winControlTyping: "Ctrl 加打字的键是各个应用的快捷键（复制、粘贴、保存……）",
    winAltSpace: "左 Alt+空格会打开窗口菜单",
    winAltEnter: "左 Alt+回车在表格软件里是单元格内换行",
    winCloses: "这个组合会关掉窗口",
    winShiftSwitch: "Ctrl+Shift、Alt+Shift 是 Windows 切换输入语言和键盘布局的快捷键",
    winF12: "Windows 把单独的 F12 留给调试器",
    winShiftF10: "Shift+F10 会打开右键菜单",
    winLeftOnly: "Ctrl+C、Alt+Tab 等快捷键常从左边的修饰键按起，容易误触发。请换用右边的修饰键",
    leftOnly: "平时的快捷键多从左边的修饰键按起（⌘C、⇧⌘Z），绑了会频繁误触发：换右边的修饰键，或者加上 fn",
    tooMany: "一个动作最多 {count} 个组合",
    repeated: "这个组合写了两遍",
    taken: "已经给了「{action}」",
    usesCapturingKey: "{key}是「{action}」的键：说话时按它只会取消",
    capturingKeyUsed: "{key}在「{action}」的组合里：只在说话时生效的动作不能再绑它",
    fnSystem: "地球仪键在系统设置里若设了别的用途（切换输入法、表情、听写），按它时会一起触发；外接键盘多半没有 fn",
    // 小帮手读得到系统设置时说具体（src/hotkeys/validate.mjs 的 refineWarning）
    fnSystemUse: "按地球仪键时系统还会{use}：可在系统设置 › 键盘里改成“无操作”",
    fnUses: { inputSource: "切换输入法", emoji: "显示表情与符号", dictation: "开始听写" },
    macOptionTyping: "⌥ 加打字的键平时会打出特殊字符（⌥空格是不换行空格），绑上以后就打不出来了",
    macOptionEnter: "表格软件里 ⌥回车是单元格内换行，绑上以后那里要按另一边的 ⌥",
    altGr: "有些键盘布局（德语、法语等）把右 Alt 当 AltGr 打字用，按它时会一起触发",
    winAltLetter: "Alt 加字母平时会打开应用的菜单（Alt+F 打开“文件”），绑上以后就打不开了",
    prefix: "它是「{action}」的组合 {chord} 的一部分：按那个组合时会先触发这个",
  },

  themes: {
    ink: { name: "墨", describe: "黑白。状态靠形状和动作来说，只有出错才出现颜色" },
    cinnabar: { name: "朱砂", describe: "一种暖红，用在声波和最主要的按钮上" },
    indigo: { name: "靛青", describe: "颜色代表阶段：绿是在听，蓝紫是在整理，琥珀是出了问题" },
  },

  providers: {
    openai: { name: "OpenAI" },
    siliconflow: { name: "硅基流动" },
    groq: { name: "Groq" },
    openrouter: { name: "OpenRouter" },
    deepseek: { name: "DeepSeek" },
    "custom-transcriber": { name: "自建转写服务" },
    custom: { name: "自建润色服务" },
    bailian: { name: "阿里云百炼" },
  },

  language: {
    system: "跟随系统",
  },

  settings: {
    describe: {
      transcriber: "local（混合）方式用哪个模型转文字，本机模型要先下载好（speakmore transcriber download）",
      polish: "local（混合）方式把文字交给哪一家的哪个模型整理，写成 模型提供方/模型；自定义服务写 custom/模型名",
      bailianRegion: "百炼模型共用的区域（北京 beijing / 新加坡 singapore）",
      customTranscriberUrl: "自建转写服务地址",
      customPolishUrl: "自建润色服务地址（兼容 OpenAI 接口的那种），比如 https://api.example.com/v1",
      customParams:
        '发给自建润色服务的额外请求参数，一段 JSON 对象，比如 {"reasoning_effort": "minimal"}；验证和润色都带上，不能写 model、messages、stream',
      modelSource:
        "本机模型从哪下载：cn 是国内源（魔搭 ModelScope），original 是 Hugging Face 原始地址。选的那个下不动会自动换另一个，下了一截的接着下",
      acceleration:
        "本机模型用不用显卡：auto 有显卡就用，出问题自动退回 CPU；cpu 只用 CPU（显卡驱动有问题、或者想把显卡让给别的程序时）",
      localModelMemory:
        "本机转文字的模型常驻内存，还是空闲多久后释放：resident 一直装着；1m、5m、10m、30m 空闲这么久后释放，下次开口时再装（隔久了第一句慢一两秒）",
      outputScript: "听写出来的中文字用简体还是繁体；英文、数字、粤语用字不动",
      theme: "界面用哪套主题",
      language: "界面用哪种语言；system 是跟随系统",
    },
    unknown: "没有 {name} 这项设置。能改的有：{names}",
    notText: "要是一段文字",
    oneOf: "要是 {choices} 之一",
    invalid: "{where} 写的是 {value}，{reason}",
    whereEnv: "环境变量 {variable}",
    whereFile: "设置文件 {file} 里的 {name}",
    unreadable: "设置文件 {file} 读不出来（{reason}）。改好它，或者删掉重新设置。",
    notObject: '设置文件 {file} 的内容不是一组"名字: 值"。改好它，或者删掉重新设置。',
  },

  models: {
    empty: "是空的",
    unknownProvider: "不认识 {name} 这家，可选的有 {providers}",
  },
  modes: {
    notDownloaded: "{model} 还没下载（{size}）：先下载再用",
  },
  local: {
    modelDownloading: "本地模型下载中（{percent}%），完成后即可使用",
    modelLoading: "本地模型正在装载，稍等几秒",
    modelFailed: "本地模型没装上：{reason}",
    modelMissing: "本地模型 {model} 还没下载：运行 speakmore transcriber download {id}",
    undecodable: "录音解不开：{reason}",
    transcribeFailed: "本机转文字失败：{reason}",
  },
  modelSources: {
    cn: "魔搭",
    original: "Hugging Face",
  },
  accelerations: {
    auto: "自动",
    cpu: "只用 CPU",
  },
  localModelMemories: {
    resident: "常驻内存",
    "1m": "空闲 1 分钟后释放",
    "5m": "空闲 5 分钟后释放",
    "10m": "空闲 10 分钟后释放",
    "30m": "空闲 30 分钟后释放",
  },
  outputScripts: {
    simplified: "简体",
    "traditional-hk": "繁体（香港）",
    "traditional-tw": "繁体（台湾）",
  },
  localModels: {
    unsupportedPlatform: "本机转写暂不支持 {platform}-{arch}",
    missingRuntime: "缺少本机转写运行库 @transcribe-cpp/{name}，请重新安装 {product}",
    tags: {
      "apple-silicon": "适合 Apple 芯片",
      "windows-x64": "适合 Windows",
      metal: "Metal 加速",
      vulkan: "Vulkan 显卡加速",
      cpu: "能只用 CPU",
      "zh-en": "中英夹杂准",
      fast: "快",
      small: "体积小",
    },
    chips: {
      "apple-silicon": "Apple 芯片",
      "intel-mac": "Intel Mac",
      "windows-x64": "Windows（x64）",
      "windows-arm64": "Windows（ARM）",
    },
    backends: { metal: "Metal", vulkan: "Vulkan", cpu: "CPU" },
    measured: "{chip}上实测（{backend}）：均分 {score}/5 · {realtime} 倍实时 · 内存 {memory}",
    figures: { score: "均分", speed: "速度", memory: "内存" },
    measuredOn: "{chip} · {backend} 实测",
    notMeasured: "{chip}上还没实测",
    unknownChip: "这类机器上还没实测",
    unknown: "模型清单里没有 {id}",
    noSpace: "磁盘空间不够：下载 {model} 还要 {need}，磁盘只剩 {free}",
    downloadFailed: "{model} 没下下来：{reason}",
    inUse: "{model} 正在用，删不了：先换一个模型",
    checkNoSpeech: "无法读取检测语音样本：{reason}",
    checkFailed: "{model} 转文字出错：{reason}",
    checkEmpty: "{model} 一个字都没转出来",
  },
  chat: {
    modelRequired: "{vendor} 没有默认模型，要写成 {vendor}/模型名",
    badModelName: "模型名 {model} 不对：只能有字母、数字和 . _ : / @ + -",
    urlEmpty: "地址是空的",
    urlNotHttp: "{url} 不是网址，要以 https:// 或 http:// 开头",
    urlCredentials: "地址里不要带账号密码，key 另外填",
    urlQuery: "地址里不能有 ? 或 #",
    urlMissing: "还没填自定义服务的地址",
    endpointNotFound: "{provider} 的这个地址上没有对话接口（HTTP 404）：检查地址是否写全，多数以 /v1 结尾",
    paramsNotJson: '额外参数不是有效的 JSON：键名和字符串都要用英文双引号，比如 {"reasoning_effort": "minimal"}',
    paramsNotObject: '额外参数要是一个 JSON 对象，用大括号括起来，比如 {"reasoning_effort": "minimal"}',
    paramsReserved: "额外参数里不能写 {name}：{names} 由 SpeakMore 发送",
  },

  setup: {
    openSettings: "菜单栏图标 › 设置",
    missing: {
      key: "{provider} API key",
      check: "{provider} 验证",
      microphone: "录音",
      listen: "全局热键",
      helper: "按键监听",
      localModel: "本地模型",
      localModelDownloading: "本地模型（下载中 {percent}%）",
    },
    blocker: {
      noKey: "缺 {provider} API key：{where}",
      checkFailed: "{provider} 验证没通过：{problem}",
      keyRejected: "API 密钥未通过检测：{problem}",
      checking: "API key 验证中，稍等",
      noMicrophone: "麦克风不可用，请检查麦克风和 PipeWire 服务",
      noMicrophoneMac: "麦克风不可用，请在「系统设置 → 隐私与安全性 → 麦克风」中允许 SpeakMore 访问麦克风",
      noMicrophoneWindows: "麦克风不可用，请在「设置 → 隐私和安全性 → 麦克风」中允许桌面应用访问麦克风",
    },
    degraded: "无法自动贴字，请从剪贴板手动粘贴",
  },

  key: {
    empty: "还没有填 key",
    deleteFailed: "无法从系统钥匙串删除 key",
    routeChanged: "识别方式刚换过，这把 key 没有存：再存一次",
    tooLong: "这把 key 太长了（{length} 个字符），像是复制错了东西",
    whitespace: "这把 key 里有空格或换行，像是多复制了别的内容",
    badCharacters: "这把 key 里有不该出现的字符，像是复制错了东西",
    unreadable: "存着的 key 读不出来了，重新填一次",
    unreadableFor: "存着的 {provider} key 读不出来了，重新填一次",
    notSaved: "密钥检测通过，但未能保存（{reason}）",
    keychainUnavailable: "系统钥匙串不可用，没法安全地保存 key",
    external: "现在连的是单独启动的服务端（SPEAKMORE_SERVER_URL），key 在那边配",
    externalModel: "现在连的是单独启动的服务端（SPEAKMORE_SERVER_URL），用哪个模型由那边定",
    noKeyFor: "{provider} 密钥未配置",
    noKeyForCli: "还没有 {provider} 的 key：运行 speakmore key {id}",
    unknownProvider: "不认识 {id} 这家模型提供方",
    noKeyService: "还没有填 {provider} API key：在终端运行 speakmore key，或者点菜单栏上 SpeakMore 的图标打开设置",
    noKeyServiceFor:
      "还没有填 {provider} API key：在终端运行 speakmore key {id}，或者点菜单栏上 SpeakMore 的图标打开设置",
    failedFor: "{provider} 的 key 未通过：{reason}",
  },

  model: {
    timeout: "{provider} 太久没回话，过一会儿再试",
    unreachable: "连不上 {provider}，检查网络后再试",
    keyInvalid: "这把 key 无效，检查有没有复制完整",
    unavailable: "{provider} 暂时用不了（{said}），过一会儿再试",
    rejected: "{provider} 拒绝了请求：{said}",
    noQuota: "这把 key 的账号没有额度了，充值或者换一把",
    forbidden: "这把 key 没有权限：{said}",
    notFound: "{provider} 没有这个模型，或者这把 key 用不了它：{said}",
    blocked: "{provider} 没有处理这段录音：{reason}",
    notActivated: "{provider} 上这个模型还没开通：去控制台开通后再试",
    unfinished: "{provider} 没有正常结束：{reason}",
  },

  audio: {
    undecodable: "录音解不出声音（{type}）：{reason}",
    empty: "录音解不出声音（{type}）：里面没有音频",
  },

  voice: {
    noAudio: "没有收到音频",
  },

  delivery: {
    silent: "没有听到声音",
  },

  bar: {
    noHold: "不支持按住说话：按一下开始，再按一下结束",
    noSignal: "麦克风没信号：查输入设备、是否静音",
  },

  tray: {
    settings: "打开设置页",
    quit: "退出 SpeakMore",
  },

  notes: {
    settingNotSaved: "已经换上，但 {name} 没存进设置（{reason}）· 下次启动换回原来的",
    envNextLaunch: "环境变量 {variable} 优先 · 下次启动仍按它",
  },

  vocabulary: {
    entryCount: { other: "{count} 个词条" },
    missingBook: "找不到该专有词典",
    invalidJson: "专有词典 JSON 格式或版本不正确",
    transfer: {
      open: "导入",
      title: "导入专有词典",
      export: "导出 JSON",
      restore: "恢复备份",
      restoreHint: "恢复上次导入前的全部词条和命中数据",
      restored: "已恢复导入前的专有词典",
      imported: "已导入专有词典",
      csv: "CSV 模板",
      json: "JSON 模板",
      copy: "复制给 AI 的说明",
      copied: "已复制说明",
      copyError: "复制失败，请允许访问剪贴板",
      target: "导入到",
      create: "新建词典",
      name: "词典名称",
      choose: "选择文件",
      cancel: "取消",
      preview: "预览",
      replace: "确认覆盖",
      confirm: "确认新建",
      backup: "本机自动备份 · 标准写法未变时保留命中数据",
      added: "新增",
      deleted: "删除",
      changed: "改动",
      duplicates: "重复",
      invalid: "无效",
      lines: "跳过无效行",
      indices: "跳过无效词条",
      failed: "无法读取文件",
      required: "请先选择文件",
      csvHeader: "标准写法,常被听成 1,常被听成 2",
      instructions:
        '请从当前项目的源码和文档中找出听写时容易听错的专有名词、产品名和术语，按项目中的标准写法去重，保留大小写和标点。只输出一本 SpeakMore 专有词典的 JSON，格式标识 format 为 "speakmore-dictionary"，版本号 version 为 1。entries 中每个词条的 standard 是标准写法，misheard 是常被听成的写法组成的字符串数组，没有把握时用空数组。最多 5000 个词条，每种写法最多 50 个字符。不要包含命中数据、密钥或个人信息。示例如下',
    },
    defaultBookHint: "不挂词典时，保存后会新建「{name}」作为收录词典。",
    noTranscription: "当前转写模型不收词表，只在润色时按相关性发送词条",
    relevance: {
      byAdded: "按添加时间",
      byHits: "按命中次数",
      sort: "词条排序",
      always: "每次都送",
      relevant: "相关时才送",
      status: "生效状态",
      hits: "命中次数",
      lastHit: "最近命中",
      never: "从未命中",
      term: "标准写法",
      misheard: "听错写法",
      local: "命中数据仅存本机",
      preview: "未在当前场景启用 · 按单独使用预览",
    },
    problems: {
      empty: "请输入一个词",
      tooLong: "一个词最多 {max} 个字",
    },
    duplicate: "“{term}”已在词典中",
    full: "词典最多 {max} 个词，已满",
    tooMany: "专有词典最多 {max} 个词条",
    invalidSort: "无效的词条排序方式",
    invalidName: "词典名称为空或与已有词典重名",
    previewAgain: "文件或词典已变动，请重新预览",
    noEntries: "文件中没有有效词条",
    noBackup: "没有可恢复的备份",
    notFound: "词典中没有“{term}”",
    fileTooLarge: "文件过大，最大 {max} MB",
    unreadable: "读不出词典文件 {file}：{reason}",
    unwritable: "写不进词典文件 {file}：{reason}",
    importUnreadable: "读不出 {file}：{reason}",
    notText: "{file} 不是文本文件",
    fileErrors: { ENOENT: "文件不存在", EACCES: "没有权限", EPERM: "没有权限", EISDIR: "这是一个文件夹" },
    malformed: '词典文件 {file} 的格式不对，应为 {"terms": ["词", …]}',
  },

  // 当前数据目录对应的主进程（src/instance.mjs）：停不掉时说的话
  instance: {
    stuckNoPid:
      "SpeakMore 卡住了不答话，也认不出它的进程号。在“活动监视器”里找到名叫 Node 且运行 src/app/main.mjs 的进程，结束它。",
    cantStop: "SpeakMore 停不掉（进程号 {pid}）。在“活动监视器”里结束它。",
  },

  paths: {
    invalidHome: "HOME 必须是绝对路径，无法确定配置和数据目录。",
    socketTooLong: "控制套接字路径太长，无法安全连接到主进程。当前路径为 {socket}",
  },

  control: {
    notRunning: "SpeakMore 没有在运行",
    timeout: "SpeakMore 没有在 {seconds} 秒内回话（命令 {command}）",
    unreadable: "SpeakMore 的回答看不懂（命令 {command}）",
  },

  storage: {
    historyTooNew: "历史库的版本是 {found}，比这个程序认识的 {known} 新，不敢动它",
    historyTooOld: "历史库的版本是 {found}，这个程序认识的是 {known}：先把 SpeakMore 启动一次，或者更新到新版",
  },

  cli: {
    help: `SpeakMore：按一下热键说话，润色好的文字贴进当前输入框。

  speakmore                     启动（已经在运行就只显示状态）。第一次会问你要一把 API key
  speakmore start               同上
  speakmore stop                停掉
  speakmore restart             重启
  speakmore status [--json]     看状态：在不在运行、key、小帮手能力、最近 20 条里今天的听写
  speakmore settings            在默认浏览器中打开设置
  speakmore toggle              开始听写，再执行一次结束录音

  speakmore history [-n 条数] [--json]
                                看说过的话，按天分组，新的在前（默认最近 {limit} 条）
  speakmore dict [--json]       看词典：常说的人名、产品名和术语，识别时按这里的写法。只存在本机
  speakmore dict add|remove <词>…
                                加词、删词，几个词一次给（有空格的词加引号）
  speakmore dict export [<文件>] [--book <名称>]
                                导出一本专有词典为 JSON，默认第一本，省略文件则输出到终端
  speakmore dict import <文件> [--book <名称> | --new <名称>] [--yes]
                                预览 JSON、CSV 或每行一词的文本，确认后覆盖第一本或指定词典，也可新建。--yes 跳过确认
  speakmore dict restore [--book <名称>] [--yes]
                                恢复第一本或指定词典上次导入前的词条和命中数据。备份只能恢复一次，--yes 跳过确认
  speakmore usage [--json]      用量、token 和模型等待时间
  speakmore transcriber [<模型>]
                                查看或切换转写模型
  speakmore transcriber custom/<模型> --url <地址>
                                使用自建转写服务，地址与润色服务分开保存
  speakmore transcriber download|cancel|delete <模型> [--yes]
                                下载、停下、删除本机转写模型（正在用的删不了）
  speakmore transcriber check [<模型>] [--url <地址>]
                                检查转写模型。不写模型就检查当前选择
  speakmore polish [<模型提供方>[/<模型>] [--url <地址>] [--params <JSON>]]
                                查看或切换润色模型（{polishers}）。custom 是兼容 OpenAI 接口的任意服务，
                                --params 是发给它的额外请求参数，比如 '{"reasoning_effort": "minimal"}'
  speakmore polish check [<模型提供方>[/<模型>] [--url <地址>] [--params <JSON>]]
                                检查润色模型是否可用
  speakmore key [<模型提供方>]   更换密钥，默认选择当前润色模型提供方（隐藏输入，也可用管道）
                                自建转写用 custom-transcriber，自建润色用 custom-polish
  speakmore key --forget [<模型提供方>]
                                删掉存着的 key
  speakmore config              看设置：热键、模型、主题、语言，以及数据和日志在哪
  speakmore config set <名字> <值>
                                直接改一项，不检查能不能用（换模型用上面的命令，它们先检查）
  speakmore config unset <名字>  回到默认值
  speakmore theme               看有哪几套主题、现在用的哪套
  speakmore theme <名字>         换一套（{themes}），当场生效不用重启
  speakmore logs [-n 行数] [-f]  看日志，-f 一直跟着
  speakmore purge               停掉后台，删除全部用户数据和钥匙串里的 key

  speakmore help                这段说明
  speakmore --version           版本号
`,
    nodeVersion: "SpeakMore 需要 Node 22.13 或更新的版本（23 系列要 23.4 以上），现在是 {version}。",
    unknownCommand: "没有 {name} 这个命令。",
    seeHelp: "运行 speakmore help 看全部命令。",
    stuck: "它可能卡住了。运行 speakmore stop 可以把它强行停掉，再运行 speakmore 重新启动。",
    badArgs: "参数不对：{reason}",
    extraArgs: "多了参数 {args}。用法：{usage}",
    positiveInteger: "{flag} 后面要跟一个正整数",
    starting: "正在启动 SpeakMore…",
    runRestart: "运行 speakmore restart",
    packagedRelaunch: "在菜单栏点“听写”→“退出”，再打开一次 SpeakMore.app",
    syntax: {
      start: "speakmore start",
      stop: "speakmore stop",
      restart: "speakmore restart",
      toggle: "speakmore toggle",
      status: "speakmore status [--json]",
      history: "speakmore history [-n 条数] [--json]",
      usage: "speakmore usage [--json]",
      logs: "speakmore logs [-n 行数] [-f]",
      purge: "speakmore purge",
      config: "用法：speakmore config | speakmore config set <名字> <值> | speakmore config unset <名字>",
      theme: "用法：speakmore theme | speakmore theme <名字>",
      transcriber:
        "用法：speakmore transcriber | speakmore transcriber <模型> | speakmore transcriber custom/<模型> --url <地址> | speakmore transcriber download|cancel|delete <模型> [--yes] | speakmore transcriber check [<模型>] [--url <地址>]",
      polish:
        "用法：speakmore polish | speakmore polish <模型提供方>[/<模型>] [--url <地址>] [--params <JSON>] | speakmore polish check [<模型提供方>[/<模型>] [--url <地址>] [--params <JSON>]]",
    },

    lifecycle: {
      notRunning: "SpeakMore 本来就没有在运行。",
      stopped: "SpeakMore 已经停掉。",
      killed: "SpeakMore 卡住了没有回应，已经强行结束。",
      packagedRestart:
        "现在运行的是装在“应用程序”里的 SpeakMore.app。从命令行重启会把它换成终端启动的那一个，权限和 key 都是另一套。",
      howToRestart: "要重启它：{relaunch}。",
    },
    key: {
      prompt: "粘贴 key 后按回车（输入不会显示出来）：",
      need: "需要一把 {provider} API key：录音是发给 {provider} 整理成文字的。",
      getOne: "没有的话在这里申请一把：{url}",
      storage: "key 由系统钥匙串保存。",
      skip: "现在不想填就直接按回车。",
      legacyDaemon: "正在运行的 SpeakMore 是旧版本，还不认得 {provider} 的 key：先{restart}，再来一次。",
      verifying: "正在验证…",
      saved: "key 已保存，验证通过。",
      rejected: "这把 key 没有通过：{problem}",
      notInline:
        "key 不要写在命令后面：那样它会留在 shell 的历史记录里。运行 speakmore key 再粘贴，或者从管道喂：pbpaste | speakmore key。要给某一家填，后面写它的名字：{providers}",
      forgotten: "存着的 {provider} 的 key 已经删掉。",
      cancelled: "已取消，key 没有改动。",
      nothingRead: "没有读到 key，原来的没有改动。",
      badShapeUnchanged: "{problem}。原来的没有改动。",
      switchHint: "要换成用它：{command}",
      needText: "需要一把 {provider} API key。",
      customWithModel: "自定义服务的 key 要和模型名、地址一起填：speakmore polish custom/<模型名> --url <地址>",
    },
    config: {
      nextLaunch: "下次启动生效。",
      packaged: "现在运行的是装在“应用程序”里的 SpeakMore.app。要让新设置生效：{relaunch}。",
      restarting: "正在重启 SpeakMore 让它生效…",
      restartedBroken: "重启了，但现在不能用：{problem}",
      undo: "想撤回这次改动：{undo}",
      restartedKeyBad: "重启了，但 {provider} 的 key 不能用：{problem}。运行 speakmore key {id} 换一把",
      restartedNoKey: "重启了，但还没有 {provider} 的 key，现在不能用：运行 speakmore key {id}",
      restartedStarting: "重启了，还没准备好：运行 speakmore status 看看。",
      restartedUnverified: "重启了，但没连上 {provider}，新设置对不对还没验证：过一会儿运行 speakmore status 看看。",
      applied: "已经生效。",
      oldDaemonLive: "正在运行的 SpeakMore 是旧版本，不会当场换：运行 speakmore restart。",
      appliedLive: "已经生效，不用重启。",
      themeOverridden: "正在运行的 SpeakMore 用的还是{theme}：启动它的环境里设着 {variable}，它盖过设置文件。",
      languageOverridden: "正在运行的 SpeakMore 用的还是{language}：启动它的环境里设着 {variable}，它盖过设置文件。",
      modelSourceOverridden: "正在运行的 SpeakMore 用的还是{source}：启动它的环境里设着 {variable}，它盖过设置文件。",
      hotkeyOverridden: "正在运行的 SpeakMore 用的还是{hotkey}：启动它的环境里设着 {variable}，它盖过设置文件。",
      envWarning: "注意：环境变量 {variable} 现在设着，它会盖过这个值。",
      warning: "注意：{warning}",
      changed: "{name} 改成了 {value}。",
      modeCommand: "这一项平时用 {command} 换：它先检查能不能用，不行就不换。config set 不检查，直接写进设置。",
      unset: "{name} 回到了默认值 {value}。",
      themeChanged: "主题换成了{theme}。",
      title: "设置",
      choices: "{describe}。能填：{choices}",
      hintSet: "改一项：speakmore config set hotkey.dictate Fn+Space",
      hintUnset: "回到默认：speakmore config unset hotkey.dictate",
      hintKey: "换 key：speakmore key",
      hintTheme: "换主题：speakmore theme",
      configDir: "配置目录",
      dataDir: "数据目录",
      settingsFile: "设置文件",
      log: "日志",
    },
    source: {
      default: "默认",
      file: "存在设置文件里",
      env: "这次运行来自环境变量 {variable}",
    },
    themeTitle: "{name}（{id}）",
    themes: {
      title: "主题",
      current: "现在用的是{theme} · {source}",
      switch: "换一套：speakmore theme {id}（当场生效，不用重启）",
    },
    modes: {
      notSwitched: "没有换：{problem}",
      applied: "已经换上，不用重启。",
      notUsable: "但还不能用：{problem}",
      downloading: "本地模型在后台下载（{percent}%），下好就能用：进度看 speakmore status",
      loading: "本地模型正在装载，几秒就好。",
      localRoute: "{transcriber} → {polish}",
    },
    local: {
      cloudNoDownload: "{model} 是云端模型，不用下载",
      cloudCheckOk: "{model} 能用，问一次用了 {seconds}。",
      transcribersTitle: "本机转文字的模型",
      installed: "已下载",
      notInstalled: "还没下载",
      downloading: "下载中 {percent}%",
      partial: "下了 {percent}%",
      downloadFailed: "没下下来",
      summary: "本机已下载 {count} / {all} 个，共 {size}",
      freeSpace: "磁盘剩余 {size}",
      transcriberCurrent: "现在用的是 {model}",
      transcriberSwitch: "换一个：speakmore transcriber {id}",
      transcriberCustom: "speakmore transcriber custom/<模型> --url <地址>",
      transcriberManage: "下载：speakmore transcriber download {id} · 停下：cancel · 删除：delete · 检查：check",
      downloadStart: "下载 {model}（{size}，从{source}）……",
      downloadBackground:
        "交给后台下了：按 Ctrl-C 只是不看进度，下载接着进行；要停下用 speakmore transcriber cancel {id}",
      downloadProgress: "下载中 {percent}%（{received} / {total}）",
      downloadDone: "{model} 下好了。",
      downloadAlready: "{model} 已经下载好了。",
      downloadStopped: "{model} 的下载停下了（在别处取消了）。下完的文件留着，下到一半的那个下次从头来。",
      downloadInterrupted:
        "SpeakMore 在下载途中退出了。下完的文件留着，再运行 speakmore transcriber download {id} 接着下。",
      nothingToCancel: "{model} 没有在下载。",
      cancelled: "停下了 {model} 的下载。下完的文件留着，下到一半的那个下次从头来。",
      notOnDisk: "{model} 本来就没下载，不用删。",
      deleteConfirm: "删掉 {model}（{size}）？以后要用得重新下载。输入 y 确认：",
      deleteNeedsConfirm: "删除要确认：在终端里运行，或者加 --yes（speakmore transcriber delete {id} --yes）",
      deleteAborted: "没有删。",
      deleted: "删掉了 {model}，腾出 {size}。",
      oldDaemonDelete: "正在运行的 SpeakMore 是旧版本，不知道哪个模型正在用，先不删：运行 speakmore restart 再删。",
      checking: "正在检查 {model}…",
      checkOk: "{model} 能用。样本原文是「{said}」，模型输出「{text}」，用了 {seconds}。",
      checkLoaded: "它没在用，临时装上用了 {seconds}，查完已经卸掉。",
      oldDaemonCheck: "正在运行的 SpeakMore 是旧版本，查不了本机模型：运行 speakmore restart 之后再查。",
      notDownloadedAsk: "{model} 还没下载（{size}，从{source}下）。现在下载吗？输入 y 下载：",
      notDownloadedHint: "{model} 还没下载：先运行 speakmore transcriber download {id}",
      notDownloadedLater: "没有下载，也没有换。想下的时候运行 speakmore transcriber download {id}",
      transcriberSwitched: "转文字的模型换成了 {model}。",
      polishTitle: "整理的模型",
      customName: "自定义服务",
      modelId: "{vendor}/<模型名>",
      customModel: "自己填模型名和地址",
      alsoModels: "也能选：{models}",
      polishCurrent: "现在用的是 {model}",
      polishSwitch: "换一个：speakmore polish deepseek/deepseek-v4-pro",
      polishCustom: "自定义服务（兼容 OpenAI 接口）：speakmore polish custom/<模型名> --url <地址> [--params '<JSON>']",
      polishParams: "额外参数：{params}",
      polishCheck: "看能不能用：speakmore polish check",
      polishSwitched: "整理的模型换成了 {model}。",
      transcriberUrlNeeded: "请用 --url <地址> 指定自建转写服务地址",
      urlNeeded: "整理交给自定义服务时要给它的地址：--url <地址>（兼容 OpenAI 接口，多数以 /v1 结尾）",
      paramsCustomOnly: "--params 只给自定义服务：整理交给 custom/<模型名> 时才带上",
      sourceCurrent: "下载源：{source}",
      sourceSwitch: "换下载源：speakmore config set modelSource {other}（下不动时会自动换另一个）",
    },
    model: {
      describe: "{provider} 的 {model}",
      noKeyNonInteractive: "还没有 {provider} 的 key，没有换：先运行 speakmore key {id}，再换。",
      notSwitched: "没有换：还没有 {provider} 的 key。",
      checking: "正在检查 {model}…",
      oldDaemonCheck: "正在运行的 SpeakMore 是旧版本，查不了：运行 speakmore restart 之后再查。",
      unusable: "不能用：{problem}",
      usable: "能用：{model}，用的是{from}，来回 {seconds} 秒。",
      fromEnv: "环境变量 {variable} 里的 key",
      fromStored: "存着的 key",
    },
    models: {
      default: "{model}（默认）",
      keyStored: "key 存着",
      keyEnv: "key 来自环境变量 {variable}",
      noKey: "还没有 key",
    },
    status: {
      notRunning: "没有运行",
      runToStart: "运行 {command} 启动。",
      starting: "正在启动",
      running: "运行中",
      missingCount: { other: "运行中，还差 {count} 样" },
      preparing: "运行中，正在准备",
      ready: "可以用了：点进任意输入框，按一下{hotkey}开始说话，再按一下结束，文字会贴进去。",
      missing: "还差：{items}。",
      key: "key",
      capabilities: {
        hotkeys: "全局热键",
        paste: "贴字",
        selection: "取选区",
        recording: "录音",
        bar: "悬浮条",
        tray: "托盘",
        secrets: "密钥存储",
        notifications: "系统通知",
      },
      hotkey: "热键",
      model: "模型",
      theme: "主题",
      language: "语言",
      today: "今天（最近 20 条）",
      localModel: "本地模型",
      localReady: "就绪 · {backend}",
      localDownloading: "下载中 {percent}%（{received} / {total} MB）",
      localLoading: "装载中",
      localIdle: "空闲时已释放，开口时再装",
      localMissing: "还没下载：speakmore transcriber download {id}",
      keyEnv: "这次运行用的是环境变量 {variable} 里的，没有保存",
      keyEnvUnverified:
        "这次运行用的是环境变量 {variable} 里的，没有保存；启动时没连上 {provider}，还没验证这把能不能用",
      modelExternal: "由单独启动的服务端决定",
      keyExternal: "连的是单独启动的服务端，key 在那边配",
      keySaved: "已保存，验证通过",
      keySavedUnverified: "已保存；启动时没连上 {provider}，还没验证这把能不能用",
      keyChecking: "正在验证…",
      keyCheckFailed: "验证没通过：{problem}。key 未必有问题，先看{what}：speakmore config",
      modelOnly: "模型",
      keyEnvRejected: "环境变量 {variable} 里的 key 不能用：{problem}。改对它，或者去掉这个环境变量，再重新启动",
      keyRejected: "不能用：{problem}。运行 speakmore key 换一把",
      keyUnreadable: "{problem}：运行 speakmore key",
      keyMissing: "还没有填：运行 speakmore key",
      keyMissingFor: "还没有填 {provider} 的：运行 speakmore key {id}",
      dictations: { other: "{count} 次" },
      characters: { other: "{count} 字" },
      pending: "设置里的 {names} 和正在用的不一样，还没生效：{relaunch}。",
      helperStopped: "按键监听的小程序停了，热键不会生效：{relaunch}。还是这样的话看 speakmore logs。",
      footer: `speakmore history  看说过的话     speakmore config  看和改设置
speakmore usage    查看用量    speakmore stop    停掉
speakmore help     全部命令`,
    },
    dict: {
      usage:
        "用法：speakmore dict [--json] | speakmore dict add|remove <词>… | speakmore dict export [<文件>] [--book <名称>] | speakmore dict import <文件> [--book <名称> | --new <名称>] [--yes] | speakmore dict restore [--book <名称>] [--yes]",
      empty: "词典是空的。加词：speakmore dict add <词>…",
      header: "词典里有 {count} 个词（{file}，只存在本机）：",
      added: "已添加：{term}",
      notAdded: "没加上 {term}：{reason}",
      removed: "已删除 {count} 个词。",
      exported: "已导出到 {file}",
      overwrite: "覆盖「{name}」 · 导入前自动在本机备份",
      create: "新建「{name}」",
      preview: "新增 {added} · 删除 {deleted} · 改动 {changed} · 重复 {duplicates} · 无效 {invalid}",
      lines: "无效行号 {numbers}",
      indices: "无效词条序号 {numbers}",
      restoreNeedsConfirm: "非交互恢复需要 --yes",
      confirmRestore: "确认恢复「{name}」上次导入前的词条和命中数据？恢复后备份将失效。[y/N] ",
      restoreCancelled: "已取消恢复",
      restored: "已恢复「{name}」",
      needsConfirm: "非交互导入需要 --yes",
      confirm: "确认导入？[y/N] ",
      cancelled: "已取消导入",
      imported: "已导入「{name}」",
    },
    history: {
      empty: "还没有听写内容。运行 {command} 启动之后，按一下热键说句话试试。",
      today: "今天 · {date}",
      yesterday: "昨天 · {date}",
      completed: "成功",
      failed: "失败",
      original: "原文  {text}",
      refined: "成品  {text}",
      recording: "录音保存在 {path}",
      notSaved: "录音已删除",
      more: "显示最近 {shown} 条，共 {total} 条。speakmore history -n {total} 看全部。",
    },
    usage: {
      empty: "还没有用量记录。",
      model: "模型提供方 / 型号",
      median: "本月等待时间中位数",
      local: "本机转写",
      transcribe: "转写 {count} 次 · {duration}",
      polish: "润色 {count} 次 · {input} / {output}",
      note: "润色包含纠正和试一试，token 按输入 / 输出列出。\n次数含失败的调用，等待时间中位数只算成功的。",
    },
    logs: {
      none: "还没有日志：SpeakMore 启动过之后会写到 {file}",
    },
    purge: {
      done: "已删除 SpeakMore 的全部本地用户数据。",
      keysLeft:
        "钥匙串里的 key 可能未删除。请在系统钥匙串中搜索 SpeakMore 并手动删除相关条目，或启动 SpeakMore 并确认密钥存储可用后重新运行 speakmore purge。",
    },
    daemon: {
      emptyLog: "（日志是空的）",
      verifying: "正在验证 key…",
      signal: "被信号 {signal} 结束",
      exitCode: "退出码 {code}",
      exitedEarly: "中途退出",
      failed: "SpeakMore 没能启动（{reason}）。日志 {file} 的最后几行：\n{tail}",
      noAnswer: "SpeakMore 启动后 {seconds} 秒没有答话。看看日志：{file}",
    },
  },
};
