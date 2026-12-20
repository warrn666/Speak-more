import AppKit

let pasteTag: Int64 = 0x5350_4B48

// IOLLEvent.h 的 NX_DEVICE*KEYMASK，区分左右修饰键。
private let masks: [Int: UInt64] = [
    0x3B: 0x1, 0x38: 0x2, 0x3C: 0x4, 0x37: 0x8, 0x36: 0x10, 0x3A: 0x20, 0x3D: 0x40, 0x3E: 0x2000,
    fnKeyCode: CGEventFlags.maskSecondaryFn.rawValue,
]

final class Keyboard {
    let shortcuts = Shortcuts { CGEventSource.keyState(.hidSystemState, key: CGKeyCode($0)) }
    private var port: CFMachPort?

    func install() -> Bool {
        if port != nil { return true }
        let types: [CGEventType] = [.flagsChanged, .keyUp, .keyDown]
        let mask = types.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << $1.rawValue) }
        guard AXIsProcessTrusted(),
              let tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap,
                options: .defaultTap, eventsOfInterest: mask, callback: { _, type, event, context in
                    let keyboard = Unmanaged<Keyboard>.fromOpaque(context!).takeUnretainedValue()
                    return keyboard.handle(type, event) ? nil : Unmanaged.passUnretained(event)
                }, userInfo: Unmanaged.passUnretained(self).toOpaque()),
              let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0) else { return false }
        port = tap
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        return true
    }

    func stop() {
        if let port { CFMachPortInvalidate(port) }
        port = nil
        shortcuts.reset()
    }

    private func handle(_ type: CGEventType, _ event: CGEvent) -> Bool {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            shortcuts.reset()
            if let port { CGEvent.tapEnable(tap: port, enable: true) }
            return false
        }
        if event.getIntegerValueField(.eventSourceUserData) == pasteTag { return false }
        let code = Int(event.getIntegerValueField(.keyboardEventKeycode))
        let down: Bool
        if type == .flagsChanged {
            guard let mask = masks[code] else { return false }
            down = event.flags.rawValue & mask != 0
        } else {
            down = type == .keyDown
        }
        let result = shortcuts.key(code, down: down, time: event.timestamp / 1_000_000)
        result.events.forEach(emit)
        return result.swallow
    }
}
