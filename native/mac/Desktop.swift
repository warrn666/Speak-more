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
        guard state != "idle", let id = button.identifier?.rawValue else { return }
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

    private func label(_ text: String, width: CGFloat) -> NSTextField {
        let label = NSTextField(labelWithString: text)
        label.alignment = .center
        label.font = .systemFont(ofSize: 13, weight: .medium)
        label.lineBreakMode = .byTruncatingTail
        label.widthAnchor.constraint(lessThanOrEqualToConstant: width).isActive = true
        label.toolTip = text
        return label
    }

    func bar(_ command: Message) {
        timer?.invalidate()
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
            rows.append(label(message, width: 388))
            if state == "notice", let action = command["action"] as? String {
                controls.append(button("打开设置", action))
            }
            timer = Timer.scheduledTimer(withTimeInterval: 4, repeats: false) { [weak self] _ in self?.hide() }
        case "correction":
            let before = command["misheard"] as? String ?? ""
            let after = command["standard"] as? String ?? ""
            let pair = NSStackView(views: [label(before, width: 172), label("→", width: 20), label(after, width: 172)])
            rows.append(pair)
            controls = [button("加入", "add"), button("记录", "record"), button("忽略", "ignore")]
            let ms = command["timeoutMs"] as? Int ?? 5000
            timer = Timer.scheduledTimer(withTimeInterval: ms > 0 ? Double(ms) / 1000 : 5, repeats: false) {
                [weak self] _ in
                guard let self, self.state == "correction" else { return }
                self.hide()
                emit(["event": "click", "id": "record", "timeout": true])
            }
        default: return hide()
        }

        if !controls.isEmpty { rows.append(NSStackView(views: controls)) }
        let stack = NSStackView(views: rows)
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 5
        let surface = NSVisualEffectView(frame: NSRect(origin: .zero, size: panel.frame.size))
        surface.material = .hudWindow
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
        if !panel.isVisible, let screen = NSScreen.main {
            let frame = screen.visibleFrame
            panel.setFrameOrigin(NSPoint(x: frame.midX - panel.frame.width / 2, y: frame.minY + 24))
            panel.orderFrontRegardless()
        }
    }
}
