import Foundation

func check(_ ok: Bool, _ what: @autoclosure () -> String) {
    if !ok { fatalError(what()) }
}

let command = Command(#"{"cmd":"paste","id":17,"text":"明天\n见 👋","extra":true}"#)
check(command?.name == "paste" && command?.id == 17 && command?.text == "明天\n见 👋", "命令保留换行和请求 id")
check(Command(#"{"cmd":"record","id":true}"#)?.id == nil, "布尔值不能当录音 id")
check(Command("[]") == nil, "忽略非对象")
let line = try eventLine(["event": "selection", "id": 4, "text": "第一行\n第二行"])
check(line.last == 10 && line.filter { $0 == 10 }.count == 1, "只在行尾发 LF")
let decoded = try JSONSerialization.jsonObject(with: line) as! Message
check(decoded["text"] as? String == "第一行\n第二行", "保留选区原文")

check(pcmFrame(id: 0x01020304, payload: Data([255, 255, 0, 128])) ==
      Data([4, 3, 2, 1, 4, 0, 0, 0, 255, 255, 0, 128]), "PCM 帧使用小端 id 和字节数")
check(pcmFrame(id: 7, payload: Data()) == Data([7, 0, 0, 0, 0, 0, 0, 0]), "结束帧保留录音 id")

func bindings(_ value: Any?) -> [Binding] {
    (value as? [[String: Any]] ?? []).map { item in
        Binding(id: item["id"] as! String, mods: item["mods"] as! [Int], key: item["key"] as? Int,
                capturing: item["when"] as? String == "capturing")
    }
}

/// 样例里写的事件
func expectedEvents(_ value: Any?) -> [HotkeyEvent] {
    (value as? [[String: Any]] ?? []).map { item in
        if item["event"] as? String == "binding" {
            return .binding(id: item["id"] as! String, down: item["down"] as! Bool)
        }
        return .interrupted(id: item["id"] as! String, to: item["to"] as? String)
    }
}

func runFixtures(in directory: String) {
    let files = (try? FileManager.default.contentsOfDirectory(atPath: directory))?.filter { $0.hasSuffix(".json") }.sorted() ?? []
    var cases = 0
    for file in files {
        let data = FileManager.default.contents(atPath: "\(directory)/\(file)")!
        let root = try! JSONSerialization.jsonObject(with: data) as! [String: Any]
        for entry in root["cases"] as! [[String: Any]] {
            cases += 1
            runCase(entry, file: file)
        }
    }
    check(cases == 32, "只读到 \(cases) 个样例（\(directory)）")
}

func runCase(_ entry: [String: Any], file: String) {
    let name = "\(file)「\(entry["name"] as! String)」"
    // 松开的事件丢了的键：系统接口说它已经松开
    var lost: Set<Int> = []
    let matcher = Matcher(stillDown: { !lost.contains($0) })
    _ = matcher.bind(bindings(entry["bindings"]))
    for (index, step) in (entry["steps"] as! [[String: Any]]).enumerated() {
        let expect = step["expect"] as! [String: Any]
        var got = Outcome()
        if let code = step["code"] as? Int {
            let down = step["down"] as! Bool
            if down { lost.remove(code) }
            got = matcher.onKey(code, down: down, injected: step["injected"] as? Bool ?? false,
                                timeMs: UInt64(step["t"] as! Int))
        } else if let capture = step["capture"] as? Bool {
            matcher.setCapturing(capture)
        } else if let key = step["lostUp"] as? [String: Any] {
            lost.insert(key["code"] as! Int)
        } else if step["reset"] != nil {
            got.events = matcher.reset()
        } else if let list = step["bind"] {
            got.events = matcher.bind(bindings(list))
        } else {
            check(false, "\(name) 第 \(index + 1) 步认不出")
            return
        }
        let want = Outcome(swallow: expect["swallow"] as! Bool, events: expectedEvents(expect["events"]))
        check(got == want, "\(name) 第 \(index + 1) 步：得到 \(got)，应为 \(want)")
        if got != want { return }
    }
}

runFixtures(in: "native/fixtures/hotkeys/mac")

let shortcuts = Shortcuts(stillDown: { _ in true })
let bound = shortcuts.bind(["dictate", "correct", "cancel", "switchScene"])
check((bound["bindings"] as? [String: String])?["dictate"] == "右 Option", "按动作 id 绑定")
check(shortcuts.key(61, down: true, time: 10).events.isEmpty, "右 Option 还可能组成组合键")
let tap = shortcuts.key(61, down: false, time: 92).events
check(tap.count == 2 && tap[0]["action"] as? String == "dictate" && tap[0]["down"] as? Bool == true &&
      tap[0]["timestamp"] as? UInt64 == 10 && tap[1]["down"] as? Bool == false &&
      tap[1]["timestamp"] as? UInt64 == 92, "单按保留两次时间戳")
_ = shortcuts.key(61, down: true, time: 100)
let correct = shortcuts.key(49, down: true, time: 101)
check(correct.swallow && correct.events.count == 1 && correct.events[0]["action"] as? String == "correct",
      "右 Option 加空格只发纠正")
_ = shortcuts.key(49, down: false, time: 102)
_ = shortcuts.key(61, down: false, time: 103)
_ = shortcuts.key(61, down: true, time: 120)
let letter = shortcuts.key(0, down: true, time: 130)
check(!letter.swallow && letter.events.isEmpty && shortcuts.key(61, down: false, time: 140).events.isEmpty,
      "右 Option 加字母原样放行，不误触听写")

let targets = Targets<String>()
let obsolete = targets.capture("窗口 A")!
check(targets.capture(nil) == nil && targets.consume(obsolete) == nil, "记窗失败也必须撤销旧令牌")
let token = targets.capture("窗口 B")!
check(targets.consume(token) == "窗口 B" && targets.consume(token) == nil, "目标仅可写回一次")

let written = targetReply(23, pasted: true, focusRestored: false)
check(written["event"] as? String == "targetPasted" && written["id"] as? Int == 23 &&
      written["ok"] as? Bool == true && written["focusRestored"] as? Bool == false &&
      written["reason"] == nil, "写入成功后焦点未还回也不能要求用户重贴")
let failed = targetReply(24, pasted: false, missing: true)
check(failed["ok"] as? Bool == false && failed["reason"] as? String == "missing" &&
      failed["focusRestored"] as? Bool == true, "窗口已关闭时无需切回，写入仍失败")

shortcuts.reset()
shortcuts.capturing(true)
let cancel = shortcuts.key(53, down: true, time: 150)
check(cancel.swallow && cancel.events.first?["action"] as? String == "cancel", "录音时 Esc 取消")
shortcuts.capturing(false)
check(shortcuts.key(53, down: false, time: 151).swallow, "取消后仍吞掉配对的松开")
check(!shortcuts.key(53, down: true, time: 152).swallow, "空闲时放行 Esc")
let selectionRange = NSRange(location: 7, length: 4)
func testSelection(secure: Bool = false, direct: String? = nil, range: NSRange? = selectionRange,
                   changed: Bool = false, focused: Bool = true, reply: String = "星合🚀") -> String? {
    var reads = 0
    return selectedText(secure: secure, direct: {
        check(!secure, "安全输入框不能读取文字")
        return direct
    }, range: {
        check(!secure && direct?.isEmpty != false, "直接取到文字后不再取范围")
        reads += 1
        if changed && reads > 1 { return nil }
        return range
    }, string: { requested in
        check(requested == selectionRange, "只能请求选中的非空范围")
        return reply
    }, focused: { focused })
}
check(testSelection(secure: true) == nil, "跳过安全输入框")
check(testSelection(direct: "成品") == "成品", "优先使用选中文字")
check(testSelection(direct: "成品", focused: false) == nil, "取选区时切换了焦点")
check(testSelection(direct: "") == "星合🚀", "按 UTF-16 范围读取选中文本")
check(testSelection(range: nil) == nil && testSelection(range: NSRange(location: 0, length: 0)) == nil,
      "缺失或空选区不能读取全文")
check(testSelection(changed: true) == nil && testSelection(focused: false) == nil, "选区或焦点改变时丢弃结果")
check(testSelection(reply: "额外的未选中文字") == nil, "丢弃长度不一致的结果")
print("通过协议、目标令牌、选区、热键和上游 32 条按键轨迹测试")
