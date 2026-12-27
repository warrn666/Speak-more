import AppKit

private func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
    return value
}

private func child(_ element: AXUIElement, _ name: String) -> AXUIElement? {
    guard let value = attribute(element, name), CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    let result = value as! AXUIElement
    AXUIElementSetMessagingTimeout(result, 0.1)
    return result
}

private func system() -> AXUIElement {
    let element = AXUIElementCreateSystemWide()
    AXUIElementSetMessagingTimeout(element, 0.1)
    return element
}

private func selection(in element: AXUIElement) -> String? {
    let secure = attribute(element, kAXSubroleAttribute) as? String == kAXSecureTextFieldSubrole
    return selectedText(secure: secure, direct: {
        attribute(element, kAXSelectedTextAttribute) as? String
    }, range: {
        guard let raw = attribute(element, kAXSelectedTextRangeAttribute),
              CFGetTypeID(raw) == AXValueGetTypeID() else { return nil }
        var range = CFRange()
        guard AXValueGetValue(raw as! AXValue, .cfRange, &range) else { return nil }
        return NSRange(location: range.location, length: range.length)
    }, string: { selected in
        var range = CFRange(location: selected.location, length: selected.length)
        var value: CFTypeRef?
        guard let parameter = AXValueCreate(.cfRange, &range),
              AXUIElementCopyParameterizedAttributeValue(element, kAXStringForRangeParameterizedAttribute as CFString,
                                                         parameter, &value) == .success else { return nil }
        return value as? String
    }, focused: {
        guard let current = child(system(), kAXFocusedUIElementAttribute) else { return false }
        return CFEqual(current, element)
    })
}

private struct Window {
    let app: AXUIElement
    let window: AXUIElement
    let pid: pid_t

    static func focused() -> Window? {
        var pid: pid_t = 0
        guard AXIsProcessTrusted(), let app = child(system(), kAXFocusedApplicationAttribute),
              let window = child(app, kAXFocusedWindowAttribute),
              AXUIElementGetPid(window, &pid) == .success, pid > 0 else { return nil }
        return Window(app: app, window: window, pid: pid)
    }

    func matches(_ other: Window?) -> Bool {
        guard let other else { return false }
        return pid == other.pid && CFEqual(window, other.window)
    }

    var missing: Bool {
        var role: CFTypeRef?
        return (kill(pid, 0) != 0 && errno == ESRCH) ||
            AXUIElementCopyAttributeValue(window, kAXRoleAttribute as CFString, &role) == .invalidUIElement
    }

    func activate(until deadline: TimeInterval) -> Bool {
        _ = AXUIElementSetAttributeValue(app, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
        _ = AXUIElementSetAttributeValue(window, kAXMainAttribute as CFString, kCFBooleanTrue)
        _ = AXUIElementPerformAction(window, kAXRaiseAction as CFString)
        repeat {
            if matches(Window.focused()) { return true }
            Thread.sleep(forTimeInterval: 0.025)
        } while ProcessInfo.processInfo.systemUptime < deadline
        return false
    }
}

// AppKit 剪贴板只在主线程访问。完整保存每一项的每一种格式，读不全就不覆盖。
private struct Clipboard {
    let items: [NSPasteboardItem]
    let generation: Int

    static func replace(with text: String) -> Clipboard? {
        let board = NSPasteboard.general
        let before = board.changeCount
        var items: [NSPasteboardItem] = []
        for original in board.pasteboardItems ?? [] {
            let copy = NSPasteboardItem()
            for type in original.types {
                guard let data = original.data(forType: type), copy.setData(data, forType: type) else { return nil }
            }
            items.append(copy)
        }
        let transient = NSPasteboardItem()
        guard transient.setString(text, forType: .string),
              transient.setData(Data(), forType: .init("org.nspasteboard.TransientType")),
              board.changeCount == before else { return nil }
        board.clearContents()
        guard board.writeObjects([transient]) else {
            if !items.isEmpty { board.writeObjects(items) }
            return nil
        }
        return Clipboard(items: items, generation: board.changeCount)
    }

    var unchanged: Bool { NSPasteboard.general.changeCount == generation }

    func restore() -> Bool {
        guard unchanged else { return false }
        let board = NSPasteboard.general
        board.clearContents()
        return items.isEmpty || board.writeObjects(items)
    }
}

/// AX 会等待其他进程。单独排队，主线程仍可响应 tap，复制也不会插进粘贴与还原之间。
final class Windows {
    private let queue = DispatchQueue(label: "speakmore.windows")
    private let targets = Targets<Window>()

    func handle(_ command: Command, id: Int, hasDisplay: Bool) {
        let start = ProcessInfo.processInfo.systemUptime
        queue.async { [self] in
            switch command.name {
            case "captureTarget":
                let token = targets.capture(hasDisplay && CGPreflightPostEventAccess() ? Window.focused() : nil)
                var response: Message = ["event": "targetCaptured", "id": id, "target": NSNull()]
                if let token { response["target"] = token } else { response["reason"] = "failed" }
                emit(response)
            case "pasteTarget":
                let target = targets.consume(command.fields["target"] as? String)
                guard let target, let text = command.text, command.fields["mode"] as? String == "shortcut" else {
                    return emit(targetReply(id, pasted: false))
                }
                emit(write(text, to: target, id: id, start: start))
            case "paste":
                let ok = hasDisplay && command.fields["mode"] as? String == "shortcut" &&
                    command.text.map { paste($0, target: nil, until: start + 2) } == true
                emit(reply("pasted", id, failure: ok ? nil : "unsupported"))
            case "clipboard":
                let ok = DispatchQueue.main.sync { () -> Bool in
                    guard hasDisplay, let text = command.text, !NSScreen.screens.isEmpty else { return false }
                    NSPasteboard.general.clearContents()
                    return NSPasteboard.general.setString(text, forType: .string)
                }
                emit(reply("copied", id, failure: ok ? nil : "unavailable"))
            case "selection":
                let trusted = hasDisplay && AXIsProcessTrusted()
                if trusted, let element = child(system(), kAXFocusedUIElementAttribute),
                   let text = selection(in: element) {
                    emit(["event": "selection", "id": id, "text": text, "via": "direct"])
                } else {
                    emit(["event": "selection", "id": id, "text": "", "via": NSNull(),
                          "reason": trusted ? "none" : "unavailable"])
                }
            default: break
            }
        }
    }

    private func write(_ text: String, to target: Window, id: Int, start: TimeInterval) -> Message {
        if target.missing { return targetReply(id, pasted: false, missing: true) }
        guard let previous = Window.focused(), ProcessInfo.processInfo.systemUptime < start + 1 else {
            return targetReply(id, pasted: false)
        }
        if target.matches(previous) {
            let pasted = paste(text, target: target, until: start + 2)
            return targetReply(id, pasted: pasted, missing: !pasted && target.missing)
        }

        let minimized = attribute(target.window, kAXMinimizedAttribute) as? Bool == true
        if minimized {
            _ = AXUIElementSetAttributeValue(target.window, kAXMinimizedAttribute as CFString, kCFBooleanFalse)
        }
        let activated = target.activate(until: start + 1.2)
        let pasted = activated && paste(text, target: target, until: start + 1.6)
        // 激活失败也可能已经切换应用，仍需确认焦点还给了之前的窗口。
        let returned = previous.matches(Window.focused()) || previous.activate(until: start + 2.6)
        if minimized {
            _ = AXUIElementSetAttributeValue(target.window, kAXMinimizedAttribute as CFString, kCFBooleanTrue)
        }
        return targetReply(id, pasted: pasted, missing: !pasted && target.missing, focusRestored: returned)
    }

    private func paste(_ text: String, target: Window?, until deadline: TimeInterval) -> Bool {
        guard AXIsProcessTrusted(), CGPreflightPostEventAccess(),
              let source = CGEventSource(stateID: .combinedSessionState),
              let down = CGEvent(keyboardEventSource: source, virtualKey: 9, keyDown: true),
              let up = CGEvent(keyboardEventSource: source, virtualKey: 9, keyDown: false),
              let saved = DispatchQueue.main.sync(execute: { Clipboard.replace(with: text) }) else { return false }
        let focused = target.map { $0.matches(Window.focused()) } ?? true
        let send = focused && DispatchQueue.main.sync { saved.unchanged } &&
            ProcessInfo.processInfo.systemUptime < deadline
        if send {
            for event in [down, up] {
                event.flags = .maskCommand
                event.setIntegerValueField(.eventSourceUserData, value: pasteTag)
                if let target { event.postToPid(target.pid) } else { event.post(tap: .cghidEventTap) }
            }
            Thread.sleep(forTimeInterval: 0.3)
        }
        let restored = DispatchQueue.main.sync { saved.restore() }
        // 定向粘贴已发出，剪贴板内容变化也不能让用户重复粘贴。
        return send && (target != nil || restored)
    }
}
