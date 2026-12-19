// Test tool (not shipped): prints the frontmost app and the value of its focused text element.
// Used to verify what Mitterflow inserted into a dedicated test document. Requires Accessibility.
import AppKit
import ApplicationServices

guard let app = NSWorkspace.shared.frontmostApplication else { print("no frontmost app"); exit(1) }
let ax = AXUIElementCreateApplication(app.processIdentifier)
var focused: CFTypeRef?
let err = AXUIElementCopyAttributeValue(ax, kAXFocusedUIElementAttribute as CFString, &focused)
var value: CFTypeRef?
if err == .success, let el = focused {
    AXUIElementCopyAttributeValue(el as! AXUIElement, kAXValueAttribute as CFString, &value)
}
let out: [String: Any] = ["app": app.localizedName ?? "", "bundleId": app.bundleIdentifier ?? "", "trusted": AXIsProcessTrusted(), "axError": err.rawValue, "value": (value as? String) ?? NSNull()]
print(String(data: try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys]), encoding: .utf8)!)
