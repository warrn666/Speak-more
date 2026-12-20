import Foundation

/// Node 给的 preferred_trigger 是 XDG 建议值。macOS 按动作挑选键位，避免覆盖系统的 ⌘H。
final class Shortcuts {
    private let matcher: Matcher
    private var optionDown: UInt64?
    private let defaults: [(Binding, String)] = [
        (Binding(id: "dictate", mods: [61], key: nil, capturing: false), "右 Option"),
        (Binding(id: "correct", mods: [61], key: 49, capturing: false), "右 Option + 空格"),
        (Binding(id: "cancel", mods: [], key: 53, capturing: true), "Esc"),
    ]

    init(stillDown: @escaping (Int) -> Bool) {
        matcher = Matcher(stillDown: stillDown)
    }

    func bind(_ actions: [String], failure: String? = nil) -> Message {
        let enabled = defaults.filter { failure == nil && actions.contains($0.0.id) }
        optionDown = nil
        _ = matcher.bind(enabled.map { $0.0 })
        var labels: [String: String] = [:]
        for action in actions { labels[action] = "" }
        for (binding, label) in enabled { labels[binding.id] = label }
        let rejected = actions.filter { $0 != "switchScene" && labels[$0] == "" }
        var event: Message = ["event": "bound", "bindings": labels, "rejected": rejected, "configurable": false]
        event["reason"] = failure
        return event
    }

    func capturing(_ active: Bool) { matcher.setCapturing(active) }

    func reset() {
        optionDown = nil
        _ = matcher.reset()
        for code in modifierKeyCodes { _ = matcher.onKey(code, down: false, timeMs: 0) }
    }

    func key(_ code: Int, down: Bool, time: UInt64) -> (swallow: Bool, events: [Message]) {
        let result = matcher.onKey(code, down: down, timeMs: time)
        var events: [Message] = []
        func send(_ action: String, _ pressed: Bool, _ timestamp: UInt64) {
            events.append(["event": "binding", "source": "portal", "action": action,
                           "down": pressed, "timestamp": timestamp])
        }
        for event in result.events {
            switch event {
            case .binding("dictate", true):
                optionDown = time
            case .binding("dictate", false):
                // 等到松开才知道是单按。保留实际时间，长按仍交给 Node 判断。
                if let start = optionDown {
                    send("dictate", true, start)
                    send("dictate", false, time)
                    optionDown = nil
                }
            case .interrupted:
                optionDown = nil
            case let .binding(action, pressed):
                optionDown = nil
                send(action, pressed, time)
            }
        }
        return (result.swallow, events)
    }
}
