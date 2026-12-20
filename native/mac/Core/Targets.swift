import Foundation

/// 只在进程内保留一个窗口。令牌不能携带应用名或窗口内容。
final class Targets<Window> {
    private var latest: (token: String, window: Window)?

    func capture(_ window: Window?) -> String? {
        latest = window.map { (UUID().uuidString, $0) }
        return latest?.token
    }

    func consume(_ token: String?) -> Window? {
        guard let saved = latest, saved.token == token else { return nil }
        latest = nil
        return saved.window
    }
}
