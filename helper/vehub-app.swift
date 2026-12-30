// Viny Edits Hub em janela separada (macOS). Aberto pelo painel do Premiere (client/core/bridge.js), que continua
// fazendo o trabalho: este app só desenha a tela e repassa os pedidos pela entrada e saída padrão.
//   uso: vehub-app <index.html> <remote.js>
// Quando a entrada fecha (o painel recarregou ou o Premiere encerrou), o app sai.
import Cocoa
import WebKit
import UniformTypeIdentifiers

setvbuf(stdout, nil, _IONBF, 0)
let outLock = NSLock()
func say(_ obj: [String: Any]) {
    guard let d = try? JSONSerialization.data(withJSONObject: obj) else { return }
    outLock.lock(); FileHandle.standardOutput.write(d + Data([10])); outLock.unlock()
}
func isPremiere(_ a: NSRunningApplication?) -> Bool { (a?.bundleIdentifier ?? "").hasPrefix("com.adobe.PremierePro") }

final class Web: WKWebView {
    var lastDrag: NSEvent?
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }     // o 1º clique já vale
    override func mouseDown(with e: NSEvent) { lastDrag = e; super.mouseDown(with: e) }
    override func mouseDragged(with e: NSEvent) { lastDrag = e; super.mouseDragged(with: e) }
}

final class Hub: NSObject, NSApplicationDelegate, WKURLSchemeHandler, WKScriptMessageHandler, WKNavigationDelegate, NSWindowDelegate, NSDraggingSource {
    let page: String, inject: String
    var win: NSPanel!, web: Web!
    var waiting: [Int: WKURLSchemeTask] = [:], next = 1
    var live = Set<ObjectIdentifier>()
    var pinned = UserDefaults.standard.object(forKey: "pinned") as? Bool ?? true
    init(page: String, inject: String) { self.page = page; self.inject = inject }

    func applicationDidFinishLaunching(_ n: Notification) {
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(self, forURLScheme: "vehub")
        c.mediaTypesRequiringUserActionForPlayback = []
        c.userContentController.add(self, name: "ve")
        c.userContentController.addUserScript(WKUserScript(source: inject, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = Web(frame: .zero, configuration: c)
        web.navigationDelegate = self
        web.underPageBackgroundColor = NSColor(red: 0.04, green: 0.063, blue: 0.125, alpha: 1)

        // painel que não ativa o app: clicar no Hub não tira o Premiere da frente
        win = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 420, height: 760),
                      styleMask: [.titled, .closable, .miniaturizable, .resizable, .nonactivatingPanel], backing: .buffered, defer: false)
        win.title = "Viny Edits Hub"
        win.titlebarAppearsTransparent = true
        win.backgroundColor = NSColor(red: 0.04, green: 0.063, blue: 0.125, alpha: 1)
        win.appearance = NSAppearance(named: .darkAqua)
        win.minSize = NSSize(width: 320, height: 380)
        win.hidesOnDeactivate = false
        win.becomesKeyOnlyIfNeeded = true
        win.isReleasedWhenClosed = false
        win.isExcludedFromWindowsMenu = false
        win.collectionBehavior = [.fullScreenAuxiliary, .managed]
        win.delegate = self
        win.contentView = web
        if !win.setFrameUsingName("hub") { win.center() }
        win.setFrameAutosaveName("hub")
        level()
        win.orderFrontRegardless()
        web.load(URLRequest(url: URL(string: "vehub://app" + page.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed)!)!))
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] _ in self?.level() }
        listen()
    }
    // fixada: fica sobre o Premiere, mas não sobre os outros programas
    func level() {
        let f = NSWorkspace.shared.frontmostApplication
        let on = pinned && (isPremiere(f) || f?.processIdentifier == getpid())
        win.isFloatingPanel = on
        win.level = on ? .floating : .normal
        if on && win.isVisible { win.orderFrontRegardless() }
    }
    func front() {
        if win.isMiniaturized { win.deminiaturize(nil) }
        NSApp.activate(ignoringOtherApps: true)
        win.makeKeyAndOrderFront(nil)
    }
    func applicationShouldHandleReopen(_ a: NSApplication, hasVisibleWindows: Bool) -> Bool { front(); return false }
    func windowWillClose(_ n: Notification) { exit(0) }

    // ---------- conversa com o painel ----------
    func listen() {
        var buf = Data()
        FileHandle.standardInput.readabilityHandler = { h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil; DispatchQueue.main.async { exit(0) }; return }
            buf.append(d)
            while let nl = buf.firstIndex(of: 10) {
                let line = buf.subdata(in: buf.startIndex..<nl)
                buf.removeSubrange(buf.startIndex...nl)
                guard let m = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any] else { continue }
                DispatchQueue.main.async { self.receive(m) }
            }
        }
    }
    func receive(_ m: [String: Any]) {
        if let id = m["rpc"] as? Int { if let t = waiting.removeValue(forKey: id) { reply(t, m["out"] ?? [:]) }; return }
        if let ev = m["ev"], let d = try? JSONSerialization.data(withJSONObject: ev), let s = String(data: d, encoding: .utf8) {
            web.evaluateJavaScript("window.__veEvent && __veEvent(\(s)); 0"); return
        }
        if m["do"] as? String == "front" { front(); return }
        if let js = m["js"] as? String { web.evaluateJavaScript(js) }
    }

    // ---------- arquivos e pedidos da página ----------
    func reply(_ t: WKURLSchemeTask, _ json: Any) {
        guard live.contains(ObjectIdentifier(t)) else { return }
        finish(t, (try? JSONSerialization.data(withJSONObject: json)) ?? Data("{}".utf8), "application/json")
    }
    func finish(_ t: WKURLSchemeTask, _ d: Data, _ type: String, _ status: Int = 200, _ extra: [String: String] = [:]) {
        live.remove(ObjectIdentifier(t))
        var h = ["Content-Type": type, "Content-Length": String(d.count), "Cache-Control": "no-store", "Accept-Ranges": "bytes"]
        h.merge(extra) { $1 }
        t.didReceive(HTTPURLResponse(url: t.request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: h)!)
        t.didReceive(d); t.didFinish()
    }
    func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
        live.insert(ObjectIdentifier(t))
        let p = t.request.url!.path
        if p == "/__rpc" || p == "/__dialog" {
            guard let d = t.request.httpBody, let b = try? JSONSerialization.jsonObject(with: d) else { return finish(t, Data(), "text/plain", 400) }
            if p == "/__dialog" { return reply(t, dialog(b as? [String: Any] ?? [:])) }
            let id = next; next += 1
            waiting[id] = t
            say(["rpc": id, "b": b]); return
        }
        DispatchQueue.global(qos: .userInitiated).async { self.file(t, p) }
    }
    func webView(_ w: WKWebView, stop t: WKURLSchemeTask) {
        live.remove(ObjectIdentifier(t))
        waiting = waiting.filter { $0.value !== t }
    }
    func file(_ t: WKURLSchemeTask, _ p: String) {
        func done(_ d: Data, _ type: String, _ st: Int, _ ex: [String: String] = [:]) {
            DispatchQueue.main.async { if self.live.contains(ObjectIdentifier(t)) { self.finish(t, d, type, st, ex) } }
        }
        guard let f = FileHandle(forReadingAtPath: p), let size = try? f.seekToEnd() else { return done(Data(), "text/plain", 404) }
        defer { try? f.close() }
        let type = UTType(filenameExtension: (p as NSString).pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        let mime = type.hasPrefix("text/") || type.contains("javascript") ? type + "; charset=utf-8" : type
        var a: UInt64 = 0, z = size == 0 ? 0 : size - 1, st = 200, ex: [String: String] = [:]
        if let r = t.request.value(forHTTPHeaderField: "Range"), r.hasPrefix("bytes="), size > 0 {
            let x = r.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false).map(String.init)
            if let s = UInt64(x[0]) { a = s; if x.count > 1, let e = UInt64(x[1]) { z = min(e, size - 1) } }
            else if x.count > 1, let n = UInt64(x[1]) { a = size - min(n, size) }
            guard a <= z else { return done(Data(), mime, 416, ["Content-Range": "bytes */\(size)"]) }
            st = 206; ex["Content-Range"] = "bytes \(a)-\(z)/\(size)"
        }
        try? f.seek(toOffset: a)
        done(size == 0 ? Data() : ((try? f.read(upToCount: Int(z - a + 1))) ?? Data()), mime, st, ex)
    }
    func webView(_ w: WKWebView, decidePolicyFor n: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(n.request.url?.scheme == "vehub" ? .allow : .cancel)      // a página nunca sai do Hub
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }

    func dialog(_ o: [String: Any]) -> [String: Any] {
        let save = o["save"] as? Bool ?? false
        let p: NSSavePanel = save ? NSSavePanel() : NSOpenPanel()
        p.message = o["title"] as? String ?? ""
        if let s = o["start"] as? String, !s.isEmpty { p.directoryURL = URL(fileURLWithPath: s) }
        let types = (o["types"] as? [String] ?? []).compactMap { UTType(filenameExtension: $0) }
        if let q = p as? NSOpenPanel {
            let dirs = o["dirs"] as? Bool ?? false
            q.canChooseDirectories = dirs; q.canChooseFiles = !dirs; q.canCreateDirectories = true
            q.allowsMultipleSelection = o["multi"] as? Bool ?? false
        } else { p.nameFieldStringValue = o["name"] as? String ?? "" }
        if !types.isEmpty { p.allowedContentTypes = types }
        p.level = .modalPanel
        NSApp.activate(ignoringOtherApps: true)
        guard p.runModal() == .OK else { return ["err": 0, "data": save ? "" : [String]()] }
        if let q = p as? NSOpenPanel { return ["err": 0, "data": q.urls.map { $0.path }] }
        return ["err": 0, "data": p.url?.path ?? ""]
    }

    // ---------- mensagens sem resposta ----------
    func userContentController(_ c: WKUserContentController, didReceive msg: WKScriptMessage) {
        guard let s = msg.body as? String, let m = (try? JSONSerialization.jsonObject(with: Data(s.utf8))) as? [String: Any] else { return }
        switch m["t"] as? String {
        case "key": win.makeKey(); web.window?.makeFirstResponder(web)
        case "release":                       // devolve o teclado ao Premiere (só se a janela não for ficar escondida atrás dele)
            if pinned && (win.isKeyWindow || NSApp.isActive), let a = NSWorkspace.shared.runningApplications.first(where: isPremiere) { a.activate(options: []) }
        case "pin": pinned = m["on"] as? Bool ?? true; UserDefaults.standard.set(pinned, forKey: "pinned"); level()
        case "pinned?": web.evaluateJavaScript("window.VE_PIN && VE_PIN(\(pinned)); 0")
        case "lang": buildMenu(m["en"] as? Bool ?? false)
        case "close": exit(0)
        case "url": if let u = URL(string: m["url"] as? String ?? ""), ["http", "https"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }
        case "drag": drag(m["files"] as? [String] ?? [])
        default: say(m)                       // o resto é com o painel
        }
    }

    // ---------- arrastar arquivos para fora ----------
    func drag(_ files: [String]) {
        guard let e = web.lastDrag, NSEvent.pressedMouseButtons & 1 == 1, !files.isEmpty else { ended(); return }
        let at = web.convert(e.locationInWindow, from: nil)
        let items = files.enumerated().map { (i, f) -> NSDraggingItem in
            let it = NSDraggingItem(pasteboardWriter: URL(fileURLWithPath: f) as NSURL)
            let k = CGFloat(min(i, 4)) * 4
            it.setDraggingFrame(NSRect(x: at.x - 16 + k, y: at.y - 16 + k, width: 32, height: 32), contents: NSWorkspace.shared.icon(forFile: f))
            return it
        }
        web.beginDraggingSession(with: items, event: e, source: self)
    }
    func draggingSession(_ s: NSDraggingSession, sourceOperationMaskFor c: NSDraggingContext) -> NSDragOperation { [.copy, .move, .generic] }
    func draggingSession(_ s: NSDraggingSession, endedAt p: NSPoint, operation: NSDragOperation) {
        // o soltar foi para o macOS: avisa a página que o botão subiu
        if let e = NSEvent.mouseEvent(with: .leftMouseUp, location: win.convertPoint(fromScreen: p), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                                      windowNumber: win.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 0) { web.mouseUp(with: e) }
        ended()
    }
    func ended() { web.evaluateJavaScript("window.__veEvent && __veEvent({t:'dragend'}); 0") }
}

// ---------- menus: português ou inglês, como o PT | EN do Hub ----------
func buildMenu(_ en: Bool) {
    let menu = NSMenu()
    func sub(_ t: String, _ items: [(String, Selector, String)]) {
        let i = NSMenuItem(), m = NSMenu(title: t)
        items.forEach { m.addItem(withTitle: $0.0, action: $0.1, keyEquivalent: $0.2) }
        i.submenu = m; menu.addItem(i)
    }
    sub("Viny Edits Hub", [(en ? "Hide" : "Ocultar", #selector(NSApplication.hide(_:)), "h"),
                           (en ? "Back to Premiere and close" : "Voltar para o Premiere e fechar", #selector(NSApplication.terminate(_:)), "q")])
    sub(en ? "Edit" : "Editar", [(en ? "Undo" : "Desfazer", Selector(("undo:")), "z"), (en ? "Cut" : "Cortar", #selector(NSText.cut(_:)), "x"),
                                 (en ? "Copy" : "Copiar", #selector(NSText.copy(_:)), "c"), (en ? "Paste" : "Colar", #selector(NSText.paste(_:)), "v"),
                                 (en ? "Select all" : "Selecionar tudo", #selector(NSText.selectAll(_:)), "a")])
    sub(en ? "Window" : "Janela", [(en ? "Minimize" : "Minimizar", #selector(NSWindow.performMiniaturize(_:)), "m"),
                                   (en ? "Close" : "Fechar", #selector(NSWindow.performClose(_:)), "w")])
    NSApp.mainMenu = menu
}
// a escolha gravada pelo Hub, para antes de a página carregar
func savedEnglish() -> Bool {
    let f = NSHomeDirectory() + "/Library/Application Support/VE_HUB/hub.json"
    guard let d = FileManager.default.contents(atPath: f), let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return false }
    return j["lang"] as? String == "en"
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let args = CommandLine.arguments
guard args.count == 3, let js = try? String(contentsOfFile: args[2], encoding: .utf8) else {
    // aberto direto pelo Finder: sozinho ele não fala com o Premiere
    let a = NSAlert(), en = savedEnglish()
    a.messageText = en ? "Open it from Premiere" : "Abra pelo Premiere"
    a.informativeText = en ? "In the Viny Edits Hub panel, click the separate window button, next to the version."
                           : "No painel Viny Edits Hub, clique no botão de janela separada, ao lado da versão."
    app.activate(ignoringOtherApps: true); a.runModal(); exit(0)
}
buildMenu(savedEnglish())
let hub = Hub(page: args[1], inject: js)
app.delegate = hub
app.run()
