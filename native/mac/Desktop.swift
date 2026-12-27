import AppKit

private final class FloatingBar: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

private final class BarButton: NSButton {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

final class Desktop: NSObject {
    private let panel: FloatingBar
    private let meter = NSProgressIndicator()
    private let status: NSStatusItem
    private var timer: Timer?
    private var state = "idle"

    var hasTray: Bool { status.button != nil }

    override init() {
        panel = FloatingBar(contentRect: NSRect(x: 0, y: 0, width: 416, height: 78),
                            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
        status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        super.init()
        panel.isFloatingPanel = true
        panel.level = .statusBar
        panel.hidesOnDeactivate = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        meter.isIndeterminate = false
        meter.minValue = 0
        meter.maxValue = 1
        meter.widthAnchor.constraint(equalToConstant: 128).isActive = true
        status.button?.image = NSImage(systemSymbolName: "mic.fill", accessibilityDescription: "SpeakMore")
    }

    func tray(_ message: Message) {
        let menu = NSMenu()
        menu.autoenablesItems = false
        for entry in message["items"] as? [Message] ?? [] {
            guard let id = entry["id"] as? String, let label = entry["label"] as? String else { continue }
            let item = NSMenuItem(title: label, action: #selector(menuClick(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = id
            item.isEnabled = entry["enabled"] as? Bool ?? true
            item.state = entry["checked"] as? Bool == true ? .on : .off
            menu.addItem(item)
        }
        status.button?.toolTip = message["tooltip"] as? String
        status.menu = menu
    }

    @objc private func menuClick(_ item: NSMenuItem) {
        if let id = item.representedObject as? String { emit(["event": "click", "id": id]) }
    }

    func level(_ value: Double) {
        if state == "recording" { meter.doubleValue = min(1, max(0, value)) }
    }

    private func hide() {
        timer?.invalidate()
        timer = nil
        state = "idle"
        panel.orderOut(nil)
    }

    @objc private func barClick(_ button: NSButton) {
        guard state != "idle", button.window === panel, let id = button.identifier?.rawValue else { return }
        if state == "correction" || state == "notice" { hide() }
        emit(["event": "click", "id": id])
    }

    private func button(_ title: String, _ id: String) -> NSButton {
        let button = BarButton(title: title, target: self, action: #selector(barClick(_:)))
        button.identifier = NSUserInterfaceItemIdentifier(id)
        button.bezelStyle = .rounded
        button.toolTip = ["cancel": "取消", "confirm": "确认"][id]
        return button
    }

    private func label(_ text: String, width: CGFloat, size: CGFloat = 13,
                       weight: NSFont.Weight = .medium) -> NSTextField {
        let label = NSTextField(labelWithString: text)
        label.alignment = .center
        label.font = .systemFont(ofSize: size, weight: weight)
        label.lineBreakMode = .byTruncatingTail
        label.widthAnchor.constraint(lessThanOrEqualToConstant: width).isActive = true
        label.toolTip = text
        return label
    }

    // 按截止时间刷新，同一时刻只保留一个计时器。换下一对或开始听写时取消旧回调。
    private func countdown(_ hint: NSTextField, template: String, until deadline: TimeInterval) {
        let remaining = deadline - ProcessInfo.processInfo.systemUptime
        guard remaining > 0 else {
            hide()
            emit(["event": "click", "id": "record", "timeout": true])
            return
        }
        let seconds = Int(ceil(remaining))
        hint.stringValue = template.replacingOccurrences(of: "{seconds}", with: String(seconds))
        timer = Timer.scheduledTimer(withTimeInterval: remaining - Double(seconds - 1),
                                     repeats: false) { [weak self] current in
            guard let self, self.timer === current, self.state == "correction" else { return }
            self.countdown(hint, template: template, until: deadline)
        }
    }

    private func correctionRows(_ command: Message) -> [NSView] {
        let copy = command["review"] as? [String: String] ?? [:]
        let title = label(copy["title"] ?? "下次听写采用新写法？", width: 388, weight: .medium)
        let before = label(command["misheard"] as? String ?? "", width: 170, size: 18, weight: .regular)
        let after = label(command["standard"] as? String ?? "", width: 170, size: 18, weight: .bold)
        for word in [before, after] { word.lineBreakMode = .byTruncatingMiddle }
        let pair = NSStackView(views: [before, label("→", width: 22, size: 16), after])
        var rows: [NSView] = [title, pair]
        if let destination = copy["destination"] {
            let book = label(destination, width: 388, size: 12, weight: .regular)
            rows.append(book)
        }
        let add = button(copy["add"] ?? "加入词典", "add")
        add.bezelColor = .controlAccentColor
        add.image = NSImage(systemSymbolName: "plus.circle.fill", accessibilityDescription: nil)
        add.imagePosition = .imageLeading
        let later = button(copy["record"] ?? "稍后处理", "record")
        let ignore = button(copy["ignore"] ?? "以后忽略", "ignore")
        rows.append(NSStackView(views: [add, later, ignore]))
        let hint = label("", width: 388, size: 12)
        hint.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular)
        hint.toolTip = nil
        let template = copy["countdown"] ?? "{seconds} 秒后转入待处理，不会自动加入词典"
        let ms = command["timeoutMs"] as? Int ?? 5000
        let deadline = ProcessInfo.processInfo.systemUptime + (ms > 0 ? Double(ms) / 1000 : 5)
        countdown(hint, template: template, until: deadline)
        rows.append(hint)
        return rows
    }

    func bar(_ command: Message) {
        timer?.invalidate()
        timer = nil
        let next = command["state"] as? String ?? "idle"
        if next != "recording" || state != next { meter.doubleValue = 0 }
        state = next
        let message = command["message"] as? String ?? ""
        var rows: [NSView] = []
        var controls: [NSView] = []
        switch state {
        case "starting", "recording", "finishing":
            let caption = state == "starting" ? "正在开麦" : state == "recording" ? "正在录音" : "正在整理"
            rows.append(label(message.isEmpty ? caption : caption + "  ·  " + message, width: 388))
            if state != "finishing" { controls.append(button("✕", "cancel")) }
            if state == "recording" {
                meter.removeFromSuperview()
                controls += [meter, button("✓", "confirm")]
            }
        case "done":
            rows.append(label(message.isEmpty ? "已写好" : message, width: 388))
        case "notice", "error":
            let detail = label(message, width: 388)
            detail.maximumNumberOfLines = 2
            detail.lineBreakMode = .byWordWrapping
            detail.preferredMaxLayoutWidth = 388
            rows.append(detail)
            if state == "notice", let action = command["action"] as? String {
                controls.append(button(command["actionLabel"] as? String ?? "打开设置", action))
            }
            timer = Timer.scheduledTimer(withTimeInterval: command["actionLabel"] == nil ? 4 : 8,
                                         repeats: false) { [weak self] _ in self?.hide() }
        case "correction":
            rows = correctionRows(command)
        default: return hide()
        }

        if !controls.isEmpty { rows.append(NSStackView(views: controls)) }
        let stack = NSStackView(views: rows)
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = state == "correction" ? 7 : 5
        // 内容变化时保持底边位置。离开纠正状态后恢复录音条的紧凑尺寸。
        let size = stack.fittingSize
        let frame = NSRect(origin: panel.frame.origin,
                           size: NSSize(width: max(416, ceil(size.width) + 32),
                                        height: max(78, ceil(size.height) + 28)))
        panel.setFrame(frame, display: false)
        let surface = NSVisualEffectView(frame: NSRect(origin: .zero, size: panel.frame.size))
        surface.material = state == "correction" ? .popover : .hudWindow
        surface.state = .active
        surface.wantsLayer = true
        surface.layer?.cornerRadius = 20
        surface.layer?.masksToBounds = true
        stack.translatesAutoresizingMaskIntoConstraints = false
        surface.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: surface.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: surface.centerYAnchor),
        ])
        panel.contentView = surface
        if let screen = panel.isVisible ? panel.screen : NSScreen.main {
            let frame = screen.visibleFrame
            panel.setFrameOrigin(NSPoint(x: frame.midX - panel.frame.width / 2, y: frame.minY + 24))
            if !panel.isVisible { panel.orderFrontRegardless() }
        }
    }
}
