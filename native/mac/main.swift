import AppKit
import AVFoundation

// Node 的 fd 3 必须先于 AppKit 初始化检查。
private let keyboard = Keyboard()
private let recorder = Recorder { active in keyboard.shortcuts.capturing(active) }
private let output = DispatchQueue(label: "speakmore.output")
private let windows = Windows()
private let notifications = Notifications()
private let accessibility = "请在系统设置 → 隐私与安全性 → 辅助功能中允许 SpeakMore"
private let hasSession = CGSessionCopyCurrentDictionary() != nil
private var desktop: Desktop?
private var report: [String: Message] = [:]

// 在串行队列写完整的一行，tap 和音频回调都不等待 stdout。诊断不打印原消息。
func emit(_ event: Message) {
    guard let data = try? eventLine(event) else { return }
    output.async {
        do { try FileHandle.standardOutput.write(contentsOf: data) }
        catch { exit(1) }
    }
}

private func pasteCapability() -> Message {
    guard desktop != nil else { return capability("none", reason: "no_display") }
    if AXIsProcessTrusted() && CGPreflightPostEventAccess() { return capability("shortcut") }
    return capability("clipboard", reason: accessibility)
}

private func refreshAccessibility() {
    let trusted = desktop != nil && AXIsProcessTrusted()
    let reason = desktop == nil ? "no_display" : accessibility
    if !trusted { keyboard.stop() }
    report["hotkeys"] = trusted && keyboard.install() ? capability("global") :
        capability("none", reason: trusted ? "无法监听热键，请检查输入监控权限" : reason)
    report["paste"] = pasteCapability()
    report["selection"] = trusted ? capability("direct") : capability("none", reason: reason)
    report["targetWindow"] = report["paste"]?["level"] as? String == "shortcut"
        ? capability("ax") : capability("none", reason: reason)
}

private func ready() {
    emit(["event": "ready", "version": 1, "capabilities": report])
}

private func authorize(_ name: String?, id: Int) {
    func answer(_ result: Message) {
        emit(["event": "authorized", "id": id, "capability": result])
    }

    switch name {
    case "paste":
        guard desktop != nil else { return answer(pasteCapability()) }
        if !AXIsProcessTrusted() {
            _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary)
        }
        let until = ProcessInfo.processInfo.systemUptime + 120
        func checkTrust() {
            if AXIsProcessTrusted() {
                // 此前 Node 没有下发 bind。刷新整份报告让它同时启用热键、取选区和锁定窗口。
                if report["paste"]?["level"] as? String != "shortcut" {
                    refreshAccessibility()
                    ready()
                }
                answer(pasteCapability())
            } else if ProcessInfo.processInfo.systemUptime >= until {
                answer(pasteCapability())
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { checkTrust() }
            }
        }
        checkTrust()
    case "recording":
        var answered = false
        func finish() {
            guard !answered else { return }
            answered = true
            let result = recorder.report()
            report["recording"] = result
            answer(result)
        }
        guard AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined else { return finish() }
        // Node 等 3 秒。系统弹框可能更久，超时前先回当前状态，允许用户授权后复查。
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { finish() }
        AVCaptureDevice.requestAccess(for: .audio) { _ in DispatchQueue.main.async { finish() } }
    default: answer(capability("none", reason: "unsupported"))
    }
}

private func handle(_ command: Command) {
    let fields = command.fields
    switch command.name {
    case "bind":
        let ids = (fields["bindings"] as? [Message] ?? []).compactMap { $0["id"] as? String }
        emit(keyboard.shortcuts.bind(ids, failure: report["hotkeys"]?["reason"] as? String))
    case "bar": desktop?.bar(fields)
    case "level": desktop?.level(fields["value"] as? Double ?? 0)
    case "tray": desktop?.tray(fields)
    case "notify": notifications.notify(fields)
    default:
        guard let id = command.id else { return }
        switch command.name {
        case "record", "stop", "cancel":
            recorder.handle(command.name, id: id)
        case "selection", "captureTarget", "pasteTarget", "paste", "clipboard":
            windows.handle(command, id: id, hasDisplay: desktop != nil)
        case "authorize": authorize(fields["name"] as? String, id: id)
        case "configureShortcuts": emit(reply("configured", id, failure: "unsupported"))
        case "secretSet", "secretGet", "secretDelete": Secrets.handle(command, id: id)
        default: break
        }
    }
}

private func start(_ notificationReport: Message) {
    report["notifications"] = notificationReport
    report["secrets"] = Secrets.report()
    report["recording"] = recorder.report()
    report["bar"] = desktop != nil ? capability("overlay") : capability("none", reason: "no_display")
    report["tray"] = desktop?.hasTray == true ? capability("menu") : capability("none", reason: "no_system_tray")
    refreshAccessibility()
    ready()
    DispatchQueue.global().async {
        while let line = readLine() {
            if let command = Command(line) { DispatchQueue.main.async { handle(command) } }
        }
        DispatchQueue.main.async {
            keyboard.stop()
            recorder.shutdown()
            output.sync {}
            exit(0)
        }
    }
}

signal(SIGPIPE, SIG_IGN)
if hasSession {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    if !NSScreen.screens.isEmpty { desktop = Desktop() }
    DispatchQueue.main.async { notifications.probe(start) }
    app.run()
} else {
    start(capability("none", reason: "no_display"))
    dispatchMain()
}
