// VE_HUB — cola na timeline do Premiere sem passar pelo osascript (macOS).
//
//   ve-paste <pid> <pasta> <paste|insert|attrs|none> [sequência]
//
// Põe a pasta (pasteboard.json + arquivos) no clipboard, dá foco à sequência pelo menu Janela › Timelines
// e cola: Cmd+V enviado só ao Premiere (clips) ou Editar › Colar atributos (efeitos).
// O Premiere só relê o clipboard quando volta a ser o app ativo E alguém consulta o menu Editar, e guarda o
// estado dos menus por 1 s. Colar antes da leitura repetiria a cópia anterior. Por isso: os dados vão sob
// demanda (dá para saber quando ele os leu), nenhum menu é consultado antes da troca de app e só colamos depois da
// leitura. Em geral é imediato; dois binds seguidos em menos de 1 s esperam esse segundo passar.
// saída: OK | ERR MENU (nada foi acionado, use a reserva) | ERR <motivo>
import Cocoa
import ApplicationServices

let t0 = Date()
let debug = ProcessInfo.processInfo.environment["VE_TIME"] != nil
func mark(_ s: String) { if debug { FileHandle.standardError.write("\(s) \(Int(Date().timeIntervalSince(t0) * 1000))\n".data(using: .utf8)!) } }
func end(_ s: String) -> Never { print(s); exit(0) }

func attr(_ e: AXUIElement, _ n: String) -> CFTypeRef? {
    var v: CFTypeRef?
    return AXUIElementCopyAttributeValue(e, n as CFString, &v) == .success ? v : nil
}
func kids(_ e: AXUIElement) -> [AXUIElement] { return (attr(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] }
func title(_ e: AXUIElement) -> String { return (attr(e, kAXTitleAttribute) as? String) ?? "" }
func items(_ e: AXUIElement) -> [AXUIElement] { return kids(e).first.map(kids) ?? [] }        // item → submenu → itens
func first(_ l: [AXUIElement], _ names: [String]) -> AXUIElement? {
    let t = l.map { title($0).replacingOccurrences(of: "…", with: "").replacingOccurrences(of: "...", with: "").lowercased() }
    for n in names { if let i = t.firstIndex(of: n.lowercased()) { return l[i] } }
    return nil
}
func press(_ e: AXUIElement) { AXUIElementPerformAction(e, kAXPressAction as CFString) }
@discardableResult func wait(_ secs: Double, _ ok: () -> Bool) -> Bool {
    let t = Date()
    while !ok() { if Date().timeIntervalSince(t) > secs { return false }; usleep(3000) }
    return true
}

struct Entry: Decodable { let type: String; let file: String }
final class Giver: NSObject, NSPasteboardItemDataProvider {
    var data: [NSPasteboard.PasteboardType: Data] = [:]
    func pasteboard(_ pasteboard: NSPasteboard?, item: NSPasteboardItem, provideDataForType type: NSPasteboard.PasteboardType) {
        guard let d = data[type] else { return }
        item.setData(d, forType: type)
        if d.count > 200 { read = Date() }       // o XML; o tipo pequeno é só o ID da instância
    }
}
var read: Date?
var givers: [Giver] = []

func fill(_ dir: URL) -> Bool {
    guard let js = try? Data(contentsOf: dir.appendingPathComponent("pasteboard.json")),
          let list = try? JSONDecoder().decode([[Entry]].self, from: js) else { return false }
    var objs: [NSPasteboardItem] = []
    givers = []
    for entry in list {
        let it = NSPasteboardItem(), g = Giver()
        for e in entry { if let d = try? Data(contentsOf: dir.appendingPathComponent(e.file)) { g.data[NSPasteboard.PasteboardType(e.type)] = d } }
        it.setDataProvider(g, forTypes: Array(g.data.keys))
        objs.append(it); givers.append(g)
    }
    read = nil
    NSPasteboard.general.clearContents()
    return NSPasteboard.general.writeObjects(objs)
}

let a = CommandLine.arguments
guard a.count >= 5, let pid = pid_t(a[1]), let ppro = NSRunningApplication(processIdentifier: pid) else { end("ERR MENU") }
let dir = URL(fileURLWithPath: a[2]), mode = a[3], seq = a[4]
let names: [String: [String]] = [
    "paste": ["Paste", "Colar", "Pegar", "Coller", "Einfügen", "Incolla"],
    "insert": ["Paste Insert", "Colar inserção", "Pegar inserción", "Coller par insertion", "Incolla inserto"],
    "attrs": ["Paste Attributes", "Colar atributos", "Pegar atributos", "Coller les attributs", "Attribute einfügen", "Incolla attributi"]
]
let me = NSApplication.shared
me.setActivationPolicy(.accessory)
let app = AXUIElementCreateApplication(pid)
AXUIElementSetMessagingTimeout(app, 3)
func front() -> pid_t { return NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0 }
// quem responde é o próprio Premiere: só muda depois que ele processou a troca
func sees(_ on: Bool) -> Bool { return (attr(app, kAXFrontmostAttribute) as? Bool) == on }

// Roda fora da linha principal, que precisa ficar livre para entregar os dados ao Premiere
let settle = 160.0      // ms entre voltar ao Premiere e consultar o menu: com menos, ele às vezes ainda não notou a troca (medido: 40 falha, 90 às vezes, 150 nunca)
let keyWait = 60.0
func script() {
    guard let barRef = attr(app, kAXMenuBarAttribute) else { end("ERR MENU") }
    let bar = kids(barRef as! AXUIElement)
    guard let win = first(bar, ["Window", "Janela", "Ventana", "Fenêtre", "Fenster", "Finestra"]),
          let edit = first(bar, ["Edit", "Editar", "Edición", "Édition", "Bearbeiten", "Modifica"]) else { end("ERR MENU") }
    if !DispatchQueue.main.sync(execute: { fill(dir) }) { end("ERR Falha ao escrever no clipboard") }
    DispatchQueue.main.sync { me.activate(ignoringOtherApps: true) }
    let out = wait(0.5) { front() == getpid() && sees(false) }
    DispatchQueue.main.sync { _ = ppro.activate(options: [.activateIgnoringOtherApps]) }
    guard wait(1.5, { front() == pid && sees(true) }), out else { end("ERR MENU") }
    mark("voltou")
    usleep(UInt32(settle * 1000))
    // lido antes da hora = foi outro programa (gerenciador de clipboard): sem sinal confiável
    if read != nil { end("ERR MENU") }

    guard let tl = first(items(win), ["Timelines", "Linhas do tempo", "Linha do tempo", "Líneas de tiempo", "Montages", "Schnittfenster", "Timeline"]) else { end("ERR MENU") }
    let same = items(tl).filter { title($0) == seq }
    if same.count > 1 { end("ERR Há duas sequências abertas com o nome \"\(seq)\". Feche ou renomeie uma: assim eu não sei em qual aplicar. Nada foi feito.") }
    guard let line = same.first else { end("ERR MENU") }
    press(line)
    mark("timeline")
    var cmd: AXUIElement?
    let got = wait(1.8) { cmd = first(items(edit), names[mode] ?? []); if read == nil { usleep(25000) }; return read != nil }
    guard got, let paste = cmd else { end("ERR MENU") }
    mark("leu")
    // nem o Cmd+V nem o Return da janela podem sair com a tecla do atalho ainda apertada
    wait(1.5) { NSEvent.modifierFlags.intersection([.command, .shift, .option, .control]).isEmpty }
    if front() != pid { end("ERR O Premiere saiu da frente antes de colar. Tente de novo.") }
    if mode == "attrs" { press(paste) } else {
        // clips vão por Cmd+V: Editar › Colar ignora a track do bind e cola sempre na track-alvo
        usleep(UInt32(keyWait * 1000))
        if front() != pid { end("ERR O Premiere saiu da frente antes de colar. Tente de novo.") }
        let src = CGEventSource(stateID: .privateState)
        for down in [true, false] {
            let e = CGEvent(keyboardEventSource: src, virtualKey: 9, keyDown: down)
            e?.flags = mode == "insert" ? [.maskCommand, .maskShift] : .maskCommand
            e?.postToPid(pid)                 // só o Premiere recebe
            usleep(15000)
        }
    }
    mark("colou")
    end("OK")
}
Thread.detachNewThread { script() }
me.run()
