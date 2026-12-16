import AppKit
import ApplicationServices
import Carbon

struct PasteTarget {
    let token: Int
    let pid: pid_t
    let element: AXUIElement?
}

private var shortcut: EventHotKeyRef?
private var keyPressed = false
private var sequence = 0
private var target: PasteTarget?
private var restoreClipboard: (() -> Void)?

func emit(_ message: [String: Any]) {
    guard var data = try? JSONSerialization.data(withJSONObject: message) else { return }
    data.append(10)
    FileHandle.standardOutput.write(data)
}

func focusedElement(in root: AXUIElement) -> AXUIElement? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(root, kAXFocusedUIElementAttribute as CFString, &value) == .success,
          let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

func focusedElement(_ pid: pid_t) -> AXUIElement? {
    if let element = focusedElement(in: AXUIElementCreateApplication(pid)) { return element }
    var focusedPID: pid_t = 0
    guard let element = focusedElement(in: AXUIElementCreateSystemWide()),
          AXUIElementGetPid(element, &focusedPID) == .success, focusedPID == pid else { return nil }
    return element
}

func secureField(_ element: AXUIElement) -> Bool {
    var value: CFTypeRef?
    AXUIElementCopyAttributeValue(element, kAXSubroleAttribute as CFString, &value)
    return (value as? String) == kAXSecureTextFieldSubrole
}

func bind(_ key: UInt32, _ modifiers: UInt32) -> OSStatus {
    if let shortcut { UnregisterEventHotKey(shortcut) }
    shortcut = nil
    keyPressed = false
    return RegisterEventHotKey(key, modifiers, EventHotKeyID(signature: 0x564D4548, id: 1),
                               GetApplicationEventTarget(), 0, &shortcut)
}

func paste(_ text: String, token: Int) -> String? {
    guard AXIsProcessTrusted() else {
        return "Enable Accessibility for Voice Me to paste into other apps."
    }
    guard let target, target.token == token,
          NSWorkspace.shared.frontmostApplication?.processIdentifier == target.pid else {
        return "The active app changed. Copy the transcript from Voice Me."
    }
    let current = focusedElement(target.pid)
    guard current.map(secureField) != true else {
        return "Voice Me cannot paste into a secure field. Copy the transcript from Voice Me."
    }
    // Some editors do not expose a focused element. In that case the paste is scoped to the original app.
    if let original = target.element, current.map({ CFEqual(original, $0) }) != true {
        return "Voice Me could not verify the original text field. Copy the transcript from Voice Me."
    }
    guard NSWorkspace.shared.frontmostApplication?.processIdentifier == target.pid else {
        return "The active app changed. Copy the transcript from Voice Me."
    }
    guard let source = CGEventSource(stateID: .combinedSessionState),
          let down = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(kVK_ANSI_V), keyDown: true),
          let up = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(kVK_ANSI_V), keyDown: false) else {
        return "Voice Me could not send the paste shortcut."
    }

    restoreClipboard?()
    let board = NSPasteboard.general
    let items = (board.pasteboardItems ?? []).map { original in
        let item = NSPasteboardItem()
        for type in original.types {
            if let data = original.data(forType: type) { item.setData(data, forType: type) }
        }
        return item
    }
    board.clearContents()
    guard board.setString(text, forType: .string) else {
        if !items.isEmpty { board.writeObjects(items) }
        return "Voice Me could not access the clipboard."
    }
    let changeCount = board.changeCount
    restoreClipboard = {
        guard board.changeCount == changeCount else { return }
        board.clearContents()
        if !items.isEmpty { board.writeObjects(items) }
    }
    down.flags = .maskCommand
    up.flags = .maskCommand
    down.postToPid(target.pid)
    up.postToPid(target.pid)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
        guard board.changeCount == changeCount else { return }
        restoreClipboard?()
        restoreClipboard = nil
    }
    return nil
}

func command(_ line: String) {
    guard let data = line.data(using: .utf8),
          let args = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let id = args["id"] as? Int,
          let action = args["action"] as? String else { return }

    var reply: [String: Any] = ["id": id]
    switch action {
    case "bind":
        if let key = args["key"] as? UInt32, let modifiers = args["modifiers"] as? UInt32 {
            let status = bind(key, modifiers)
            if status != noErr { reply["error"] = "Shortcut unavailable (macOS error \(status))." }
        } else {
            reply["error"] = "Invalid shortcut."
        }
    case "accessibility":
        if args["prompt"] as? Bool == true {
            let options = ["AXTrustedCheckOptionPrompt": true] as CFDictionary
            reply["trusted"] = AXIsProcessTrustedWithOptions(options)
        } else {
            reply["trusted"] = AXIsProcessTrusted()
        }
    case "paste":
        if let text = args["text"] as? String, let token = args["token"] as? Int {
            reply["error"] = paste(text, token: token)
        } else {
            reply["error"] = "Invalid paste request."
        }
    default:
        reply["error"] = "Unknown command."
    }
    emit(reply)
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
var eventTypes = [
    EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)),
    EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased)),
]
let handlerStatus = InstallEventHandler(GetApplicationEventTarget(), { _, event, _ in
    guard let event else { return OSStatus(eventNotHandledErr) }
    switch GetEventKind(event) {
    case UInt32(kEventHotKeyPressed):
        guard !keyPressed else { return noErr }
        keyPressed = true
        sequence += 1
        if let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier {
            target = PasteTarget(token: sequence, pid: pid, element: focusedElement(pid))
        } else {
            target = nil
        }
        emit(["event": "down", "token": sequence])
    case UInt32(kEventHotKeyReleased):
        guard keyPressed else { return noErr }
        keyPressed = false
        emit(["event": "up", "token": sequence])
    default:
        return OSStatus(eventNotHandledErr)
    }
    return noErr
}, eventTypes.count, &eventTypes, nil, nil)
guard handlerStatus == noErr else { exit(1) }

DispatchQueue.global(qos: .userInitiated).async {
    while let line = readLine() {
        DispatchQueue.main.async { command(line) }
    }
    DispatchQueue.main.async {
        restoreClipboard?()
        exit(0)
    }
}
app.run()
