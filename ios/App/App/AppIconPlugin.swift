import Foundation
import UIKit
import Capacitor

@objc(AppIconPlugin)
public class AppIconPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppIconPlugin"
    public let jsName = "AppIcon"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setIcon", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getIcon", returnType: CAPPluginReturnPromise)
    ]

    private let storageKey = "app_icon_variant"
    private let defaultIcon = "C"

    override public func load() {
        DispatchQueue.main.async { [weak self] in
            self?.applyStoredIcon()
        }
    }

    @objc public func setIcon(_ call: CAPPluginCall) {
        let icon = normalize(call.getString("icon") ?? defaultIcon)
        DispatchQueue.main.async { [weak self] in
            self?.applyIcon(icon, call: call)
        }
    }

    @objc public func getIcon(_ call: CAPPluginCall) {
        let icon = UserDefaults.standard.string(forKey: storageKey) ?? defaultIcon
        call.resolve(["icon": normalize(icon)])
    }

    private func applyStoredIcon() {
        let icon = UserDefaults.standard.string(forKey: storageKey) ?? defaultIcon
        applyIcon(normalize(icon), call: nil)
    }

    private func applyIcon(_ icon: String, call: CAPPluginCall?) {
        guard UIApplication.shared.supportsAlternateIcons else {
            UserDefaults.standard.set(icon, forKey: storageKey)
            call?.resolve(["success": true, "icon": icon])
            return
        }

        let alternateName: String? = icon == "C" ? nil : icon
        UIApplication.shared.setAlternateIconName(alternateName) { error in
            if let error = error {
                call?.reject("Failed to change app icon: \(error.localizedDescription)")
                return
            }

            UserDefaults.standard.set(icon, forKey: self.storageKey)
            call?.resolve(["success": true, "icon": icon])
        }
    }

    private func normalize(_ raw: String) -> String {
        switch raw {
        case "A", "B", "C":
            return raw
        default:
            return defaultIcon
        }
    }
}