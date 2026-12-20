import Foundation
import CoreFoundation

typealias Message = [String: Any]

struct Command {
    let name: String
    let fields: Message
    var text: String? { fields["text"] as? String }
    var id: Int? {
        guard let n = fields["id"] as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
              let id = Int(exactly: n.doubleValue), id > 0 else { return nil }
        return id
    }

    init?(_ line: String) {
        guard let fields = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? Message,
              let name = fields["cmd"] as? String else { return nil }
        self.name = name
        self.fields = fields
    }
}

func eventLine(_ event: Message) throws -> Data {
    var data = try JSONSerialization.data(withJSONObject: event)
    data.append(10)
    return data
}

func capability(_ level: String, reason: String? = nil) -> Message {
    var report: Message = ["available": level != "none", "level": level]
    report["reason"] = reason
    return report
}

func reply(_ event: String, _ id: Int, failure: String? = nil) -> Message {
    var message: Message = ["event": event, "id": id, "ok": failure == nil]
    message["reason"] = failure
    return message
}

func targetReply(_ id: Int, pasted: Bool, missing: Bool = false, focusRestored: Bool = true) -> Message {
    var message = reply("targetPasted", id, failure: pasted ? nil : (missing ? "missing" : "failed"))
    message["focusRestored"] = focusRestored
    return message
}

func pcmFrame(id: UInt32, payload: Data) -> Data {
    precondition(payload.count <= 65536 && payload.count.isMultiple(of: 2))
    var frame = Data()
    for field in [id, UInt32(payload.count)] {
        withUnsafeBytes(of: field.littleEndian) { frame.append(contentsOf: $0) }
    }
    frame.append(payload)
    return frame
}
