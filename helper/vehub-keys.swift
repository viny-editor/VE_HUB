// VE_HUB — teclas de atalho globais para os binds (macOS).
//
// Registra várias teclas do sistema (Carbon RegisterEventHotKey, sem permissão de Acessibilidade),
// ativas só enquanto o Premiere Pro está em primeiro plano — fora dele as teclas funcionam normal.
//
// Protocolo com o painel (uma linha por mensagem):
//   entrada:  CLEAR | ADD <id> <keyCode> <mods> | APPLY | PAUSE | RESUME
//   saída:    READY | ACTIVE <n> | INACTIVE | KEY <id> | FAIL <id> <cód>
// Quando a entrada fecha (painel recarregou ou o Premiere encerrou), o programa sai.

import Cocoa
import Carbon.HIToolbox

setvbuf(stdout, nil, _IOLBF, 0)

func say(_ s: String) {
    FileHandle.standardOutput.write((s + "\n").data(using: .utf8)!)
}

func isPremiere(_ app: NSRunningApplication?) -> Bool {
    return (app?.bundleIdentifier ?? "").hasPrefix("com.adobe.PremierePro")
}

struct Binding { let id: String; let code: UInt32; let mods: UInt32 }

final class Keys {
    var wanted: [Binding] = []
    var pending: [Binding] = []
    var refs: [EventHotKeyRef] = []
    var premiereFront = isPremiere(NSWorkspace.shared.frontmostApplication)
    var paused = false

    func unregisterAll() {
        for r in refs { UnregisterEventHotKey(r) }
        refs.removeAll()
    }

    func refresh() {
        unregisterAll()
        guard premiereFront && !paused else { say("INACTIVE"); return }
        for (i, b) in wanted.enumerated() {
            var ref: EventHotKeyRef?
            let hid = EventHotKeyID(signature: OSType(0x56454842), id: UInt32(i))   // VEHB
            let st = RegisterEventHotKey(b.code, b.mods, hid, GetApplicationEventTarget(), 0, &ref)
            if st == noErr, let r = ref { refs.append(r) } else { say("FAIL \(b.id) \(st)") }
        }
        say("ACTIVE \(refs.count)")
    }

    func fire(_ index: UInt32) {
        let i = Int(index)
        if i < wanted.count { say("KEY \(wanted[i].id)") }
    }
}

let keys = Keys()

var handlerRef: EventHandlerRef?
var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
InstallEventHandler(GetApplicationEventTarget(), { (_, event, _) -> OSStatus in
    var hid = EventHotKeyID()
    GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID),
                      nil, MemoryLayout<EventHotKeyID>.size, nil, &hid)
    keys.fire(hid.id)
    return noErr
}, 1, &spec, nil, &handlerRef)

// liga/desliga conforme o Premiere vem para frente ou sai
NSWorkspace.shared.notificationCenter.addObserver(
    forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
) { note in
    let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
    let front = isPremiere(app)
    if front != keys.premiereFront { keys.premiereFront = front; keys.refresh() }
}

func handle(_ line: String) {
    let p = line.split(separator: " ").map(String.init)
    guard let cmd = p.first else { return }
    switch cmd {
    case "CLEAR": keys.pending.removeAll()
    case "ADD":
        if p.count == 4, let c = UInt32(p[2]), let m = UInt32(p[3]) { keys.pending.append(Binding(id: p[1], code: c, mods: m)) }
    case "APPLY": keys.wanted = keys.pending; keys.refresh()
    case "PAUSE": keys.paused = true; keys.refresh()
    case "RESUME": keys.paused = false; keys.refresh()
    default: break
    }
}

var inBuf = Data()
FileHandle.standardInput.readabilityHandler = { h in
    let data = h.availableData
    if data.isEmpty { DispatchQueue.main.async { exit(0) }; return }
    DispatchQueue.main.async {
        inBuf.append(data)
        while let nl = inBuf.firstIndex(of: 0x0A) {
            let lineData = inBuf.subdata(in: inBuf.startIndex..<nl)
            inBuf.removeSubrange(inBuf.startIndex...nl)
            let line = String(decoding: lineData, as: UTF8.self).trimmingCharacters(in: .whitespaces)
            if !line.isEmpty { handle(line) }
        }
    }
}

let parent = getppid()
Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { _ in
    if getppid() != parent { exit(0) }
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
say("READY")
app.run()
