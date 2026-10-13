// Mitterflow native helper for macOS.
//
// Responsibilities (and nothing else):
//   * Watch ONLY the configured push-to-talk shortcut with a listen-only CGEventTap and report
//     down/up/chord transitions. Ordinary keystrokes never leave this process: no key identities,
//     characters or timings are written to stdout or logs.
//   * Report permission state (Accessibility, Input Monitoring).
//   * Capture the insertion target (frontmost app + focused accessibility element) at recording start
//     and verify it again before inserting.
//   * Insert text by a confirmed clipboard paste (lazy NSPasteboard data provider + synthesized Cmd+V)
//     and restore the previous clipboard when the user has not changed it in the meantime.
//
// Protocol: newline-delimited JSON. Requests on stdin: {"id":1,"cmd":"..."}. Responses on stdout:
// {"id":1,"ok":true,...}. Unsolicited events on stdout: {"evt":"..."}. Diagnostics go to stderr.

import AppKit
import ApplicationServices
import Carbon.HIToolbox
import Foundation

// MARK: - Output

let outLock = NSLock()

func emit(_ object: [String: Any]) {
    guard JSONSerialization.isValidJSONObject(object),
          let data = try? JSONSerialization.data(withJSONObject: object, options: []) else { return }
    outLock.lock()
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write("\n".data(using: .utf8)!)
    outLock.unlock()
}

func log(_ message: String) {
    FileHandle.standardError.write("[helper] \(message)\n".data(using: .utf8)!)
}

// MARK: - Permissions

func accessibilityTrusted(prompt: Bool) -> Bool {
    let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
    return AXIsProcessTrustedWithOptions([key: prompt] as CFDictionary)
}

func inputMonitoringGranted() -> Bool {
    return CGPreflightListenEventAccess()
}

func permissionState() -> [String: Any] {
    return [
        "accessibility": accessibilityTrusted(prompt: false),
        "inputMonitoring": inputMonitoringGranted(),
        "secureInput": IsSecureEventInputEnabled(),
    ]
}

// MARK: - Shortcut model

/// Device-dependent modifier bits (IOKit NX_DEVICE*KEYMASK) let us distinguish left/right keys.
enum ModifierKey: String, CaseIterable {
    case leftControl, rightControl, leftShift, rightShift, leftOption, rightOption, leftCommand, rightCommand, fn

    var deviceMask: UInt64 {
        switch self {
        case .leftControl: return 0x0000_0001
        case .leftShift: return 0x0000_0002
        case .rightShift: return 0x0000_0004
        case .leftCommand: return 0x0000_0008
        case .rightCommand: return 0x0000_0010
        case .leftOption: return 0x0000_0020
        case .rightOption: return 0x0000_0040
        case .rightControl: return 0x0000_2000
        case .fn: return CGEventFlags.maskSecondaryFn.rawValue
        }
    }

    /// Device-independent flag that is set while any key of this kind is held.
    var genericFlag: CGEventFlags {
        switch self {
        case .leftControl, .rightControl: return .maskControl
        case .leftShift, .rightShift: return .maskShift
        case .leftOption, .rightOption: return .maskAlternate
        case .leftCommand, .rightCommand: return .maskCommand
        case .fn: return .maskSecondaryFn
        }
    }

    var keyCode: CGKeyCode {
        switch self {
        case .leftControl: return CGKeyCode(kVK_Control)
        case .rightControl: return CGKeyCode(kVK_RightControl)
        case .leftShift: return CGKeyCode(kVK_Shift)
        case .rightShift: return CGKeyCode(kVK_RightShift)
        case .leftOption: return CGKeyCode(kVK_Option)
        case .rightOption: return CGKeyCode(kVK_RightOption)
        case .leftCommand: return CGKeyCode(kVK_Command)
        case .rightCommand: return CGKeyCode(kVK_RightCommand)
        case .fn: return CGKeyCode(kVK_Function)
        }
    }
}

struct HoldShortcut {
    let id: String
    let modifiers: Set<ModifierKey>
    /// Optional non-modifier key that must be held together with `modifiers`.
    let keyCode: CGKeyCode?
}

func heldModifiers(_ flags: UInt64) -> Set<ModifierKey> {
    var result = Set<ModifierKey>()
    for key in ModifierKey.allCases where flags & key.deviceMask != 0 {
        result.insert(key)
    }
    return result
}

// MARK: - Hotkey monitor (listen-only event tap)

final class HotkeyMonitor {
    var shortcuts: [HoldShortcut] = []
    private var tap: CFMachPort?
    private var source: CFRunLoopSource?
    private var active: [String: (since: Date, chordReported: Bool)] = [:]
    private var keyHeld: [String: Bool] = [:]
    private var staleTimer: Timer?
    private var staleReadings: [String: Int] = [:]

    var isRunning: Bool { tap != nil }

    func configure(_ newShortcuts: [HoldShortcut]) {
        // Release any shortcut that is currently held before replacing the configuration.
        for id in active.keys { emit(["evt": "hotkey", "id": id, "state": "up", "reason": "reconfigured"]) }
        active.removeAll()
        keyHeld.removeAll()
        shortcuts = newShortcuts
        if shortcuts.isEmpty { stop() } else { start() }
    }

    func start() {
        if tap != nil { return }
        guard inputMonitoringGranted() else {
            emit(["evt": "tap", "state": "permissionDenied"])
            return
        }
        let mask = (1 << CGEventType.flagsChanged.rawValue)
            | (1 << CGEventType.keyDown.rawValue)
            | (1 << CGEventType.keyUp.rawValue)
        let callback: CGEventTapCallBack = { _, type, event, refcon in
            let monitor = Unmanaged<HotkeyMonitor>.fromOpaque(refcon!).takeUnretainedValue()
            monitor.handle(type: type, event: event)
            return Unmanaged.passUnretained(event)
        }
        guard let created = CGEvent.tapCreate(
            tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
            eventsOfInterest: CGEventMask(mask), callback: callback,
            userInfo: Unmanaged.passUnretained(self).toOpaque())
        else {
            emit(["evt": "tap", "state": "failed"])
            return
        }
        tap = created
        source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, created, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: created, enable: true)
        emit(["evt": "tap", "state": "active"])
    }

    func stop() {
        if let tap { CGEvent.tapEnable(tap: tap, enable: false) }
        if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
        tap = nil
        source = nil
        staleTimer?.invalidate()
        staleTimer = nil
    }

    private func handle(type: CGEventType, event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
            emit(["evt": "tap", "state": "reenabled"])
            // Key-up events may have been missed while disabled: re-check physical state.
            checkStale()
            return
        }
        let flags = event.flags.rawValue
        let held = heldModifiers(flags)
        let keyCode = CGKeyCode(event.getIntegerValueField(.keyboardEventKeycode))
        let isRepeat = event.getIntegerValueField(.keyboardEventAutorepeat) != 0

        for shortcut in shortcuts {
            let modsMatch = held == shortcut.modifiers
            if let key = shortcut.keyCode {
                if type == .keyDown && keyCode == key && !isRepeat && modsMatch { keyHeld[shortcut.id] = true }
                if type == .keyUp && keyCode == key { keyHeld[shortcut.id] = false }
                let pressed = modsMatch && (keyHeld[shortcut.id] ?? false)
                transition(shortcut.id, pressed: pressed)
                if active[shortcut.id] != nil && type == .keyDown && keyCode != key { reportChord(shortcut.id) }
            } else {
                // A modifier-only shortcut starts only on a modifier transition, never on a key press.
                transition(shortcut.id, pressed: modsMatch && (type == .flagsChanged || active[shortcut.id] != nil))
                // Any non-modifier key pressed while a modifier-only shortcut is held is a chord
                // (for example Option+E typing an accent). Only the fact is reported, never the key.
                if active[shortcut.id] != nil && type == .keyDown && !isRepeat { reportChord(shortcut.id) }
            }
        }
    }

    private func transition(_ id: String, pressed: Bool) {
        if pressed && active[id] == nil {
            active[id] = (Date(), false)
            emit(["evt": "hotkey", "id": id, "state": "down"])
            ensureStaleTimer()
        } else if !pressed && active[id] != nil {
            active[id] = nil
            emit(["evt": "hotkey", "id": id, "state": "up"])
        }
    }

    private func reportChord(_ id: String) {
        guard var entry = active[id], !entry.chordReported else { return }
        entry.chordReported = true
        active[id] = entry
        emit(["evt": "hotkey", "id": id, "state": "chord"])
    }

    private func ensureStaleTimer() {
        if staleTimer != nil { return }
        staleTimer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            self?.checkStale()
        }
    }

    /// Recover from missed key-up events (sleep, tap timeout, secure input) by reading the current modifier state.
    /// Modifier keys are checked through the session's flag state (the generic Option/Command/... bit), because
    /// `keyState` is not reliable for modifier key codes. A key-up is only synthesized after two consecutive
    /// "released" readings so a single racy read cannot end a recording.
    func checkStale() {
        let flags = CGEventSource.flagsState(.combinedSessionState)
        for shortcut in shortcuts where active[shortcut.id] != nil {
            var stillDown = shortcut.modifiers.allSatisfy { flags.contains($0.genericFlag) }
            if let key = shortcut.keyCode {
                stillDown = stillDown && CGEventSource.keyState(.combinedSessionState, key: key)
            }
            if stillDown {
                staleReadings[shortcut.id] = 0
            } else {
                staleReadings[shortcut.id, default: 0] += 1
                if staleReadings[shortcut.id]! >= 2 {
                    staleReadings[shortcut.id] = 0
                    active[shortcut.id] = nil
                    keyHeld[shortcut.id] = false
                    emit(["evt": "hotkey", "id": shortcut.id, "state": "up", "reason": "stale"])
                }
            }
        }
        if active.isEmpty {
            staleTimer?.invalidate()
            staleTimer = nil
        }
    }
}

// MARK: - Insertion target

struct Target {
    let pid: pid_t
    let bundleId: String
    let appName: String
    let element: AXUIElement?
    let role: String?
    let subrole: String?
}

var targets: [String: Target] = [:]

func axString(_ element: AXUIElement, _ attribute: String) -> String? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success else { return nil }
    return value as? String
}

func focusedElement(pid: pid_t) -> AXUIElement? {
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.25)
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(app, kAXFocusedUIElementAttribute as CFString, &value) == .success,
          let raw = value, CFGetTypeID(raw) == AXUIElementGetTypeID() else { return nil }
    return (raw as! AXUIElement)
}

func isSecure(role: String?, subrole: String?) -> Bool {
    return subrole == (kAXSecureTextFieldSubrole as String) || role == "AXSecureTextField"
}

func isEditable(_ element: AXUIElement, role: String?) -> Bool {
    let editableRoles: Set<String> = ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField", "AXWebArea"]
    if let role, editableRoles.contains(role) { return true }
    var settable: DarwinBoolean = false
    if AXUIElementIsAttributeSettable(element, kAXValueAttribute as CFString, &settable) == .success, settable.boolValue {
        return true
    }
    return false
}

func describeFrontmost() -> [String: Any] {
    guard let app = NSWorkspace.shared.frontmostApplication else { return ["available": false] }
    return [
        "available": true,
        "pid": Int(app.processIdentifier),
        "bundleId": app.bundleIdentifier ?? "",
        "appName": app.localizedName ?? "",
    ]
}

func captureTarget(selfPid: pid_t) -> [String: Any] {
    guard let app = NSWorkspace.shared.frontmostApplication else {
        return ["ok": false, "reason": "no_frontmost_app"]
    }
    let pid = app.processIdentifier
    let trusted = accessibilityTrusted(prompt: false)
    var element: AXUIElement?
    var role: String?
    var subrole: String?
    var editable: Any = NSNull()
    if trusted, let focused = focusedElement(pid: pid) {
        element = focused
        role = axString(focused, kAXRoleAttribute as String)
        subrole = axString(focused, kAXSubroleAttribute as String)
        editable = isEditable(focused, role: role)
    }
    let token = UUID().uuidString
    let target = Target(pid: pid, bundleId: app.bundleIdentifier ?? "", appName: app.localizedName ?? "",
                        element: element, role: role, subrole: subrole)
    if targets.count >= 32 { targets.removeAll() } // tokens are per-session; old ones are never reused
    targets[token] = target
    return [
        "ok": true,
        "target": [
            "token": token,
            "pid": Int(pid),
            "bundleId": app.bundleIdentifier ?? "",
            "appName": app.localizedName ?? "",
            "isSelf": pid == selfPid,
            "axAvailable": element != nil,
            "role": role ?? NSNull(),
            "subrole": subrole ?? NSNull(),
            "secure": isSecure(role: role, subrole: subrole),
            "editable": editable,
        ] as [String: Any],
    ]
}

/// Returns nil when the target still has focus, otherwise the reason it does not.
func verifyTarget(_ target: Target) -> String? {
    guard let front = NSWorkspace.shared.frontmostApplication else { return "no_frontmost_app" }
    if front.processIdentifier != target.pid { return "app_changed" }
    if let original = target.element {
        guard let current = focusedElement(pid: target.pid) else { return "focus_unknown" }
        if !CFEqual(original, current) { return "focus_changed" }
        let role = axString(current, kAXRoleAttribute as String)
        let subrole = axString(current, kAXSubroleAttribute as String)
        if isSecure(role: role, subrole: subrole) { return "secure_field" }
    }
    return nil
}

// MARK: - Clipboard paste with confirmation

let concealedType = NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")
let transientType = NSPasteboard.PasteboardType("org.nspasteboard.TransientType")
let autoGeneratedType = NSPasteboard.PasteboardType("org.nspasteboard.AutoGeneratedType")

/// Snapshot of every item/type on the general pasteboard so it can be restored byte-for-byte.
func snapshotPasteboard(_ pb: NSPasteboard) -> [[NSPasteboard.PasteboardType: Data]] {
    var items: [[NSPasteboard.PasteboardType: Data]] = []
    for item in pb.pasteboardItems ?? [] {
        var entry: [NSPasteboard.PasteboardType: Data] = [:]
        for type in item.types {
            if let data = item.data(forType: type) { entry[type] = data }
        }
        if !entry.isEmpty { items.append(entry) }
    }
    return items
}

func restorePasteboard(_ pb: NSPasteboard, _ items: [[NSPasteboard.PasteboardType: Data]]) {
    pb.clearContents()
    if items.isEmpty { return }
    let restored: [NSPasteboardItem] = items.map { entry in
        let item = NSPasteboardItem()
        for (type, data) in entry { item.setData(data, forType: type) }
        return item
    }
    pb.writeObjects(restored)
}

final class LazyTextProvider: NSObject, NSPasteboardItemDataProvider {
    let text: String
    var onRead: (() -> Void)?
    private(set) var readCount = 0

    init(text: String) { self.text = text }

    func pasteboard(_ pasteboard: NSPasteboard?, item: NSPasteboardItem, provideDataForType type: NSPasteboard.PasteboardType) {
        readCount += 1
        item.setString(text, forType: type)
        onRead?()
    }

    func pasteboardFinishedWithDataProvider(_ pasteboard: NSPasteboard) {}
}

func postCommandV() -> Bool {
    // A private event source keeps physically held keys (e.g. a ⌃⌥V shortcut) out of the posted events.
    guard let source = CGEventSource(stateID: .privateState) else { return false }
    let vKey = CGKeyCode(kVK_ANSI_V)
    guard let down = CGEvent(keyboardEventSource: source, virtualKey: vKey, keyDown: true),
          let up = CGEvent(keyboardEventSource: source, virtualKey: vKey, keyDown: false) else { return false }
    // Set flags explicitly so a still-held physical modifier (e.g. the push-to-talk Option key)
    // cannot turn the paste into a different command.
    down.flags = .maskCommand
    up.flags = .maskCommand
    down.post(tap: .cghidEventTap)
    up.post(tap: .cghidEventTap)
    return true
}

/// Calls `then` once Control/Option/Command/Shift are physically released (or after `timeout`), so a
/// shortcut that triggered the paste cannot combine with the synthesized ⌘V.
func whenModifiersReleased(timeout: TimeInterval = 1.5, then: @escaping () -> Void) {
    let mask: CGEventFlags = [.maskControl, .maskAlternate, .maskCommand, .maskShift]
    let deadline = Date().addingTimeInterval(timeout)
    func check() {
        let held = !CGEventSource.flagsState(.combinedSessionState).intersection(mask).isEmpty
        if !held || Date() >= deadline { then(); return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.02) { check() }
    }
    check()
}

var activePaste: (id: Any, provider: LazyTextProvider, timer: Timer?)?

func pasteText(id: Any, text: String, timeoutMs: Int, restoreClipboard: Bool) {
    if activePaste != nil {
        emit(["id": id, "ok": false, "reason": "paste_in_progress"])
        return
    }
    let pb = NSPasteboard.general
    let saved = restoreClipboard ? snapshotPasteboard(pb) : []
    let provider = LazyTextProvider(text: text)
    let item = NSPasteboardItem()
    item.setDataProvider(provider, forTypes: [.string])
    // nspasteboard.org markers ask clipboard managers not to read or record this transient content,
    // which also keeps them from triggering the lazy provider (a false paste confirmation).
    item.setData(Data(), forType: concealedType)
    item.setData(Data(), forType: transientType)
    item.setData(Data(), forType: autoGeneratedType)
    pb.clearContents()
    pb.writeObjects([item])
    let ourChangeCount = pb.changeCount
    let started = Date()

    func finish(confirmed: Bool) {
        guard let current = activePaste else { return }
        current.timer?.invalidate()
        activePaste = nil
        // Give the target a moment to finish consuming the data before restoring.
        let delay: TimeInterval = confirmed ? 0.25 : 0
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
            var restored = false
            var userChanged = false
            if pb.changeCount == ourChangeCount {
                if restoreClipboard { restorePasteboard(pb, saved); restored = true } else { pb.clearContents() }
            } else {
                userChanged = true // someone else wrote the clipboard meanwhile: leave it alone
            }
            emit([
                "id": id, "ok": confirmed, "method": "paste", "confirmed": confirmed,
                "reason": confirmed ? NSNull() : "paste_not_observed",
                "clipboardRestored": restored, "clipboardChangedByOther": userChanged,
                "elapsedMs": Int(Date().timeIntervalSince(started) * 1000),
            ])
        }
    }

    provider.onRead = { finish(confirmed: true) }
    activePaste = (id, provider, nil)
    whenModifiersReleased {
        guard activePaste != nil else { return }
        if !postCommandV() { finish(confirmed: false); return }
        // The confirmation window starts when ⌘V is actually posted.
        let timer = Timer.scheduledTimer(withTimeInterval: Double(timeoutMs) / 1000.0, repeats: false) { _ in
            finish(confirmed: false)
        }
        activePaste?.timer = timer
    }
}

// MARK: - Request handling

let monitor = HotkeyMonitor()
let selfPid = ProcessInfo.processInfo.processIdentifier

func parseShortcut(_ dict: [String: Any]) -> HoldShortcut? {
    guard let id = dict["id"] as? String else { return nil }
    let mods = (dict["modifiers"] as? [String] ?? []).compactMap { ModifierKey(rawValue: $0) }
    let keyCode = (dict["keyCode"] as? Int).map { CGKeyCode($0) }
    if mods.isEmpty && keyCode == nil { return nil }
    return HoldShortcut(id: id, modifiers: Set(mods), keyCode: keyCode)
}

func handle(_ request: [String: Any]) {
    let id = request["id"] ?? NSNull()
    let cmd = request["cmd"] as? String ?? ""
    switch cmd {
    case "ping":
        emit(["id": id, "ok": true, "pid": Int(selfPid)])
    case "permissions":
        emit(["id": id, "ok": true].merging(permissionState()) { a, _ in a })
    case "requestAccessibility":
        _ = accessibilityTrusted(prompt: true)
        emit(["id": id, "ok": true].merging(permissionState()) { a, _ in a })
    case "requestInputMonitoring":
        let granted = CGRequestListenEventAccess()
        emit(["id": id, "ok": true, "granted": granted].merging(permissionState()) { a, _ in a })
    case "setHoldShortcuts":
        let list = (request["shortcuts"] as? [[String: Any]] ?? []).compactMap(parseShortcut)
        monitor.configure(list)
        emit(["id": id, "ok": true, "tapActive": monitor.isRunning])
    case "restartTap":
        monitor.stop()
        if !monitor.shortcuts.isEmpty { monitor.start() }
        emit(["id": id, "ok": true, "tapActive": monitor.isRunning])
    case "frontmost":
        emit(["id": id, "ok": true, "app": describeFrontmost()])
    case "captureTarget":
        var response = captureTarget(selfPid: selfPid)
        response["id"] = id
        emit(response)
    case "releaseTarget":
        if let token = request["token"] as? String { targets[token] = nil }
        emit(["id": id, "ok": true])
    case "verifyTarget":
        guard let token = request["token"] as? String, let target = targets[token] else {
            emit(["id": id, "ok": false, "reason": "unknown_target"]); return
        }
        let reason = verifyTarget(target)
        emit(["id": id, "ok": reason == nil, "reason": reason ?? NSNull()])
    case "insert":
        guard let token = request["token"] as? String, let target = targets[token] else {
            emit(["id": id, "ok": false, "reason": "unknown_target"]); return
        }
        guard let text = request["text"] as? String, !text.isEmpty else {
            emit(["id": id, "ok": false, "reason": "empty_text"]); return
        }
        guard accessibilityTrusted(prompt: false) else {
            emit(["id": id, "ok": false, "reason": "accessibility_denied"]); return
        }
        if IsSecureEventInputEnabled() && target.element == nil {
            emit(["id": id, "ok": false, "reason": "secure_input_active"]); return
        }
        if isSecure(role: target.role, subrole: target.subrole) {
            emit(["id": id, "ok": false, "reason": "secure_field"]); return
        }
        if let reason = verifyTarget(target) {
            emit(["id": id, "ok": false, "reason": reason]); return
        }
        let timeout = request["timeoutMs"] as? Int ?? 1500
        let restore = request["restoreClipboard"] as? Bool ?? true
        pasteText(id: id, text: text, timeoutMs: max(200, min(timeout, 5000)), restoreClipboard: restore)
    case "cancelPaste":
        if let current = activePaste {
            current.timer?.fire()
        }
        emit(["id": id, "ok": true])
    case "quit":
        emit(["id": id, "ok": true])
        exit(0)
    default:
        emit(["id": id, "ok": false, "reason": "unknown_command"])
    }
}

// MARK: - Main

setvbuf(stdout, nil, _IONBF, 0)
NSApplication.shared.setActivationPolicy(.prohibited)

// Exit when the parent closes stdin so the helper never outlives Mitterflow.
let inputQueue = DispatchQueue(label: "mitterflow.helper.stdin")
inputQueue.async {
    while let line = readLine(strippingNewline: true) {
        guard !line.isEmpty, let data = line.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            emit(["evt": "error", "reason": "bad_request"])
            continue
        }
        DispatchQueue.main.async { handle(object) }
    }
    DispatchQueue.main.async { exit(0) }
}

NSWorkspace.shared.notificationCenter.addObserver(
    forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { _ in
    emit(["evt": "wake"])
    monitor.checkStale()
    if !monitor.shortcuts.isEmpty && !monitor.isRunning { monitor.start() }
}

emit(["evt": "ready", "pid": Int(selfPid)].merging(permissionState()) { a, _ in a })
RunLoop.main.run()
