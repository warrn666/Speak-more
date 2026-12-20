import Foundation
import Security
import UserNotifications

enum Secrets {
    private static let queue = DispatchQueue(label: "speakmore.keychain")

    static func report() -> Message {
        var keychain: SecKeychain?
        var status: SecKeychainStatus = 0
        guard SecKeychainCopyDefault(&keychain) == errSecSuccess, let keychain,
              SecKeychainGetStatus(keychain, &status) == errSecSuccess else {
            return capability("none", reason: "no_keychain")
        }
        guard status & kSecUnlockStateStatus != 0 else { return capability("none", reason: "locked") }
        guard status & kSecReadPermStatus != 0, status & kSecWritePermStatus != 0 else {
            return capability("none", reason: "permission_denied")
        }
        return capability("keychain")
    }

    static func handle(_ command: Command, id: Int) {
        queue.async {
            let failed = reply("secret", id, failure: "unavailable")
            guard let provider = command.fields["provider"] as? String, !provider.isEmpty else {
                return emit(failed)
            }
            var query: Message = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: "io.github.warrn666.VoiceInput",
                kSecAttrAccount as String: provider,
            ]
            var event = reply("secret", id)
            var status: OSStatus
            switch command.name {
            case "secretGet":
                query[kSecReturnData as String] = true
                query[kSecMatchLimit as String] = kSecMatchLimitOne
                var result: CFTypeRef?
                status = SecItemCopyMatching(query as CFDictionary, &result)
                if status == errSecItemNotFound {
                    event["value"] = NSNull()
                    status = errSecSuccess
                } else if let data = result as? Data, let value = String(data: data, encoding: .utf8) {
                    event["value"] = value
                } else { return emit(failed) }
            case "secretSet":
                guard let value = command.fields["value"] as? String else { return emit(failed) }
                let update = [kSecValueData as String: Data(value.utf8)]
                status = SecItemUpdate(query as CFDictionary, update as CFDictionary)
                if status == errSecItemNotFound {
                    query[kSecValueData as String] = Data(value.utf8)
                    status = SecItemAdd(query as CFDictionary, nil)
                }
            case "secretDelete":
                status = SecItemDelete(query as CFDictionary)
                if status == errSecItemNotFound { status = errSecSuccess }
            default: return
            }
            emit(status == errSecSuccess ? event : failed)
        }
    }
}

final class Notifications: NSObject, UNUserNotificationCenterDelegate {
    private var center: UNUserNotificationCenter?

    func probe(_ complete: @escaping (Message) -> Void) {
        let unavailable = capability("none", reason: "no_notification_service")
        // 裸命令行程序不能安全调用 current()，构建脚本把可执行文件放在独立的 .app 中。
        guard Bundle.main.bundleURL.pathExtension == "app", Bundle.main.bundleIdentifier != nil else {
            return complete(unavailable)
        }
        let service = UNUserNotificationCenter.current()
        center = service
        service.delegate = self
        var answered = false
        func finish(_ result: Message) {
            guard !answered else { return }
            answered = true
            complete(result)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { finish(unavailable) }
        service.getNotificationSettings { settings in
            DispatchQueue.main.async {
                switch settings.authorizationStatus {
                case .authorized, .provisional: finish(capability("system"))
                case .notDetermined: finish(capability("system", reason: "待首次通知时授权"))
                case .denied: finish(capability("none", reason: "请在系统设置 → 通知中允许 SpeakMore"))
                default: finish(unavailable)
                }
            }
        }
    }

    func notify(_ command: Message) {
        guard let center, let message = command["message"] as? String else { return }
        let content = UNMutableNotificationContent()
        content.title = "SpeakMore"
        content.body = message
        if let action = command["action"] as? String { content.userInfo = ["action": action] }
        let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
        center.requestAuthorization(options: [.alert]) { granted, _ in
            if granted { center.add(request) { _ in } }
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        if response.actionIdentifier == UNNotificationDefaultActionIdentifier, let action = info["action"] as? String {
            emit(["event": "click", "id": action])
        }
        completionHandler()
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner])
    }
}
