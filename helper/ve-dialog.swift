// VE_HUB — confirma uma janela do Premiere (Colar atributos, nome do aninhado) sem ela aparecer.
// Uso: ve-dialog <pid do Premiere> [segundos]   → escreve READY; quem chamou então clica no menu.
// Assim que uma janela MODAL nova surge, ela é levada para fora da tela e recebe Return (= OK).
// Sem janela nova, nenhuma tecla é enviada (Return na timeline toca/renderiza).
// Saída final: OK | NONE (não abriu) | STUCK (não fechou; volta para a tela) | AX (sem Acessibilidade)
// O Premiere sempre reabre essas janelas no centro: movê-las não afeta o uso manual.
import Cocoa

setvbuf(stdout, nil, _IOLBF, 0)
guard CommandLine.arguments.count > 1, let pid = pid_t(CommandLine.arguments[1]) else { print("ERR uso"); exit(2) }
let limit = CommandLine.arguments.count > 2 ? (Double(CommandLine.arguments[2]) ?? 6) : 6
guard AXIsProcessTrusted() else { print("AX"); exit(1) }

let app = AXUIElementCreateApplication(pid)
AXUIElementSetMessagingTimeout(app, 2.0)
func attr(_ e: AXUIElement, _ n: String) -> AnyObject? {
    var v: AnyObject?
    return AXUIElementCopyAttributeValue(e, n as CFString, &v) == .success ? v : nil
}
func windows() -> [AXUIElement] { (attr(app, kAXWindowsAttribute) as? [AXUIElement]) ?? [] }
func isOpen(_ w: AXUIElement) -> Bool { windows().contains { CFEqual($0, w) } }
func move(_ w: AXUIElement, _ p: CGPoint) {
    var q = p
    if let v = AXValueCreate(.cgPoint, &q) { AXUIElementSetAttributeValue(w, kAXPositionAttribute as CFString, v) }
}
func pressReturn() {
    let src = CGEventSource(stateID: .hidSystemState)
    CGEvent(keyboardEventSource: src, virtualKey: 36, keyDown: true)?.postToPid(pid)
    CGEvent(keyboardEventSource: src, virtualKey: 36, keyDown: false)?.postToPid(pid)
}

let before = windows()
// o macOS sempre deixa uma beirada visível: canto de baixo à esquerda, onde sobra só um pedaço da barra de título
let away = CGPoint(x: (NSScreen.screens.map { $0.frame.minX }.min() ?? 0) - 4000, y: 9000)
print("READY")

let t0 = Date()
var found: AXUIElement?
while found == nil && Date().timeIntervalSince(t0) < limit {
    found = windows().first { w in !before.contains { CFEqual($0, w) } && (attr(w, kAXModalAttribute) as? Bool) == true }
    if found == nil { usleep(3000) }
}
guard let dlg = found else { print("NONE"); exit(1) }

var home = CGPoint(x: 400, y: 120)
if let v = attr(dlg, kAXPositionAttribute) { AXValueGetValue(v as! AXValue, .cgPoint, &home) }
move(dlg, away)
usleep(60000)
for _ in 0..<4 {
    guard isOpen(dlg) else { break }
    pressReturn()
    let t = Date()
    while Date().timeIntervalSince(t) < 0.8 { usleep(10000); if !isOpen(dlg) { print("OK"); exit(0) } }
}
if !isOpen(dlg) { print("OK"); exit(0) }
move(dlg, home)
print("STUCK"); exit(1)
