// Marcação do tracker direto na imagem do Program Monitor: pontos ou retângulo, os botões de rastrear e,
// depois de rastreado, os de usar (Seguir, Travar, Suavizar). Com o rastreio pronto, mexer na marca é
// uma correção, que espera o lado ser escolhido (Frente, Trás, Os dois) ou Cancelar.
// É uma janela nossa, transparente, filha da janela do Premiere, por cima da área do monitor (não tira
// o foco: espaço, setas e Cmd+Z continuam indo para o Premiere). O retângulo da imagem, já com o zoom
// e a rolagem, é perguntado ao próprio monitor a cada volta.
// Aqui tudo é em frações do quadro da sequência; a conversão para o vídeo original é do painel
// (track.js). Os dados chegam em mkShow e cada ação do usuário volta por mkPoll.
#import <Cocoa/Cocoa.h>
#include <algorithm>
#include <cmath>
#include <mutex>
#include <sstream>
#include <string>
#include <vector>
#include "es.h"
#include "keyframes.h"
#include "lang.h"

namespace {

struct Scene {
    std::vector<NSPoint> marks, path;           // marcas: 1 ou 2 pontos, ou os 4 cantos da área
    std::string note;
    double seqW = 1920, seqH = 1080;
    unsigned gen = 0;                           // última marcação nossa que o painel já viu
    int tone = 0;                               // 0 aviso, 1 certo, 2 erro
    bool area = false, busy = false, tracked = false;
    bool pending = false;                       // marca ajustada neste quadro, ainda não rastreada
};

std::mutex gate;
Scene incoming;
unsigned revision = 0;
std::string events;
CFAbsoluteTime lastContact = 0;

void push(const std::string& e) {
    std::lock_guard<std::mutex> lock(gate);
    events += e + "\n";
}

NSColor* rgb(int hex, double alpha = 1) {
    return [NSColor colorWithSRGBRed:((hex >> 16) & 255) / 255.0 green:((hex >> 8) & 255) / 255.0 blue:(hex & 255) / 255.0 alpha:alpha];
}
const int kGreen = 0x46d39a, kBlue = 0x4fa6f0, kText = 0xe6e6e6, kOrange = 0xf0a843;

NSDictionary* font(double size, NSColor* color) {
    return @{NSFontAttributeName: [NSFont systemFontOfSize:size], NSForegroundColorAttributeName: color};
}
double textWidth(const std::string& s, double size) {
    return ceil([@(s.c_str()) sizeWithAttributes:font(size, NSColor.whiteColor)].width);
}

struct Button {
    NSRect rect;
    std::string action, label;
    bool on = false, enabled = true;
};

}  // namespace

@interface VEMonitorView : NSView {
  @public
    Scene data;
    unsigned adopted, gen;
    NSRect image;                        // a imagem inteira, em coordenadas da view (pode passar das bordas)
    NSRect shown;                        // a parte dela à mostra
    std::string warn, hover;
    std::vector<Button> buttons;
    NSRect bar;
    NSSize nudge, nudgeFrom;             // quanto a barra foi arrastada
    int held;                            // o que o mouse segura: ponto 0 ou 1, -1 nada, -2 retângulo novo,
                                         // -3 a barra, -4 o retângulo inteiro
    bool fresh, moved, fixing;           // fixing: corrigindo um rastreio pronto
    std::vector<NSPoint> was;            // as marcas antes da correção
    NSPoint from;
}
@end

@implementation VEMonitorView
- (instancetype)initWithFrame:(NSRect)frame {
    if ((self = [super initWithFrame:frame])) {
        held = -1;
        [self addTrackingArea:[[NSTrackingArea alloc] initWithRect:NSZeroRect
                                                          options:NSTrackingMouseMoved | NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways | NSTrackingInVisibleRect
                                                            owner:self
                                                         userInfo:nil]];
    }
    return self;
}
- (BOOL)isFlipped { return YES; }
- (BOOL)acceptsFirstMouse:(NSEvent*)e { return YES; }

- (void)adopt {
    std::lock_guard<std::mutex> lock(gate);
    if (held != -1 || adopted == revision) return;
    adopted = revision;
    Scene next = incoming;
    if (next.gen < gen) { next.marks = data.marks; next.area = data.area; next.pending = data.pending; }     // o painel ainda não viu a última marcação
    data = next;
}
- (void)reset { held = -1; fixing = false; }

// ---------- contas ----------
- (NSPoint)toView:(NSPoint)f { return NSMakePoint(image.origin.x + f.x * image.size.width, image.origin.y + f.y * image.size.height); }
- (NSPoint)toFrame:(NSPoint)p {
    return NSMakePoint(std::min(1.0, std::max(0.0, (p.x - image.origin.x) / image.size.width)),
                       std::min(1.0, std::max(0.0, (p.y - image.origin.y) / image.size.height)));
}
- (NSRect)visibleImage { return NSIntersectionRect(NSIntersectionRect(image, shown), self.bounds); }
- (bool)marked {
    if (!data.area) return !data.marks.empty();
    if (data.marks.size() != 4) return false;
    const NSPoint a = [self toView:data.marks[0]], c = [self toView:data.marks[2]];
    return std::fabs(c.x - a.x) > 3 && std::fabs(c.y - a.y) > 3;
}
- (void)corners:(NSPoint)a to:(NSPoint)b {
    const double x0 = std::min(a.x, b.x), x1 = std::max(a.x, b.x), y0 = std::min(a.y, b.y), y1 = std::max(a.y, b.y);
    data.marks = {NSMakePoint(x0, y0), NSMakePoint(x1, y0), NSMakePoint(x1, y1), NSMakePoint(x0, y1)};
}
// cada marcação leva um número: o painel devolve o último que viu
- (void)send:(const std::string&)what {
    std::ostringstream line;
    line.imbue(std::locale::classic());
    line.precision(9);
    line << what << ' ' << ++gen;
    if (what == "m") for (const NSPoint& p : data.marks) line << ' ' << p.x << ' ' << p.y;
    if (what == "r" && [self marked]) line << ' ' << data.marks[0].x << ' ' << data.marks[0].y << ' ' << data.marks[2].x << ' ' << data.marks[2].y;
    if (what == "mode") line << ' ' << (data.area ? 'a' : 'p');
    push(line.str());
}

// ---------- barra ----------
- (void)layoutBar {
    buttons.clear();
    const double W = self.bounds.size.width, H = self.bounds.size.height;
    const bool narrow = W < 440, ready = !data.busy && (data.tracked || [self marked]);
    struct Want { const char* action; const char* label; const char* small; bool gap; };
    const Want wants[] = {{"mode p", tr("Pontos", "Points"), tr("Pontos", "Points"), false}, {"mode a", tr("Área", "Area"), tr("Área", "Area"), false},
                          {"t b", tr("◀ Trás", "◀ Backward"), "◀", true}, {"t fb", tr("Os dois", "Both"), "◀▶", false}, {"t f", tr("Frente ▶", "Forward ▶"), "▶", false},
                          {"clear", tr("Limpar", "Clear"), tr("Limpar", "Clear"), true}, {"x", "×", "×", false}};
    double x = 18;                                     // a alça de arrastar
    for (const Want& w : wants) {
        Button b;
        b.action = w.action;
        b.label = narrow ? w.small : w.label;
        if (b.action == "clear" && data.pending) b.label = tr("Cancelar", "Cancel");
        if (w.gap) x += 8;
        b.rect = NSMakeRect(x, 3, std::max(24.0, textWidth(b.label, 11) + (narrow ? 12 : 16)), 20);
        x += b.rect.size.width + 2;
        if (b.action.rfind("mode", 0) == 0) { b.on = (b.action == "mode a") == data.area; b.enabled = !data.busy; }
        else if (b.action.rfind("t ", 0) == 0) b.enabled = ready && warn.empty();
        else if (b.action == "clear") b.enabled = !data.busy && (data.tracked || data.pending || !data.marks.empty());
        buttons.push_back(b);
    }
    double use = 0;                                    // segunda linha: o que fazer com o rastreio
    const size_t first = buttons.size();
    if (data.tracked) {
        const Want uses[] = {{"u follow", tr("Seguir", "Follow"), tr("Seguir", "Follow"), false}, {"u lock", tr("Travar", "Lock"), tr("Travar", "Lock"), true},
                             {"u smooth", tr("Suavizar", "Smooth out"), tr("Suavizar", "Smooth out"), false}};
        for (const Want& w : uses) {
            Button b;
            b.action = w.action;
            b.label = w.label;
            b.enabled = !data.busy;
            if (w.gap) use += 8;
            b.rect = NSMakeRect(use, 27, textWidth(b.label, 11) + (narrow ? 14 : 22), 20);
            use += b.rect.size.width + 2;
            buttons.push_back(b);
        }
        for (size_t i = first; i < buttons.size(); i++) buttons[i].rect.origin.x += 18 + std::max(0.0, (x - 18 - use) / 2);
    }
    bar = NSMakeRect((W - x - 2) / 2 + nudge.width, 6 + nudge.height, x + 2, data.tracked ? 50 : 26);
    bar.origin.x = std::max(2.0, std::min(bar.origin.x, W - bar.size.width - 2));
    bar.origin.y = std::max(2.0, std::min(bar.origin.y, H - bar.size.height - 2));
    for (Button& b : buttons) b.rect = NSOffsetRect(b.rect, bar.origin.x, bar.origin.y);
}

// ---------- desenho ----------
- (void)box:(NSRect)r fill:(NSColor*)fill radius:(double)radius {
    [fill setFill];
    [[NSBezierPath bezierPathWithRoundedRect:r xRadius:radius yRadius:radius] fill];
}
// traço com contorno escuro, para aparecer em cima de qualquer imagem
- (void)stroke:(NSBezierPath*)path color:(NSColor*)color width:(double)width {
    path.lineWidth = width + 2;
    [rgb(0x000000, 0.55) setStroke];
    [path stroke];
    path.lineWidth = width;
    [color setStroke];
    [path stroke];
}
- (void)drawMarks {
    if (data.path.size() > 1) {
        NSBezierPath* p = [NSBezierPath bezierPath];
        [p moveToPoint:[self toView:data.path[0]]];
        for (size_t i = 1; i < data.path.size(); i++) [p lineToPoint:[self toView:data.path[i]]];
        [self stroke:p color:rgb(0xffffff, 0.75) width:1];
    }
    if (data.marks.empty()) return;
    const int ink = data.pending ? kOrange : kGreen;
    if (data.area) {
        NSBezierPath* p = [NSBezierPath bezierPath];
        for (size_t i = 0; i < data.marks.size(); i++) {
            const NSPoint at = [self toView:data.marks[i]];
            if (i) [p lineToPoint:at]; else [p moveToPoint:at];
        }
        [p closePath];
        [self stroke:p color:rgb(ink) width:1.5];
        return;
    }
    for (size_t i = 0; i < data.marks.size(); i++) {
        const NSPoint at = [self toView:data.marks[i]];
        const double half = 11;
        NSBezierPath* p = [NSBezierPath bezierPathWithRect:NSMakeRect(at.x - half, at.y - half, 2 * half, 2 * half)];
        [p moveToPoint:NSMakePoint(at.x - 5, at.y)];
        [p lineToPoint:NSMakePoint(at.x + 5, at.y)];
        [p moveToPoint:NSMakePoint(at.x, at.y - 5)];
        [p lineToPoint:NSMakePoint(at.x, at.y + 5)];
        [self stroke:p color:rgb(ink) width:1.5];
        if (data.marks.size() > 1) {
            NSString* n = [NSString stringWithFormat:@"%zu", i + 1];
            [self box:NSMakeRect(at.x + half + 1, at.y - half, 12, 13) fill:rgb(0x000000, 0.65) radius:2];
            [n drawAtPoint:NSMakePoint(at.x + half + 4, at.y - half) withAttributes:font(10, rgb(ink))];
        }
    }
}

- (std::string)status {
    if (!warn.empty()) return warn;
    if (!hover.empty()) return hover;
    if (!data.note.empty()) return data.note;
    if (data.pending) return tr("Ajuste neste quadro: clique em Frente ▶, ◀ Trás ou Os dois para rastrear daqui.", "Adjustment on this frame: click Forward ▶, ◀ Backward or Both to track from here.");
    return data.area ? tr("Arraste um retângulo em cima do que deve ser seguido.", "Drag a rectangle over what should be followed.")
                     : tr("Clique no que deve ser seguido. Um segundo ponto rastreia também giro e tamanho.", "Click what should be followed. A second point also tracks rotation and size.");
}

- (void)drawRect:(NSRect)dirty {
    [self layoutBar];
    [rgb(0x000000, 0.004) setFill];                     // quase nada, só para os cliques não atravessarem
    NSRectFill(self.bounds);
    const NSRect visible = [self visibleImage];
    if (warn.empty()) {
        [NSGraphicsContext saveGraphicsState];
        NSRectClip(visible);
        [self drawMarks];
        [NSGraphicsContext restoreGraphicsState];
        [rgb(kGreen, 0.8) setStroke];
        [NSBezierPath strokeRect:NSInsetRect(visible, 0.5, 0.5)];
    }
    [self box:bar fill:rgb(0x1d1d1d, 0.92) radius:6];
    for (int i = 0; i < 6; i++) [self box:NSMakeRect(bar.origin.x + 6 + (i % 2) * 5, NSMidY(bar) - 6 + (i / 2) * 5, 2, 2) fill:rgb(0x8a8a8a) radius:1];
    for (const Button& b : buttons) {
        const int lit = b.action.rfind("t ", 0) == 0 ? 0x2f4f6e : b.action.rfind("u ", 0) == 0 ? 0x2c5c49 : 0x3a3a3a;
        [self box:b.rect fill:rgb(b.on ? 0x2b6fb8 : b.enabled ? lit : 0x3a3a3a) radius:4];
        const double size = b.action == "x" ? 14 : 11;
        [@(b.label.c_str()) drawAtPoint:NSMakePoint(NSMidX(b.rect) - textWidth(b.label, size) / 2, NSMidY(b.rect) - size * 0.64)
                         withAttributes:font(size, rgb(b.enabled ? kText : 0x6f6f6f))];
    }
    const std::string text = [self status];
    const int color = !warn.empty() || data.tone == 2 ? 0xff9b8f : data.tone == 1 && hover.empty() ? kGreen : data.busy ? kBlue : kText;
    NSDictionary* style = font(11, rgb(color));
    // aviso mais largo que o monitor quebra em mais linhas, para não perder o fim
    const double W = self.bounds.size.width, width = std::min(W - 8, ceil(textWidth(text, 11)) + 18);
    const double tall = std::max(18.0, ceil([@(text.c_str()) boundingRectWithSize:NSMakeSize(width - 16, 200)
                                                    options:NSStringDrawingUsesLineFragmentOrigin attributes:style].size.height) + 4);
    const bool below = NSMaxY(bar) + 6 + tall < self.bounds.size.height;
    const NSRect pill = NSMakeRect(std::max(4.0, std::min(NSMidX(bar) - width / 2, W - width - 4)), below ? NSMaxY(bar) + 4 : bar.origin.y - 4 - tall, width, tall);
    [self box:pill fill:rgb(0x000000, 0.72) radius:4];
    [@(text.c_str()) drawWithRect:NSInsetRect(pill, 8, 2) options:NSStringDrawingUsesLineFragmentOrigin attributes:style context:nil];
}

// ---------- mouse ----------
- (NSPoint)local:(NSEvent*)e { return [self convertPoint:e.locationInWindow fromView:nil]; }

- (void)act:(const std::string&)action {
    if (action == "x") { push("x"); return; }
    if (action.rfind("t ", 0) == 0 || action.rfind("u ", 0) == 0) { push(action); return; }
    if (action == "clear" && data.pending) {           // desfaz só o ajuste; o painel devolve a marca rastreada
        data.pending = false;
        data.note.clear();
        data.tone = 0;
        [self send:"cancel"];
        return;
    }
    if (action == "clear") {
        data.marks.clear();
        data.path.clear();
        data.tracked = false;
        data.note.clear();
        data.tone = 0;
        [self send:"clear"];
        return;
    }
    const bool area = action == "mode a";
    if (area == data.area) return;
    data.area = area;
    data.marks.clear();
    data.path.clear();
    data.tracked = data.pending = false;
    data.note.clear();
    data.tone = 0;
    [self send:"mode"];
}

// correção: só onde há marca (quadro rastreado). Ponto: arrasta o mais perto. Área: dentro arrasta,
// fora desenha outra
- (void)startFix:(NSPoint)p {
    if (data.marks.empty()) return;
    fixing = true;
    was = data.marks;
    if (data.area) {
        NSBezierPath* shape = [NSBezierPath bezierPath];
        for (size_t i = 0; i < data.marks.size(); i++) {
            const NSPoint at = [self toView:data.marks[i]];
            if (i) [shape lineToPoint:at]; else [shape moveToPoint:at];
        }
        [shape closePath];
        held = [shape containsPoint:p] ? -4 : -2;
        return;
    }
    held = 0;
    for (int i = 1; i < (int)data.marks.size(); i++) {
        const NSPoint a = [self toView:data.marks[i]], b = [self toView:data.marks[held]];
        if (hypot(a.x - p.x, a.y - p.y) < hypot(b.x - p.x, b.y - p.y)) held = i;
    }
}

- (void)endFix {
    const int hit = held;
    held = -1;
    fixing = false;
    bool changed = moved;
    if (hit >= 0 && hit < (int)data.marks.size() && !moved) {          // clique sem arrastar leva o ponto para lá
        const NSPoint at = [self toView:data.marks[hit]];
        changed = hypot(at.x - from.x, at.y - from.y) >= 3;
        if (changed) data.marks[hit] = [self toFrame:from];
    }
    if (hit == -2 && changed && ![self marked]) { data.marks = was; changed = false; }
    if (!changed) return;
    data.pending = true;
    data.note.clear();
    data.tone = 0;
    [self send:"m"];
}

- (void)mouseDown:(NSEvent*)e {
    const NSPoint p = [self local:e];
    [self layoutBar];
    from = p;
    moved = fresh = fixing = false;
    if (NSPointInRect(p, bar)) {
        for (const Button& b : buttons)
            if (NSPointInRect(p, b.rect)) {
                const Button hit = b;
                if (hit.enabled) [self act:hit.action];
                self.needsDisplay = YES;
                return;
            }
        held = -3;
        nudgeFrom = NSMakeSize(bar.origin.x - (self.bounds.size.width - bar.size.width) / 2, bar.origin.y - 6);
        return;
    }
    if (!warn.empty() || data.busy || !NSPointInRect(p, [self visibleImage])) return;
    if (data.tracked) { [self startFix:p]; return; }
    const NSPoint f = [self toFrame:p];
    if (data.area) {
        held = -2;
        [self corners:f to:f];
    } else {
        held = -1;
        for (int i = 0; i < (int)data.marks.size(); i++) {
            const NSPoint m = [self toView:data.marks[i]];
            if (hypot(m.x - p.x, m.y - p.y) < 13) held = i;
        }
        if (held < 0) {
            if (data.marks.size() >= 2) data.marks.erase(data.marks.begin());
            data.marks.push_back(f);
            held = (int)data.marks.size() - 1;
            fresh = true;
        }
    }
    self.needsDisplay = YES;
}

- (void)mouseDragged:(NSEvent*)e {
    const NSPoint p = [self local:e];
    if (fixing && !moved && hypot(p.x - from.x, p.y - from.y) < 3) return;
    if (fixing) moved = true;
    if (held == -3) {
        nudge = NSMakeSize(nudgeFrom.width + p.x - from.x, nudgeFrom.height + p.y - from.y);
    } else if (held == -4) {
        const NSPoint a = [self toFrame:from], b = [self toFrame:p];
        for (size_t i = 0; i < data.marks.size() && i < was.size(); i++) data.marks[i] = NSMakePoint(was[i].x + b.x - a.x, was[i].y + b.y - a.y);
    } else if (held == -2) {
        [self corners:[self toFrame:from] to:[self toFrame:p]];
    } else if (held >= 0 && held < (int)data.marks.size()) {
        if (!fresh && !moved && hypot(p.x - from.x, p.y - from.y) < 3) return;
        moved = true;
        data.marks[held] = [self toFrame:p];
    } else {
        return;
    }
    self.needsDisplay = YES;
}

- (void)mouseUp:(NSEvent*)e {
    if (fixing) {
        [self endFix];
        self.needsDisplay = YES;
        return;
    }
    const int hit = held;
    held = -1;
    if (hit == -2) {
        if (![self marked]) data.marks.clear();
        [self send:"r"];
    } else if (hit >= 0 && hit < (int)data.marks.size()) {
        if (!fresh && !moved) data.marks.erase(data.marks.begin() + hit);        // clique em cima de um ponto tira
        [self send:"m"];
    }
    self.needsDisplay = YES;
}

- (void)mouseMoved:(NSEvent*)e {
    const NSPoint p = [self local:e];
    std::string tip;
    for (const Button& b : buttons) {
        if (!NSPointInRect(p, b.rect)) continue;
        if (b.action == "t b") tip = tr("Rastrear para trás", "Track backward");
        else if (b.action == "t f") tip = tr("Rastrear para frente", "Track forward");
        else if (b.action == "t fb") tip = tr("Rastrear para os dois lados", "Track both ways");
        else if (b.action == "x") tip = tr("Fechar a marcação", "Close the marking");
        else if (b.action == "u follow") tip = tr("Os clipes selecionados na timeline seguem o alvo", "The clips selected in the timeline follow the target");
        else if (b.action == "u lock") tip = tr("Neste vídeo: o alvo fica parado", "In this video: the target stays still");
        else if (b.action == "u smooth") tip = tr("Neste vídeo: tira o tremor (suavidade no painel)", "In this video: removes the shake (smoothness in the panel)");
    }
    if (!NSPointInRect(p, bar) && NSPointInRect(p, [self visibleImage]) && (!data.tracked || !data.marks.empty()) && !data.busy && warn.empty()) [NSCursor.crosshairCursor set];
    else [NSCursor.arrowCursor set];
    if (tip != hover) { hover = tip; self.needsDisplay = YES; }
}
- (void)mouseExited:(NSEvent*)e {
    [NSCursor.arrowCursor set];
    hover.clear();
    self.needsDisplay = YES;
}
@end

@interface VEMonitorPanel : NSPanel
@end
@implementation VEMonitorPanel
- (BOOL)canBecomeKeyWindow { return NO; }
- (BOOL)canBecomeMainWindow { return NO; }
@end

namespace {

VEMonitorPanel* panel = nil;
VEMonitorView* view = nil;
NSTimer* timer = nil;
std::string where = "fechado";

struct Api {
    kf::Rect4 (*whole)(const void*) = nullptr;       // a imagem com zoom e rolagem, nas coordenadas da view
    kf::Rect4 (*part)(const void*) = nullptr;        // a parte à mostra
    bool ok = false;
};
const Api& monitorApi() {
    static const Api once = [] {
        Api a;
        const MainImage img = mainImage();
        a.whole = reinterpret_cast<decltype(a.whole)>(findSymbol(img, "__ZNK14HandlerMonitor19MediaBackgroundView26GetScrolledZoomedVideoRectEv"));
        a.part = reinterpret_cast<decltype(a.part)>(findSymbol(img, "__ZNK14HandlerMonitor19MediaBackgroundView12GetVideoRectEv"));
        a.ok = a.whole && a.part && kf::api().ok;
        return a;
    }();
    return once;
}

struct Spot {
    NSWindow* owner = nil;
    NSRect frame, image, shown;
};

bool walk(void* node, int depth, Spot& spot, int& budget) {
    if (!node || budget-- <= 0 || depth > 14) return false;
    const kf::Api& a = kf::api();
    void* top = kf::mostDerived(node);
    const kf::TypeInfo* type = kf::dynamicType(top);
    if (void* impl = kf::findBase(top, type, "N3UIF11SubViewImplE")) {
        char name[80] = "";
        if (void* sub = kf::subViewOf(impl, name)) {
            if (strcmp(name, "N21HandlerProgramMonitor26ProgramMediaBackgroundViewE") == 0) {
                if (!a.visible(sub)) return false;
                void* object = kf::mostDerived(sub);
                void* base = kf::findBase(object, kf::dynamicType(object), "N14HandlerMonitor19MediaBackgroundViewE");
                if (!base) return false;
                const kf::Rect4 b = a.bounds(sub), image = monitorApi().whole(base), part = monitorApi().part(base);
                kf::Point2 o{0, 0};
                a.toScreen(sub, o);                  // origem no alto da tela
                const double screen = NSScreen.screens.firstObject.frame.size.height;
                spot.frame = NSMakeRect(o.x, screen - o.y - b.h, b.w, b.h);
                spot.image = NSMakeRect(image.x, image.y, image.w, image.h);
                spot.shown = NSMakeRect(part.x, part.y, part.w, part.h);
                return true;
            }
        }
    }
    if (void* box = kf::findBase(top, type, "N5dvaui2ui12UI_ContainerE")) {
        void** it = a.childBegin(box);
        void** end = a.childEnd(box);
        const unsigned long n = a.childSize(box);
        if (n < 4096 && static_cast<unsigned long>(end - it) == n)
            for (; it != end; ++it)
                if (walk(*it, depth + 1, spot, budget)) return true;
    }
    return false;
}
bool search(NSView* v, Spot& spot, int& budget) {
    if (v.hidden) return false;
    Ivar iv = class_getInstanceVariable(v.class, "_dvaView");
    if (iv && v.bounds.size.width > 0) {
        void* dva = *reinterpret_cast<void**>(static_cast<uint8_t*>((__bridge void*)v) + ivar_getOffset(iv));
        if (dva && strstr(kf::nameOf(kf::dynamicType(dva)), "TabViewImpl") && walk(dva, 0, spot, budget)) return true;
    }
    for (NSView* s in v.subviews)
        if (search(s, spot, budget)) return true;
    return false;
}
bool locate(Spot& spot) {
    if (!monitorApi().ok) return false;
    for (NSWindow* w in NSApp.windows) {
        if (!w.visible || w == panel || !w.contentView) continue;
        int budget = 6000;
        if (!search(w.contentView, spot, budget) || NSWidth(spot.frame) < 160 || NSHeight(spot.frame) < 90) continue;
        spot.owner = w;
        return true;
    }
    return false;
}

void hide(const char* why) {
    [view reset];
    if (panel) {
        [panel.parentWindow removeChildWindow:panel];
        [panel orderOut:nil];
    }
    where = why;
}
void close() {
    [timer invalidate];
    timer = nil;
    hide("fechado");
}

void place() {
    static CFAbsoluteTime lastTick = 0;
    bool alive;
    {
        std::lock_guard<std::mutex> lock(gate);
        const CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
        // o Premiere ficou ocupado (gravando muitos keyframes): o painel também não tinha como falar
        if (now - lastTick > 1) lastContact = now;
        lastTick = now;
        alive = now - lastContact < 4;
    }
    if (!alive) { close(); return; }          // o painel fechou ou travou: a camada some
    lang::refresh();
    [view adopt];
    Spot spot;
    if (!locate(spot)) { hide(monitorApi().ok ? "Program Monitor nao esta visivel" : "esta versao do Premiere nao e suportada"); return; }
    view->image = spot.image;
    view->shown = spot.shown;
    // a imagem tem que ter o formato do quadro da sequência: senão o monitor está num modo que não serve
    const double want = view->data.seqW / view->data.seqH, got = spot.image.size.height > 0 ? spot.image.size.width / spot.image.size.height : 0;
    view->warn = spot.image.size.width < 20 || std::fabs(got / want - 1) > 0.02 ? tr("O monitor não está mostrando a imagem da sequência.", "The monitor is not showing the sequence image.") : "";
    [panel setFrame:spot.frame display:NO];
    if (panel.parentWindow != spot.owner) {
        [panel.parentWindow removeChildWindow:panel];
        [spot.owner addChildWindow:panel ordered:NSWindowAbove];
    }
    view.needsDisplay = YES;
    char s[240];
    snprintf(s, sizeof s, "visivel %.0f,%.0f %.0fx%.0f imagem=%.0f,%.0f %.0fx%.0f marcas=%zu rastreado=%d", spot.frame.origin.x, spot.frame.origin.y,
             spot.frame.size.width, spot.frame.size.height, spot.image.origin.x, spot.image.origin.y, spot.image.size.width, spot.image.size.height,
             view->data.marks.size(), view->data.tracked);
    where = s;
}

void open() {
    if (!panel) {
        panel = [[VEMonitorPanel alloc] initWithContentRect:NSMakeRect(0, 0, 320, 180)
                                                  styleMask:NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel
                                                    backing:NSBackingStoreBuffered
                                                      defer:NO];
        panel.releasedWhenClosed = NO;
        panel.hidesOnDeactivate = NO;
        panel.hasShadow = NO;
        panel.opaque = NO;
        panel.backgroundColor = NSColor.clearColor;
        panel.ignoresMouseEvents = NO;               // dito assim, os cliques param aqui mesmo onde é transparente
        panel.acceptsMouseMovedEvents = YES;
        view = [[VEMonitorView alloc] initWithFrame:NSMakeRect(0, 0, 320, 180)];
        view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        panel.contentView = view;
    }
    if (!timer) {
        view->data = Scene{};
        view->adopted = 0;
        view->gen = 0;
        view->nudge = NSZeroSize;
        timer = [NSTimer timerWithTimeInterval:0.1 repeats:YES block:^(NSTimer*) { place(); }];
        [NSRunLoop.mainRunLoop addTimer:timer forMode:NSRunLoopCommonModes];
    }
    place();
}

bool parse(const char* text, Scene& s) {
    std::istringstream all(text);
    std::string line;
    while (std::getline(all, line)) {
        if (line.size() < 2) continue;
        const std::string v = line.substr(2);
        std::istringstream in(v);
        in.imbue(std::locale::classic());
        double x, y;
        switch (line[0]) {
            case 's': if (!(in >> s.seqW >> s.seqH) || s.seqW <= 0 || s.seqH <= 0) return false; break;
            case 'p': s.area = v == "a"; break;
            case 'g': s.gen = (unsigned)strtoul(v.c_str(), nullptr, 10); break;
            case 'h': s.pending = v == "1"; break;
            case 'f': { int busy = 0, tracked = 0; in >> busy >> tracked; s.busy = busy != 0; s.tracked = tracked != 0; break; }
            case 'k': s.tone = atoi(v.c_str()); break;
            case 'q': s.note = v; break;
            case 'm': while (in >> x >> y) s.marks.push_back(NSMakePoint(x, y)); break;
            case 't': while (in >> x >> y) s.path.push_back(NSMakePoint(x, y)); break;
        }
    }
    return true;
}

}  // namespace

// Mostra ou atualiza a marcação.
ES_API long mkShow(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    Scene s;
    if (!parse(argv[0].data.string, s)) return kESErrBadArgumentList;
    if (!monitorApi().ok) return retString(out, "Esta versão do Premiere não deixa marcar no monitor: marque no painel.");
    {
        std::lock_guard<std::mutex> lock(gate);
        incoming = s;
        revision++;
        lastContact = CFAbsoluteTimeGetCurrent();
    }
    dispatch_async(dispatch_get_main_queue(), ^{ open(); });
    return retString(out, "ok");
}

// Devolve o que o usuário fez desde a última chamada.
ES_API long mkPoll(TaggedData*, long, TaggedData* out) {
    std::lock_guard<std::mutex> lock(gate);
    lastContact = CFAbsoluteTimeGetCurrent();
    std::string r = events;
    events.clear();
    return retString(out, r);
}

ES_API long mkHide(TaggedData*, long, TaggedData* out) {
    {
        std::lock_guard<std::mutex> lock(gate);
        events.clear();
    }
    dispatch_async(dispatch_get_main_queue(), ^{ close(); });
    return retString(out, "ok");
}

// onde a camada está (para os testes)
ES_API long mkWhere(TaggedData*, long, TaggedData* out) {
    __block std::string r = "a thread principal nao respondeu";
    if ([NSThread isMainThread]) return retString(out, where);
    dispatch_semaphore_t done = dispatch_semaphore_create(0);
    dispatch_async(dispatch_get_main_queue(), ^{ r = where + (panel ? " janela=" + std::to_string(panel.windowNumber) : ""); dispatch_semaphore_signal(done); });
    dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC));
    return retString(out, r);
}
