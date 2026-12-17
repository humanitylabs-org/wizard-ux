import UserNotifications

/// Notification Service Extension (wizard-ux issue 3063): runs before iOS shows a push that has `mutable-content`.
/// It opens the sealed preview the box sent (WizardPushSeal, WizardPushCrypto) and shows the real title and words; when
/// it can't (no pairing keys, another install, a changed byte, time running out), the generic alert Apple carried
/// ("New message") is what shows.
final class NotificationService: UNNotificationServiceExtension {
    private var handler: ((UNNotificationContent) -> Void)?
    private var original: UNNotificationContent?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        handler = contentHandler
        original = request.content
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent,
              let preview = WizardPushSeal.preview(request.content.userInfo, keys: WizardPushKeychain.load(),
                                                   open: WizardPushCrypto.open) else {
            return finish(request.content)
        }
        content.title = preview.title
        content.body = preview.body
        if !preview.app.isEmpty { content.subtitle = preview.app }
        content.userInfo["wz"] = nil
        finish(content)
    }

    override func serviceExtensionTimeWillExpire() {
        if let original = original { finish(original) }
    }

    private func finish(_ content: UNNotificationContent) {
        handler?(content)
        handler = nil
    }
}
