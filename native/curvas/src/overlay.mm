// Editor de curvas sobre a área de keyframes do Effect Controls: gráfico de valor, gráfico de
// velocidade, barra de botões e miniaturas de curvas prontas.
// É uma janela nossa, filha da janela do Premiere: não mexe nas views dele nem tira o foco
// (espaço e Cmd+Z continuam indo para o Premiere). A posição vem de keyframes.h.
// Os dados chegam do painel (ovShow) e cada ação do usuário volta por ovPoll, uma linha por
// passo de desfazer.
// Enquanto um número está sendo digitado, um monitor de eventos segura o teclado para as
// teclas não virarem atalhos do Premiere.
#import <Cocoa/Cocoa.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <functional>
#include <map>
#include <mutex>
#include <set>
#include <sstream>
#include <string>
#include <vector>
#include "es.h"
#include "keyframes.h"
#include "lang.h"
#include "overlay.h"
#include "shapes.h"

namespace {

// um keyframe: modo 0 linear, 4 parado, 5 bezier; velocidades em unidades do gráfico por segundo.
// Medido no Premiere 27: o lado linear vale influência 1/6 com a velocidade da reta, e a chegada
// num keyframe parado tem alça de tamanho zero.
const double kLinear = 1.0 / 6;
struct Knot { double t = 0, v = 0; int mode = 5; double iv = 0, ii = 1.0 / 3, ov = 0, oi = 1.0 / 3; bool fresh = false; };

// curva salva pelo usuário: posição na lista do painel, pontos de controle e nome
struct Saved { int index; std::array<double, 4> c; std::string name; };

struct Model {
    std::vector<std::string> names;                 // propriedades animadas (abas)
    int active = 0;
    std::string id, message, note, unit;
    std::vector<Knot> keys;
    std::vector<Saved> saved;
    bool bounded = false;                           // Posição: o progresso não volta nem passa
    bool filled = false;                            // há keyframes que uma curva pronta criou no meio
    bool showValue = true, showSpeed = true;        // escolha feita no Hub
    double playhead = -1e18, fps = 30, offset = 0;
};

std::mutex gate;
Model incoming;
unsigned revision = 0;
std::string events;
CFAbsoluteTime lastContact = 0;
std::function<void(const std::string&)> nativeAction;   // modo nativo: as ações não voltam ao painel

void push(const std::string& e) {
    if (nativeAction) {
        const std::string action = e;
        dispatch_async(dispatch_get_main_queue(), ^{ if (nativeAction) nativeAction(action); });
        return;
    }
    std::lock_guard<std::mutex> lock(gate);
    events += e + "\n";
}

struct Preset {
    const char* pt; const char* en; std::array<double, 4> c;
    const char* mode = nullptr;                     // com keyframes no meio: quem grava é o modo nativo
    const char* name() const { return tr(pt, en); }
    shapes::Curve shape() const { return !mode ? shapes::single(c.data()) : *mode == 'b' ? shapes::bounce() : shapes::elastic(); }
};
const Preset presets[] = {                          // valores padrão de easing (easings.net)
    {"Sine", "Sine", {0.37, 0, 0.63, 1}},         {"Quad", "Quad", {0.45, 0, 0.55, 1}},      {"Cubic", "Cubic", {0.65, 0, 0.35, 1}},
    {"Expo", "Expo", {0.87, 0, 0.13, 1}},         {"Ease in", "Ease in", {0.32, 0, 0.67, 0}},   {"Ease in forte", "Strong ease in", {0.7, 0, 0.84, 0}},
    {"Ease out", "Ease out", {0.33, 1, 0.68, 1}},     {"Ease out forte", "Strong ease out", {0.16, 1, 0.3, 1}},
    {"Passa no fim", "Overshoot", {0.34, 1.56, 0.64, 1}}, {"Recua no começo", "Anticipate", {0.36, 0, 0.66, -0.56}},
    {"Recua e passa", "Anticipate and overshoot", {0.68, -0.6, 0.32, 1.6}},
    {"Quicar", "Bounce", {0, 0, 1, 1}, "bounce"}, {"Elástico", "Elastic", {0, 0, 1, 1}, "elastic"},
};

NSColor* rgb(int hex, double alpha = 1) {
    return [NSColor colorWithSRGBRed:((hex >> 16) & 255) / 255.0 green:((hex >> 8) & 255) / 255.0 blue:(hex & 255) / 255.0 alpha:alpha];
}

const int kBlue = 0x4fa6f0, kOrange = 0xf0a843, kText = 0xd6d6d6, kDim = 0x8a8a8a;

struct Item {
    NSRect rect;
    std::string action, label, hint;
    bool on = false, enabled = true;
    bool ring = false;                              // aba que os botões também mudam
    int preset = -1, saved = -1;                    // saved: posição em data.saved
    int field = -1;                                 // 0 influência e 1 velocidade de entrada; 2 e 3 de saída
    bool local = false;                             // linha de menu que age no próprio gráfico
};

struct Change { int key; bool hasIn, hasOut; double iv, ii, ov, oi; };

struct Grab {
    int key = -1;
    bool out = true, speed = false, linked = false, moved = false, locked = false;
    double vel0 = 0, other0 = 0;                    // velocidades antes do arrasto (lado puxado e o outro)
    NSPoint start = NSZeroPoint;
};

double textWidth(const std::string& s, double size) {
    return ceil([@(s.c_str()) sizeWithAttributes:@{NSFontAttributeName: [NSFont systemFontOfSize:size]}].width);
}

// número com vírgula, como o Premiere mostra aqui
std::string number(double v, int decimals) {
    char s[40];
    snprintf(s, sizeof s, "%.*f", decimals, std::fabs(v) < 0.5 * std::pow(10.0, -decimals) ? 0 : v);
    std::string r = s;
    std::replace(r.begin(), r.end(), '.', ',');
    return r;
}

bool readNumber(std::string s, double& v) {
    std::replace(s.begin(), s.end(), ',', '.');
    std::istringstream in(s);
    in.imbue(std::locale::classic());
    if (!(in >> v) || !std::isfinite(v)) return false;
    char rest;
    return !(in >> rest);
}

double niceStep(double range, int lines) {
    const double raw = range / lines, base = std::pow(10, std::floor(std::log10(raw)));
    for (double m : {1.0, 2.0, 2.5, 5.0, 10.0})
        if (base * m >= raw) return base * m;
    return base * 10;
}

// ponto (tempo, valor) e velocidade no parâmetro u de um trecho bezier
void sample(const std::array<NSPoint, 4>& p, double u, double& t, double& v, double& speed) {
    const double m = 1 - u;
    t = m * m * m * p[0].x + 3 * m * m * u * p[1].x + 3 * m * u * u * p[2].x + u * u * u * p[3].x;
    v = m * m * m * p[0].y + 3 * m * m * u * p[1].y + 3 * m * u * u * p[2].y + u * u * u * p[3].y;
    const double dt = 3 * (m * m * (p[1].x - p[0].x) + 2 * m * u * (p[2].x - p[1].x) + u * u * (p[3].x - p[2].x));
    const double dv = 3 * (m * m * (p[1].y - p[0].y) + 2 * m * u * (p[2].y - p[1].y) + u * u * (p[3].y - p[2].y));
    speed = dv / std::max(dt, (p[3].x - p[0].x) * 0.02);
}

}  // namespace

@interface VEGraphView : NSView {
  @public
    Model data;
    unsigned adopted;
    std::string shownId;
    std::set<int> picked;                 // keyframes escolhidos
    std::set<int> also;                   // abas das outras propriedades escolhidas no Effect Controls
    int manual, focus;                    // trecho escolhido no clique; keyframe da última alça puxada
    bool join, snap, showPresets, presetsInMenu, zoomed, hasCopy, wideLayout;
    std::array<double, 4> copied;
    double t0, t1, vlo, vhi, slo, shi;
    bool follow;                          // o tempo acompanha a régua do Effect Controls
    double f0, f1;
    Grab grab;
    bool boxing, boxAdds;                 // caixa de seleção
    NSPoint boxFrom, boxTo;
    int editing;                          // campo sendo digitado, ou -1
    std::string typed;
    id monitor;
    bool menuOpen;                        // menu do botão direito
    NSRect menuRect;
    std::vector<Item> menuRows;
    std::string hover;
    std::vector<Item> items;
    std::vector<std::pair<NSPoint, std::string>> labels;
    NSRect ruler, valueBox, speedBox;
    double valuesTop;
}
@end

@implementation VEGraphView
- (instancetype)initWithFrame:(NSRect)frame {
    if ((self = [super initWithFrame:frame])) {
        manual = focus = editing = -1;
        snap = showPresets = true;
        join = zoomed = hasCopy = boxing = boxAdds = menuOpen = presetsInMenu = follow = wideLayout = false;
        t1 = vhi = shi = 1;
        [self addTrackingArea:[[NSTrackingArea alloc] initWithRect:NSZeroRect
                                                          options:NSTrackingMouseMoved | NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways | NSTrackingInVisibleRect
                                                            owner:self
                                                         userInfo:nil]];
        [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(stopEditing) name:NSApplicationDidResignActiveNotification object:nil];
    }
    return self;
}
- (BOOL)isFlipped { return YES; }
- (BOOL)acceptsFirstMouse:(NSEvent*)e { return YES; }

- (void)adopt {
    std::lock_guard<std::mutex> lock(gate);
    if (grab.key >= 0 || adopted == revision) return;
    adopted = revision;
    const size_t before = data.keys.size();
    data = incoming;
    if (data.id != shownId || data.keys.size() != before) {
        const bool other = data.id != shownId;
        shownId = data.id;
        picked.clear();
        also.clear();
        manual = focus = -1;
        boxing = menuOpen = false;
        if (other) zoomed = false;
        [self stopEditing];
    }
}
// painel fechado ou escondido: nada fica pela metade
- (void)reset {
    [self stopEditing];
    boxing = menuOpen = false;
    grab = Grab{};
}

// ---------- contas da curva ----------
- (bool)hasCurve { return data.keys.size() >= 2; }
- (double)slope:(int)s { return (data.keys[s + 1].v - data.keys[s].v) / (data.keys[s + 1].t - data.keys[s].t); }
- (void)outOf:(int)i inf:(double&)inf vel:(double&)vel {
    const Knot& k = data.keys[i];
    if (k.mode == 0) { inf = kLinear; vel = [self slope:i]; } else { inf = k.oi; vel = k.ov; }
}
- (void)inOf:(int)j inf:(double&)inf vel:(double&)vel {
    const Knot& k = data.keys[j];
    if (k.mode == 0) { inf = kLinear; vel = [self slope:j - 1]; }
    else if (k.mode == 4) { inf = 0.001; vel = [self slope:j - 1]; }
    else { inf = k.ii; vel = k.iv; }
}
// trecho s como bezier em (tempo, valor)
- (std::array<NSPoint, 4>)cubic:(int)s {
    const Knot &a = data.keys[s], &b = data.keys[s + 1];
    const double dt = b.t - a.t;
    double oi, ov, ii, iv;
    [self outOf:s inf:oi vel:ov];
    [self inOf:s + 1 inf:ii vel:iv];
    return {NSMakePoint(a.t, a.v), NSMakePoint(a.t + oi * dt, a.v + ov * oi * dt), NSMakePoint(b.t - ii * dt, b.v - iv * ii * dt), NSMakePoint(b.t, b.v)};
}
- (int)segment {
    const int n = (int)data.keys.size();
    if (!picked.empty()) return std::min(*picked.begin(), n - 2);
    if (manual >= 0) return manual;
    int s = 0;
    while (s < n - 2 && data.playhead >= data.keys[s + 1].t) s++;
    return s;
}
// trechos que recebem um preset: os que têm as duas pontas escolhidas, ou o trecho atual
- (std::vector<int>)targets {
    std::vector<int> t;
    for (int k : picked)
        if (picked.count(k + 1)) t.push_back(k);
    if (t.empty()) t.push_back([self segment]);
    return t;
}
// keyframes mostrados na linha de valores
- (std::vector<int>)shown {
    if (grab.key >= 0) return {grab.key};
    if (!picked.empty()) return std::vector<int>(picked.begin(), picked.end());
    if (focus >= 0 && focus < (int)data.keys.size()) return {focus};
    return {};
}
- (bool)shows:(int)i out:(bool)out {
    const int n = (int)data.keys.size();
    if (out ? i >= n - 1 : i <= 0) return false;
    if (data.keys[out ? i : i - 1].mode == 4) return false;
    if (!out && data.keys[i].mode == 4) return false;       // a chegada num Hold não tem alça
    if (n <= 4) return true;
    const int s = [self segment];
    return picked.count(i) || (out ? i == s : i == s + 1);
}
- (bool)has:(int)k field:(int)f {
    const int n = (int)data.keys.size();
    const bool out = f >= 2;
    if (out ? k >= n - 1 : k <= 0) return false;
    if (data.keys[k].mode == 4) return false;
    return out || data.keys[k - 1].mode != 4;
}
- (double)value:(int)k field:(int)f {
    double inf, vel;
    if (f < 2) [self inOf:k inf:inf vel:vel]; else [self outOf:k inf:inf vel:vel];
    return f % 2 == 0 ? inf * 100 : vel;
}
// na Posição o progresso não volta nem passa: a velocidade tem teto
- (double)limit:(double)vel key:(int)k out:(bool)out inf:(double)inf {
    if (!data.bounded) return vel;
    const Knot& o = data.keys[out ? k + 1 : k - 1];
    const double span = std::fabs(o.v - data.keys[k].v), dt = std::fabs(o.t - data.keys[k].t);
    return std::min(std::max(0.0, vel), span / (inf * dt));
}

// ---------- escalas ----------
// seguindo o Premiere, o gráfico fica alinhado aos keyframes: sem margens
- (double)left { return follow && !zoomed ? 0 : 40; }
- (double)across { return self.bounds.size.width - (follow && !zoomed ? 0 : 52); }
- (double)X:(double)t { return [self left] + (t - t0) / (t1 - t0) * [self across]; }
- (double)T:(double)x { return t0 + (x - [self left]) / [self across] * (t1 - t0); }
- (double)Y:(double)v { return NSMaxY(valueBox) - (v - vlo) / (vhi - vlo) * valueBox.size.height; }
- (double)V:(double)y { return vlo + (NSMaxY(valueBox) - y) / valueBox.size.height * (vhi - vlo); }
- (double)SY:(double)s { return NSMaxY(speedBox) - (s - slo) / (shi - slo) * speedBox.size.height; }
- (double)S:(double)y { return slo + (NSMaxY(speedBox) - y) / speedBox.size.height * (shi - slo); }

- (void)fit {
    if (grab.key >= 0 || ![self hasCurve]) return;      // a escala não muda enquanto arrasta
    if (!zoomed) {
        if (follow && f1 > f0) { t0 = f0; t1 = f1; }
        else { t0 = data.keys.front().t; t1 = data.keys.back().t; }
    }
    double a = data.keys[0].v, b = a, c = 0, d = 0;
    const int n = (int)data.keys.size();
    for (int s = 0; s < n - 1; s++) {
        if (data.keys[s].mode == 4) { a = std::min<double>(a, data.keys[s + 1].v); b = std::max<double>(b, data.keys[s + 1].v); continue; }
        const auto p = [self cubic:s];
        for (int i = 0; i <= 60; i++) {
            double t, v, sp;
            sample(p, i / 60.0, t, v, sp);
            a = std::min(a, v); b = std::max(b, v);
            c = std::min(c, sp); d = std::max(d, sp);
        }
    }
    for (int i = 0; i < n; i++) {
        double inf, vel;
        if ([self shows:i out:true]) {
            [self outOf:i inf:inf vel:vel];
            const double v = data.keys[i].v + vel * inf * (data.keys[i + 1].t - data.keys[i].t);
            a = std::min(a, v); b = std::max(b, v); c = std::min(c, vel); d = std::max(d, vel);
        }
        if ([self shows:i out:false]) {
            [self inOf:i inf:inf vel:vel];
            const double v = data.keys[i].v - vel * inf * (data.keys[i].t - data.keys[i - 1].t);
            a = std::min(a, v); b = std::max(b, v); c = std::min(c, vel); d = std::max(d, vel);
        }
    }
    auto pad = [](double lo, double hi, double height, double& outLo, double& outHi) {
        const double top = 22, bottom = 9, span = hi - lo > 1e-9 ? hi - lo : 1, unit = span / std::max(20.0, height - top - bottom);
        outLo = lo - bottom * unit;
        outHi = lo + span + top * unit;
    };
    pad(a, b, valueBox.size.height, vlo, vhi);
    pad(c, d, speedBox.size.height, slo, shi);
}

// ---------- layout ----------
- (std::string)fieldText:(int)f enabled:(bool&)enabled {
    enabled = false;
    bool mixed = false;
    double first = 0;
    for (int k : [self shown]) {
        if (![self has:k field:f]) continue;
        const double v = [self value:k field:f];
        if (!enabled) { first = v; enabled = true; }
        else if (std::fabs(v - first) > 0.05) mixed = true;
    }
    if (!enabled) return "–";
    if (editing == f) return typed + "|";
    if (mixed) return tr("vários", "mixed");
    if (f % 2 == 0) return number(first, 1) + "%";
    return number(first, std::fabs(first) >= 100 ? 0 : 1) + " " + data.unit + "/s";
}

// linha com os números do keyframe: influência e velocidade de entrada e de saída
- (void)layoutValues {
    const double W = self.bounds.size.width;
    if ([self shown].empty()) return;
    const bool narrow = W < 370;
    double x = 6, y = valuesTop;
    bool sides[2] = {false, false};                 // o primeiro keyframe não tem entrada, o último não tem saída
    for (int k : [self shown])
        for (int f = 0; f < 4; f++)
            if ([self has:k field:f]) sides[f / 2] = true;
    for (int f = 0; f < 4; f++) {
        if (!sides[f / 2]) continue;
        if (f % 2 == 0) {
            if (f == 2 && sides[0]) { if (narrow) { x = 6; y += 18; } else x += 9; }
            const std::string name = f ? tr("Saída", "Out") : tr("Entrada", "In");
            labels.push_back({NSMakePoint(x, y + 2), name});
            x += textWidth(name, 10) + 5;
        }
        bool enabled = false;
        Item item;
        item.label = [self fieldText:f enabled:enabled];
        item.action = "value";
        item.hint = f % 2 ? tr("Velocidade: clique, digite e aperte Enter", "Speed: click, type and press Enter")
                          : tr("Influência: clique, digite e aperte Enter", "Influence: click, type and press Enter");
        item.field = f;
        item.enabled = enabled;
        item.on = editing == f;
        item.rect = NSMakeRect(x, y, std::max(44.0, textWidth(item.label, 10) + 10), 17);
        x += item.rect.size.width + 3;
        items.push_back(item);
    }
}

- (void)layoutItems {
    items.clear();
    labels.clear();
    const double W = self.bounds.size.width, H = self.bounds.size.height;
    double x = 6, y = 4;
    auto add = [&](const std::string& label, const std::string& action, double w, double h, const std::string& hint) -> Item& {
        if (x + w > W - 6 && x > 6) { x = 6; y += h + 3; }
        Item item;
        item.rect = NSMakeRect(x, y, w, h);
        item.label = label;
        item.action = action;
        item.hint = hint;
        items.push_back(item);
        x += w + 3;
        return items.back();
    };
    Item close;
    close.rect = NSMakeRect(W - 24, 4, 19, 19);
    close.label = "×";
    close.action = "close";
    close.hint = tr("Fecha o gráfico", "Closes the graph");
    items.push_back(close);
    for (size_t i = 0; i < data.names.size(); i++) {
        const double w = textWidth(data.names[i], 11) + 18;
        if (x + w > W - 30 && x > 6) { x = 6; y += 22; }
        Item& tab = add(data.names[i], "tab " + std::to_string(i), w, 19, data.names[i]);
        tab.on = (int)i == data.active;
        if (tab.on && !also.empty()) tab.hint = tr("Clique para mudar só esta", "Click to change only this one");
        tab.ring = also.count((int)i) > 0;
    }
    if (![self hasCurve]) {
        ruler = valueBox = speedBox = NSZeroRect;
        valuesTop = H;
        return;
    }
    x = 6; y += 23;
    // painel apertado: botões mais justos e, se ainda não der, o Presets vai para o ⋯
    auto compact = [&](double pad, bool withPresets) {
        double total = 7 + std::max(22.0, textWidth("⋯", 10.5) + pad);
        for (const char* label : {"Easy ease", "Ease in", "Ease out", "Linear", "Hold", "Presets"})
            if (withPresets || std::string(label) != "Presets") total += textWidth(label, 10.5) + pad + 3;
        return total;
    };
    double pad = 12;
    auto button = [&](const std::string& label, const std::string& action, const std::string& hint) -> Item& {
        return add(label, action, std::max(label == "⋯" ? 22.0 : 0.0, textWidth(label, 10.5) + pad), 19, hint);
    };
    // cabe tudo numa fileira? se não, o que se usa menos vai para o ⋯
    double whole = 3 * 7;
    for (const char* label : {"Easy ease", "Ease in", "Ease out", "Linear", "Hold", "Join", "Snap", "Fit", "Copy ease", "Paste ease", "Presets"})
        whole += textWidth(label, 10.5) + 15;
    const bool wide = whole <= W - 9;
    wideLayout = wide;
    if (!wide && compact(pad, true) > W - 12) pad = 8;
    presetsInMenu = !wide && compact(pad, true) > W - 12;
    button("Easy ease", "easy", tr("Suaviza a chegada e a saída", "Eases in and out of the keyframe"));
    button("Ease in", "in", tr("Desacelera ao chegar no keyframe", "Slows down into the keyframe"));
    button("Ease out", "out", tr("Acelera ao sair do keyframe", "Speeds up out of the keyframe"));
    button("Linear", "linear", tr("Velocidade constante", "Constant speed"));
    button("Hold", "hold", tr("Segura o valor até o próximo keyframe", "Holds the value until the next keyframe"));
    x += 7;
    if (wide) {
        button("Join", "join", tr("Une as alças: mesma velocidade nos dois lados", "Joins the handles: same speed on both sides")).on = join;
        button("Snap", "snap", tr("Alças grudam na horizontal e em 33%", "Handles snap to horizontal and to 33%")).on = snap;
        button("Fit", "fit", tr("Mostra a animação inteira (role o mouse para zoom)", "Shows the whole animation (scroll to zoom)")).on = !zoomed;
        x += 7;
        button("Copy ease", "copy", tr("Copia a curva do trecho", "Copies the curve of this section"));
        button("Paste ease", "paste", tr("Cola a curva no trecho", "Pastes the curve on this section")).enabled = hasCopy;
        x += 7;
    }
    if (!presetsInMenu) button("Presets", "presets", tr("Mostra ou esconde as curvas prontas", "Shows or hides the ready-made curves")).on = showPresets;
    if (!wide || nativeAction) button("⋯", "more", wide ? tr("Value graph e Speed graph", "Value graph and Speed graph") : tr("Join, Snap, Fit, copiar e colar a curva", "Join, Snap, Fit, copy and paste the curve"));
    if (showPresets && H > 300) {
        x = 6; y += 23;
        const int builtin = (int)(sizeof presets / sizeof *presets);
        // as que precisam de keyframes no meio só o modo nativo grava
        auto inside = [&](const std::array<double, 4>& c) { return nativeAction || !data.bounded || !shapes::beyond(c.data()); };
        auto usable = [&](const Preset& p) { return inside(p.c) && (!p.mode || nativeAction); };
        int count = 1;                                  // o botão +
        for (int i = 0; i < builtin; i++) count += usable(presets[i]);
        for (const Saved& c : data.saved) count += inside(c.c);
        // as miniaturas encolhem para caber numa fileira
        const double side = std::max(22.0, std::min(34.0, std::floor((W - 12 - 3 * (count - 1)) / count)));
        const double tall = side >= 30 ? 26 : 22;
        for (int i = 0; i < builtin; i++)
            if (usable(presets[i])) add("", "preset", side, tall, presets[i].name()).preset = i;
        for (int i = 0; i < (int)data.saved.size(); i++)
            if (inside(data.saved[i].c)) add("", "preset", side, tall, data.saved[i].name + tr(" (botão direito: apagar, exportar)", " (right-click: delete, export)")).saved = i;
        add("+", "save", side, tall, tr("Salva a curva · botão direito: importar e exportar", "Saves the curve · right-click: import and export"));
        y += tall + 3;
    } else {
        y += 23;
    }
    const double valuesHeight = W < 370 ? 37 : 19;
    valuesTop = H - valuesHeight - 1;
    const double strip = follow && !zoomed ? 0 : 15;
    const double top = y + 2, bottom = valuesTop - 2, room = bottom - top - strip;
    ruler = NSMakeRect(0, top, W, strip);
    const bool value = data.showValue, speed = data.showSpeed && (!value || room >= 150);
    valueBox = value ? NSMakeRect(0, top + strip, W, std::max(30.0, speed ? room * 0.56 : room)) : NSZeroRect;
    const double from = value ? NSMaxY(valueBox) + 2 : top + strip;
    speedBox = speed ? NSMakeRect(0, from, W, std::max(30.0, bottom - from)) : NSZeroRect;
    [self layoutValues];
}

// ---------- desenho ----------
- (void)text:(const std::string&)s at:(NSPoint)p size:(double)size color:(NSColor*)color {
    [@(s.c_str()) drawAtPoint:p withAttributes:@{NSFontAttributeName: [NSFont systemFontOfSize:size], NSForegroundColorAttributeName: color}];
}
- (void)line:(NSPoint)a to:(NSPoint)b color:(NSColor*)color width:(double)w {
    NSBezierPath* p = [NSBezierPath bezierPath];
    [p moveToPoint:a];
    [p lineToPoint:b];
    p.lineWidth = w;
    [color setStroke];
    [p stroke];
}
- (void)box:(NSRect)r fill:(NSColor*)fill radius:(double)radius {
    [fill setFill];
    [[NSBezierPath bezierPathWithRoundedRect:r xRadius:radius yRadius:radius] fill];
}
- (void)dot:(NSPoint)p radius:(double)r color:(NSColor*)color {
    [color setFill];
    [[NSBezierPath bezierPathWithOvalInRect:NSMakeRect(p.x - r, p.y - r, 2 * r, 2 * r)] fill];
}

- (void)drawItem:(const Item&)it {
    const bool preset = it.preset >= 0 || it.saved >= 0, hot = !hover.empty() && hover == it.hint && it.enabled;
    [self box:it.rect fill:rgb(it.on ? 0x2b6fb8 : preset ? (hot ? 0x454545 : 0x303030) : (hot ? 0x4a4a4a : 0x3a3a3a)) radius:3];
    if (preset) {
        const shapes::Curve c = it.preset >= 0 ? presets[it.preset].shape() : shapes::single(data.saved[it.saved].c.data());
        double lo = 0, hi = 1;
        for (size_t i = 0; i + 1 < c.size(); i++) {
            const bool two = c.size() == 2;             // com vários pontos, contam eles e não as alças
            lo = std::min({lo, two ? c[i].oy : c[i].y, two ? c[i + 1].iy : c[i + 1].y});
            hi = std::max({hi, two ? c[i].oy : c[i].y, two ? c[i + 1].iy : c[i + 1].y});
        }
        const double pad = it.rect.size.width < 26 ? 4 : it.rect.size.width < 30 ? 5 : 6;
        const NSRect r = NSInsetRect(it.rect, pad, 5);
        auto at = [&](double x, double y) { return NSMakePoint(r.origin.x + x * r.size.width, NSMaxY(r) - (y - lo) / (hi - lo) * r.size.height); };
        NSBezierPath* p = [NSBezierPath bezierPath];
        [p moveToPoint:at(0, 0)];
        for (size_t i = 0; i + 1 < c.size(); i++)
            [p curveToPoint:at(c[i + 1].x, c[i + 1].y) controlPoint1:at(c[i].ox, c[i].oy) controlPoint2:at(c[i + 1].ix, c[i + 1].iy)];
        p.lineWidth = 1.5;
        [rgb(it.saved >= 0 ? kOrange : 0xa9c8e8) setStroke];
        [p stroke];
        [self dot:at(0, 0) radius:2 color:rgb(0xd8d8d8)];
        [self dot:at(1, 1) radius:2 color:rgb(0xd8d8d8)];
        return;
    }
    const double size = it.action == "close" || it.action == "save" ? 14 : it.action.rfind("tab", 0) == 0 ? 11 : it.field >= 0 ? 10 : 10.5;
    const double w = textWidth(it.label, size);
    [self text:it.label at:NSMakePoint(NSMidX(it.rect) - w / 2, NSMidY(it.rect) - size * 0.64) size:size color:rgb(it.enabled ? (it.on ? 0xffffff : kText) : 0x6a6a6a)];
    if (it.ring) {
        NSBezierPath* edge = [NSBezierPath bezierPathWithRoundedRect:NSInsetRect(it.rect, 0.75, 0.75) xRadius:3 yRadius:3];
        edge.lineWidth = 1.5;
        [rgb(kBlue) setStroke];
        [edge stroke];
    }
}

- (std::string)timecode:(long long)f {
    const int fps = std::max(1, (int)llround(data.fps));
    if (f < 0) f = 0;
    const long long s = f / fps;
    char out[32];
    snprintf(out, sizeof out, "%02lld:%02lld:%02lld:%02lld", s / 3600, s / 60 % 60, s % 60, f % fps);
    return out;
}

- (void)grid:(NSRect)box low:(double)lo high:(double)hi speed:(bool)speed {
    const double step = niceStep(hi - lo, std::max(2, (int)(box.size.height / 34)));
    for (double v = std::ceil(lo / step) * step; v <= hi; v += step) {
        const double y = speed ? [self SY:v] : [self Y:v];
        if (y < box.origin.y + 16 || y > NSMaxY(box) - 6) continue;
        [self line:NSMakePoint(0, y) to:NSMakePoint(box.size.width, y) color:rgb(0x303030) width:1];
        char s[32];
        snprintf(s, sizeof s, step >= 1 ? "%.0f" : step >= 0.1 ? "%.1f" : "%.3f", std::fabs(v) < step / 1000 ? 0 : v);
        if (y - 11 >= box.origin.y + 15)                // o número não passa por cima do nome do gráfico
            [self text:s at:NSMakePoint(4, y - 11) size:9 color:rgb(kDim)];
    }
}

- (void)keySquare:(NSPoint)p chosen:(bool)chosen {
    [rgb(chosen ? kBlue : 0xffffff) setFill];
    NSRectFill(NSMakeRect(p.x - 4, p.y - 4, 8, 8));
    if (chosen) {
        [rgb(0xffffff) setStroke];
        [NSBezierPath strokeRect:NSMakeRect(p.x - 5.5, p.y - 5.5, 11, 11)];
    }
}

- (NSPoint)handlePoint:(int)i out:(bool)out speed:(bool)speed {
    double inf, vel;
    if (out) [self outOf:i inf:inf vel:vel]; else [self inOf:i inf:inf vel:vel];
    const double dt = out ? data.keys[i + 1].t - data.keys[i].t : data.keys[i].t - data.keys[i - 1].t;
    const double dir = out ? 1 : -1, t = data.keys[i].t + dir * inf * dt * [self reach:speed];
    return NSMakePoint([self X:t], speed ? [self SY:vel] : [self Y:data.keys[i].v + dir * vel * inf * dt]);
}
// no de velocidade a alça anda metade da influência, como no After Effects: 100% é o meio do trecho,
// e nenhum lado passa para o outro
- (double)reach:(bool)speed { return speed ? 0.5 : 1; }
// velocidade de entrada e de saída têm cada uma o seu quadrado (como no After Effects)
- (bool)hasSpeedKey:(int)i out:(bool)out {
    if (out ? i >= (int)data.keys.size() - 1 : i <= 0) return false;
    return data.keys[out ? i : i - 1].mode != 4;
}
- (NSPoint)speedKey:(int)i out:(bool)out {
    double inf, vel = 0;
    if ([self hasSpeedKey:i out:out]) {
        if (out) [self outOf:i inf:inf vel:vel]; else [self inOf:i inf:inf vel:vel];
    }
    return NSMakePoint([self X:data.keys[i].t], [self SY:vel]);
}
- (NSPoint)valueKey:(int)i { return NSMakePoint([self X:data.keys[i].t], [self Y:data.keys[i].v]); }

- (void)drawGraph:(bool)speed {
    const NSRect box = speed ? speedBox : valueBox;
    if (NSIsEmptyRect(box)) return;
    [NSGraphicsContext saveGraphicsState];
    NSRectClip(box);
    [self box:box fill:rgb(0x222222) radius:0];
    [self grid:box low:speed ? slo : vlo high:speed ? shi : vhi speed:speed];
    const int n = (int)data.keys.size();
    const std::vector<int> on = [self targets];
    NSColor* color = rgb(speed ? kOrange : kBlue);
    if (!speed) {                                       // o valor parado antes e depois da animação
        const NSPoint first = [self valueKey:0], last = [self valueKey:n - 1];
        [self line:NSMakePoint(0, first.y) to:first color:color width:1.6];
        [self line:last to:NSMakePoint(box.size.width, last.y) color:color width:1.6];
    }
    for (int s = 0; s < n - 1; s++) {
        NSBezierPath* path = [NSBezierPath bezierPath];
        path.lineWidth = std::find(on.begin(), on.end(), s) != on.end() ? 2.4 : 1.6;
        const Knot &a = data.keys[s], &b = data.keys[s + 1];
        if (a.mode == 4) {
            const double y = speed ? [self SY:0] : [self Y:a.v];
            [path moveToPoint:NSMakePoint([self X:a.t], y)];
            [path lineToPoint:NSMakePoint([self X:b.t], y)];
            if (!speed) [path lineToPoint:[self valueKey:s + 1]];
        } else {
            const auto p = [self cubic:s];
            for (int i = 0; i <= 80; i++) {
                double t, v, sp;
                sample(p, i / 80.0, t, v, sp);
                const NSPoint at = NSMakePoint([self X:t], speed ? [self SY:sp] : [self Y:v]);
                if (i) [path lineToPoint:at]; else [path moveToPoint:at];
            }
        }
        [color setStroke];
        [path stroke];
    }
    for (int i = 0; i < n; i++)
        for (int side = 0; side < 2; side++) {
            const bool out = side == 1;
            if (![self shows:i out:out]) continue;
            const NSPoint key = speed ? [self speedKey:i out:out] : [self valueKey:i];
            const NSPoint h = [self handlePoint:i out:out speed:speed];
            const bool held = grab.key == i && grab.out == out;
            // saída de um keyframe em branco, chegada em rosa; quando os dois braços de um trecho se
            // cruzam na mesma altura, ficam lado a lado para os dois aparecerem de ponta a ponta
            const int left = out ? i : i - 1;
            double beside = 0;
            if ([self shows:left out:true] && [self shows:left + 1 out:false]) {
                const NSPoint a = [self handlePoint:left out:true speed:speed], b = [self handlePoint:left + 1 out:false speed:speed];
                if (a.x > b.x && std::fabs(a.y - b.y) < 3) beside = out ? -1.5 : 1.5;
            }
            NSColor* arm = rgb(held ? 0xffffff : out ? 0xe4e4e4 : 0xe58fd2);
            [self line:NSMakePoint(key.x, key.y + beside) to:NSMakePoint(h.x, h.y + beside) color:arm width:held ? 2.4 : 1.8];
            [self dot:h radius:4.5 color:arm];
        }
    for (int i = 0; i < n; i++) {
        const bool chosen = picked.count(i) > 0;
        if (!speed) { [self keySquare:[self valueKey:i] chosen:chosen]; continue; }
        for (int side = 0; side < 2; side++)
            if ([self hasSpeedKey:i out:side == 1]) [self keySquare:[self speedKey:i out:side == 1] chosen:chosen];
    }
    if (data.playhead > -1e17) {
        const double x = [self X:data.playhead];
        [self line:NSMakePoint(x, box.origin.y) to:NSMakePoint(x, NSMaxY(box)) color:rgb(0xcfcfcf, 0.55) width:1];
    }
    std::string label = speed ? "Speed (per second)" : "Value";
    if (!data.unit.empty()) label += " · " + data.unit;
    [self text:label at:NSMakePoint(5, box.origin.y + 3) size:10 color:color];
    [NSGraphicsContext restoreGraphicsState];
}

- (void)drawMenu {
    if (!menuOpen) return;
    [self box:NSInsetRect(menuRect, -1, -1) fill:rgb(0x5a5a5a) radius:5];
    [self box:menuRect fill:rgb(0x2b2b2b) radius:4];
    for (const Item& row : menuRows) {
        if (!hover.empty() && hover == row.label) [self box:row.rect fill:rgb(0x2b6fb8) radius:3];
        [self text:row.label at:NSMakePoint(row.rect.origin.x + 7, row.rect.origin.y + 3) size:11 color:rgb(row.enabled ? kText : 0x6a6a6a)];
    }
}

// à direita dos números, fora do gráfico: por cima dele o aviso tapava keyframes e alças
- (void)note:(const std::string&)message {
    const NSRect room = [self noteRoom];
    if (room.size.width < 40) return;
    NSMutableParagraphStyle* style = [NSMutableParagraphStyle new];
    style.lineBreakMode = NSLineBreakByWordWrapping;
    NSDictionary* look = @{NSFontAttributeName: [NSFont systemFontOfSize:10], NSForegroundColorAttributeName: rgb(kText), NSParagraphStyleAttributeName: style};
    const NSStringDrawingOptions options = NSStringDrawingUsesLineFragmentOrigin | NSStringDrawingTruncatesLastVisibleLine;
    NSString* text = @(message.c_str());
    const double height = std::min(room.size.height, std::ceil([text boundingRectWithSize:room.size options:options attributes:look].size.height));
    [text drawWithRect:NSMakeRect(room.origin.x, NSMidY(room) - height / 2, room.size.width, height) options:options attributes:look];
}
- (NSRect)noteRoom {
    const double W = self.bounds.size.width, H = self.bounds.size.height;
    double left = 6;
    for (const Item& it : items)
        if (it.field >= 0) left = std::max(left, NSMaxX(it.rect) + 10);
    return NSMakeRect(left, valuesTop, W - 6 - left, H - valuesTop);
}

- (void)drawRect:(NSRect)dirty {
    [self layoutItems];
    [self fit];
    const double W = self.bounds.size.width, H = self.bounds.size.height;
    [self box:self.bounds fill:rgb(0x1d1d1d) radius:0];
    for (const Item& it : items) [self drawItem:it];
    if (![self hasCurve]) {
        NSMutableParagraphStyle* p = [NSMutableParagraphStyle new];
        p.alignment = NSTextAlignmentCenter;
        [@(data.message.c_str()) drawInRect:NSMakeRect(14, H / 2 - 30, W - 28, 60)
                             withAttributes:@{NSFontAttributeName: [NSFont systemFontOfSize:12], NSForegroundColorAttributeName: rgb(kDim), NSParagraphStyleAttributeName: p}];
        return;
    }
    // régua com o tempo da timeline
    double frames = 1;
    const double perFrame = [self across] / std::max(1e-6, (t1 - t0) * data.fps);
    for (double f : {1.0, 2.0, 5.0, 10.0, 15.0, 30.0, 60.0, 150.0, 300.0, 600.0, 1800.0, 3600.0}) {
        frames = f;
        if (f * perFrame >= 72) break;
    }
    const double shift = data.offset * data.fps;
    double drawnTo = 0;                                  // os tempos das pontas não se encostam
    for (double f = std::ceil(([self T:0] * data.fps + shift) / frames) * frames; ruler.size.height > 0; f += frames) {
        const double x = [self X:(f - shift) / data.fps];
        if (x > W) break;
        [self line:NSMakePoint(x, NSMaxY(ruler) - 4) to:NSMakePoint(x, NSMaxY(ruler)) color:rgb(0x6a6a6a) width:1];
        const std::string code = [self timecode:llround(f)];
        const double cw = textWidth(code, 9), left = std::min(W - cw - 2, std::max(2.0, x - cw / 2));
        if (left < drawnTo) continue;
        [self text:code at:NSMakePoint(left, ruler.origin.y) size:9 color:rgb(kDim)];
        drawnTo = left + cw + 6;
    }
    if (ruler.size.height > 0 && data.playhead > -1e17) [self box:NSMakeRect([self X:data.playhead] - 4, NSMaxY(ruler) - 7, 8, 7) fill:rgb(0x2f8cf0) radius:2];
    [self drawGraph:false];
    [self drawGraph:true];
    if (boxing) {
        const NSRect r = [self boxRect];
        [self box:r fill:rgb(kBlue, 0.16) radius:0];
        [rgb(kBlue) setStroke];
        [NSBezierPath strokeRect:NSInsetRect(r, 0.5, 0.5)];
    }
    for (const auto& l : labels) [self text:l.second at:l.first size:10 color:rgb(kDim)];
    const bool free = [self shown].empty();
    std::string message = !hover.empty() && !menuOpen ? hover : data.note;
    if (message.empty() && free) message = tr("Arraste uma alça, ou faça uma caixa em volta dos keyframes.", "Drag a handle, or draw a box around the keyframes.");
    if (!message.empty()) {
        if (free) {
            [self text:message at:NSMakePoint(6, valuesTop + 3) size:10 color:rgb(kDim)];
        } else {
            [self note:message];
        }
    }
    [self drawMenu];
}

// ---------- ações ----------
// Vira bezier guardando a forma que os dois lados já tinham. O Premiere sozinho mudaria o lado
// não tocado (vira "auto"), por isso um keyframe recém-convertido é gravado inteiro.
- (void)toBezier:(int)i {
    Knot& k = data.keys[i];
    if (k.mode == 5) return;
    double iin = k.ii, ivel = k.iv, oin = k.oi, ovel = k.ov;
    if (i > 0) [self inOf:i inf:iin vel:ivel];
    if (i < (int)data.keys.size() - 1 && k.mode != 4) [self outOf:i inf:oin vel:ovel];
    else if (i < (int)data.keys.size() - 1) { oin = kLinear; ovel = [self slope:i]; }
    k.ii = iin; k.iv = ivel; k.oi = oin; k.ov = ovel;
    k.mode = 5;
    k.fresh = true;
}
- (void)discardStale {
    std::lock_guard<std::mutex> lock(gate);
    adopted = revision;
}
// aplica no desenho e manda ao painel numa linha só (um passo de desfazer)
- (void)write:(const std::vector<Change>&)changes { [self write:changes tail:""]; }
- (void)write:(const std::vector<Change>&)changes tail:(const std::string&)tail {
    std::map<int, Change> byKey;                        // um keyframe só pode aparecer uma vez
    for (const Change& c : changes) {
        Change& m = byKey.emplace(c.key, Change{c.key, false, false, 0, 0, 0, 0}).first->second;
        if (c.hasIn) { m.hasIn = true; m.iv = c.iv; m.ii = c.ii; }
        if (c.hasOut) { m.hasOut = true; m.ov = c.ov; m.oi = c.oi; }
    }
    std::ostringstream line;
    line.precision(10);
    line << "w";
    bool any = false;
    for (const auto& pair : byKey) {
        const Change& c = pair.second;
        bool in = c.hasIn && c.key > 0;
        const bool out = c.hasOut && c.key < (int)data.keys.size() - 1;
        if (in && !out && data.keys[c.key].mode == 4) {
            data.note = tr("O keyframe de chegada está em Hold: só a saída muda.", "The arriving keyframe is on Hold: only the out side changes.");
            in = false;
        }
        if (!in && !out) continue;
        any = true;
        [self toBezier:c.key];
        Knot& k = data.keys[c.key];
        if (in) { k.iv = c.iv; k.ii = c.ii; }
        if (out) { k.ov = c.ov; k.oi = c.oi; }
        line << ' ' << c.key;
        if (in || (k.fresh && c.key > 0)) line << ' ' << k.iv << ' ' << k.ii; else line << " - -";
        if (out || (k.fresh && c.key < (int)data.keys.size() - 1)) line << ' ' << k.ov << ' ' << k.oi; else line << " - -";
        k.fresh = false;
    }
    if (!any) return;
    push(line.str() + tail);
    [self discardStale];
}
// o que as outras propriedades escolhidas recebem junto: " & lado join influência velocidade keyframes…".
// A velocidade vai como proporção da velocidade média do trecho, porque cada uma tem a sua unidade.
- (std::string)tailFor:(const std::vector<int>&)keys out:(bool)out linked:(bool)linked inf:(double)inf ratio:(double)ratio {
    if (also.empty() || keys.empty()) return "";
    std::ostringstream line;
    line.precision(10);
    line << " & " << (out ? 'o' : 'i') << ' ' << linked;
    if (std::isnan(inf)) line << " -"; else line << ' ' << inf;
    if (std::isnan(ratio)) line << " -"; else line << ' ' << ratio;
    for (int k : keys) line << ' ' << k;
    return line.str();
}
- (double)ratioOf:(double)vel key:(int)k out:(bool)out {
    const double mean = [self slope:out ? k : k - 1];
    return std::fabs(vel) < 1e-9 ? 0 : std::fabs(mean) < 1e-9 ? NAN : vel / mean;
}

- (std::array<double, 4>)easeOf:(int)s {
    const double dt = data.keys[s + 1].t - data.keys[s].t, dv = data.keys[s + 1].v - data.keys[s].v;
    const auto p = [self cubic:s];
    const bool flat = std::fabs(dv) < 1e-9;
    return {(p[1].x - p[0].x) / dt, flat ? 0 : (p[1].y - p[0].y) / dv, (p[2].x - p[0].x) / dt, flat ? 1 : (p[2].y - p[0].y) / dv};
}
// a mesma curva nos trechos dados, num passo de desfazer só
- (void)applyEase:(const std::array<double, 4>&)c segments:(const std::vector<int>&)segments {
    std::vector<Change> changes;
    for (int s : segments) {
        const double dt = data.keys[s + 1].t - data.keys[s].t, dv = data.keys[s + 1].v - data.keys[s].v;
        const double oi = std::min(1.0, std::max(0.001, c[0])), ii = std::min(1.0, std::max(0.001, 1 - c[2]));
        double y1 = c[1], y2 = c[3];
        if (data.bounded) { y1 = std::min(1.0, std::max(0.0, y1)); y2 = std::min(1.0, std::max(0.0, y2)); }
        changes.push_back(Change{s, false, true, 0, 0, dv * y1 / (oi * dt), oi});
        changes.push_back(Change{s + 1, true, false, dv * (1 - y2) / (ii * dt), ii, 0, 0});
    }
    [self write:changes];
}
// Linear e Hold: o Premiere grava o modo, não a alça
- (void)setMode:(int)mode keys:(const std::vector<int>&)keys {
    std::string line = mode == 0 ? "L" : "H";
    for (int k : keys) {
        data.keys[k].mode = mode;
        line += " " + std::to_string(k);
    }
    push(line);
    [self discardStale];
}

// com keyframes de outras propriedades escolhidos no Effect Controls, a ação vale para todas: quem
// grava é o modo nativo, num passo de desfazer só
- (bool)together:(const std::string&)mode {
    if (also.empty()) return false;
    push("e " + mode);
    return true;
}
// o modo nativo grava: os keyframes do trecho ficam escolhidos, para ele saber qual é
- (void)native:(const std::string&)mode {
    if (picked.empty()) { const int s = [self segment]; picked = {s, s + 1}; }
    push("e " + mode);
}
- (void)applyCurve:(const std::array<double, 4>&)c {
    std::ostringstream mode;
    mode.precision(10);
    mode << "curve " << c[0] << ' ' << c[1] << ' ' << c[2] << ' ' << c[3];
    if (nativeAction && (data.filled || (data.bounded && shapes::beyond(c.data())))) [self native:mode.str()];
    else if (![self together:mode.str()]) [self applyEase:c segments:[self targets]];
}

- (void)toolbar:(const std::string&)action {
    if ((action == "easy" || action == "in" || action == "out" || action == "linear" || action == "hold") && [self together:action]) return;
    const int n = (int)data.keys.size(), s = [self segment];
    const double third = 1.0 / 3;
    std::vector<int> keys(picked.begin(), picked.end());
    std::vector<Change> changes;
    if (action == "easy" || action == "in" || action == "out") {
        const bool in = action != "out", out = action != "in";
        if (keys.empty()) {
            if (out) changes.push_back(Change{s, false, true, 0, 0, 0, third});
            if (in) changes.push_back(Change{s + 1, true, false, 0, third, 0, 0});
        } else {
            for (int k : keys) changes.push_back(Change{k, in, out, 0, third, 0, third});
        }
        [self write:changes];
    } else if (action == "linear") {
        if (keys.empty()) [self applyEase:{third, third, 2 * third, 2 * third} segments:{s}];
        else [self setMode:0 keys:keys];
    } else if (action == "hold") {
        std::vector<int> held;
        for (int k : keys)
            if (k < n - 1) held.push_back(k);
        if (held.empty()) held.push_back(keys.empty() ? s : n - 2);
        [self setMode:4 keys:held];
    } else if (action == "join") {
        join = !join;
    } else if (action == "snap") {
        snap = !snap;
    } else if (action == "fit") {
        zoomed = false;
    } else if (action == "copy") {
        copied = [self easeOf:s];
        hasCopy = true;
        data.note = tr("Curva do trecho copiada.", "Curve of this section copied.");
    } else if (action == "paste" && hasCopy) {
        [self applyCurve:copied];
    } else if (action == "presets") {
        showPresets = !showPresets;
    } else if (action == "save") {
        const auto c = [self easeOf:s];
        std::ostringstream line;
        line << "save " << c[0] << ' ' << c[1] << ' ' << c[2] << ' ' << c[3];
        push(line.str());
    }
}

// ---------- valores digitados ----------
- (void)stopEditing {
    if (monitor) [NSEvent removeMonitor:monitor];
    monitor = nil;
    if (editing < 0) return;
    editing = -1;
    typed.clear();
    self.needsDisplay = YES;
}
- (void)startEditing:(int)field {
    [self stopEditing];
    editing = field;
    if (!NSApp.active) [NSApp activateIgnoringOtherApps:YES];     // senão o que for digitado vai para outro app
    __weak VEGraphView* weak = self;
    monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown | NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown
                                                    handler:^NSEvent*(NSEvent* e) {
        VEGraphView* me = weak;
        return me ? [me intercept:e] : e;
    }];
}
// devolve nil quando a tecla é nossa: assim ela não vira atalho do Premiere
- (NSEvent*)intercept:(NSEvent*)e {
    if (e.type != NSEventTypeKeyDown) {
        if (e.window != self.window) [self stopEditing];
        return e;
    }
    if (e.modifierFlags & (NSEventModifierFlagCommand | NSEventModifierFlagControl)) {
        [self stopEditing];
        return e;
    }
    const unsigned short code = e.keyCode;
    if (code == 36 || code == 76) {                 // Enter
        [self commit];
    } else if (code == 53) {                        // Esc
        [self stopEditing];
    } else if (code == 48) {                        // Tab: grava e vai para o próximo campo
        int next = editing;
        [self commit];
        for (int step = 0; step < 4; step++) {
            next = (next + 1) % 4;
            bool enabled = false;
            [self fieldText:next enabled:enabled];
            if (enabled) { [self startEditing:next]; break; }
        }
    } else if (code == 51) {                        // apagar
        if (!typed.empty()) typed.pop_back();
    } else {
        for (const char* c = e.characters.UTF8String; c && *c; c++)
            if (strchr("0123456789.,-", *c) && typed.size() < 12) typed += *c;
    }
    self.needsDisplay = YES;
    return nil;
}
// grava o número digitado em todos os keyframes mostrados
- (void)commit {
    const int f = editing;
    const std::string text = typed;
    [self stopEditing];
    if (f < 0 || text.empty()) return;
    double v = 0;
    if (!readNumber(text, v)) { data.note = tr("Número inválido.", "Invalid number."); return; }
    const bool in = f < 2, influence = f % 2 == 0;
    std::vector<Change> changes;
    for (int k : [self shown]) {
        if (![self has:k field:f]) continue;
        double inf, vel;
        if (in) [self inOf:k inf:inf vel:vel]; else [self outOf:k inf:inf vel:vel];
        if (influence) inf = std::min(1.0, std::max(0.001, v / 100)); else vel = v;
        vel = [self limit:vel key:k out:!in inf:inf];
        changes.push_back(Change{k, in, !in, vel, inf, vel, inf});
        if (join && !influence && [self has:k field:in ? 3 : 1]) {       // o outro lado junto
            double oinf, ovel;
            if (in) [self outOf:k inf:oinf vel:ovel]; else [self inOf:k inf:oinf vel:ovel];
            ovel = [self limit:v key:k out:in inf:oinf];
            changes.push_back(Change{k, !in, in, ovel, oinf, ovel, oinf});
        }
    }
    data.note.clear();
    std::vector<int> typedIn;
    for (int k : [self shown]) if ([self has:k field:f]) typedIn.push_back(k);
    const double ratio = influence || typedIn.empty() ? NAN : [self ratioOf:v key:typedIn[0] out:!in];
    [self write:changes tail:[self tailFor:typedIn out:!in linked:join && !influence inf:influence ? std::min(1.0, std::max(0.001, v / 100)) : NAN ratio:ratio]];
}

// ---------- menu do botão direito ----------
- (void)openMenu:(NSPoint)p saved:(int)saved {
    [self stopEditing];
    menuRows.clear();
    if (saved >= 0) [self row:tr("Apagar \"", "Delete \"") + data.saved[saved].name + "\"" action:"del " + std::to_string(data.saved[saved].index)];
    [self row:tr("Exportar curvas salvas…", "Export saved curves…") action:"export"];
    [self row:tr("Importar curvas…", "Import curves…") action:"import"];
    [self showMenu:p];
}
- (void)openMore:(NSPoint)p {
    [self stopEditing];
    menuRows.clear();
    auto add = [&](const std::string& label, const std::string& action, bool enabled) {
        [self row:label action:action];
        menuRows.back().enabled = enabled;
        menuRows.back().local = true;
    };
    if (!wideLayout) {
        add(join ? "Join  ✓" : "Join", "join", true);
        add(snap ? "Snap  ✓" : "Snap", "snap", true);
        add("Fit", "fit", true);
        add("Copy ease", "copy", true);
        add("Paste ease", "paste", hasCopy);
        if (presetsInMenu) add(showPresets ? "Presets  ✓" : "Presets", "presets", true);
    }
    if (nativeAction) {
        [self row:data.showValue ? "Value graph  ✓" : "Value graph" action:"show value"];
        [self row:data.showSpeed ? "Speed graph  ✓" : "Speed graph" action:"show speed"];
    }
    [self showMenu:p];
}
- (void)row:(const std::string&)label action:(const std::string&)action {
    Item item;
    item.label = label;
    item.action = action;
    menuRows.push_back(item);
}
- (void)showMenu:(NSPoint)p {
    double width = 0;
    for (const Item& r : menuRows) width = std::max(width, textWidth(r.label, 11) + 16);
    const double height = menuRows.size() * 19 + 6;
    menuRect = NSMakeRect(std::max(2.0, std::min(p.x, self.bounds.size.width - width - 8)),
                          std::max(2.0, std::min(p.y, self.bounds.size.height - height - 2)), width + 6, height);
    for (size_t i = 0; i < menuRows.size(); i++)
        menuRows[i].rect = NSMakeRect(menuRect.origin.x + 3, menuRect.origin.y + 3 + i * 19, width, 19);
    menuOpen = true;
    self.needsDisplay = YES;
}
// botão direito (ou Control+clique) nas miniaturas
- (bool)contextAt:(NSPoint)p {
    for (const Item& it : items) {
        if (!NSPointInRect(p, it.rect) || (it.preset < 0 && it.saved < 0 && it.action != "save")) continue;
        [self openMenu:p saved:it.saved];
        return true;
    }
    return false;
}

// ---------- mouse ----------
- (NSPoint)local:(NSEvent*)e { return [self convertPoint:e.locationInWindow fromView:nil]; }
- (NSRect)boxRect {
    return NSMakeRect(std::min(boxFrom.x, boxTo.x), std::min(boxFrom.y, boxTo.y), std::fabs(boxTo.x - boxFrom.x), std::fabs(boxTo.y - boxFrom.y));
}

- (void)rightMouseDown:(NSEvent*)e {
    menuOpen = false;
    [self contextAt:[self local:e]];
    self.needsDisplay = YES;
}

- (void)mouseDown:(NSEvent*)e {
    const NSPoint p = [self local:e];
    if (menuOpen) {
        menuOpen = false;
        hover.clear();
        const std::vector<Item> rows = menuRows;
        for (const Item& row : rows)
            if (NSPointInRect(p, row.rect) && row.enabled) {
                if (row.local) [self toolbar:row.action]; else push(row.action);
            }
        self.needsDisplay = YES;
        return;
    }
    if ((e.modifierFlags & NSEventModifierFlagControl) && [self contextAt:p]) return;
    for (const Item& item : items) {
        if (!NSPointInRect(p, item.rect)) continue;
        const Item it = item;                       // a ação pode refazer a lista
        if (it.field >= 0) {
            if (it.enabled) [self startEditing:it.field]; else [self stopEditing];
        } else if (it.enabled) {
            [self stopEditing];
            data.note.clear();
            if (it.action == "close") push("x");
            else if (it.action.rfind("tab", 0) == 0) push(it.action);
            else if (it.preset >= 0 && presets[it.preset].mode) [self native:presets[it.preset].mode];
            else if (it.preset >= 0) [self applyCurve:presets[it.preset].c];
            else if (it.saved >= 0) [self applyCurve:data.saved[it.saved].c];
            else if (it.action == "more") [self openMore:NSMakePoint(it.rect.origin.x, NSMaxY(it.rect) + 2)];
            else [self toolbar:it.action];
        }
        self.needsDisplay = YES;
        return;
    }
    [self stopEditing];
    self.needsDisplay = YES;
    if (![self hasCurve]) return;
    const int n = (int)data.keys.size();
    const bool hasSpeed = !NSIsEmptyRect(speedBox);
    double best = 10;
    Grab found;
    for (int speed = 0; speed < (hasSpeed ? 2 : 1); speed++)
        for (int i = 0; i < n; i++)
            for (int side = 0; side < 2; side++) {
                if (![self shows:i out:side == 1] || !NSPointInRect(p, speed ? speedBox : valueBox)) continue;
                const NSPoint h = [self handlePoint:i out:side == 1 speed:speed == 1];
                const double d = hypot(h.x - p.x, h.y - p.y);
                if (d < best) { best = d; found.key = i; found.out = side == 1; found.speed = speed == 1; }
            }
    if (found.key >= 0) {
        found.start = p;
        [self hold:found];
        focus = found.key;
        if (!picked.count(found.key) && also.empty()) picked.clear();
        return;
    }
    const bool shift = e.modifierFlags & NSEventModifierFlagShift;
    for (int i = 0; i < n; i++) {
        const NSPoint b = hasSpeed ? [self speedKey:i out:false] : [self valueKey:i], c = hasSpeed ? [self speedKey:i out:true] : b;
        const NSPoint a = NSIsEmptyRect(valueBox) ? b : [self valueKey:i];
        if (hypot(a.x - p.x, a.y - p.y) < 9 || hypot(b.x - p.x, b.y - p.y) < 9 || hypot(c.x - p.x, c.y - p.y) < 9) {
            if (!shift) picked = {i};
            else if (picked.count(i)) picked.erase(i);
            else picked.insert(i);
            manual = -1;
            focus = -1;
            data.note.clear();
            return;
        }
    }
    if (p.y >= ruler.origin.y && p.y < valuesTop) {
        boxing = true;
        boxAdds = shift;
        boxFrom = boxTo = p;
    }
}

// começa a arrastar uma alça: guarda as velocidades de antes, dela e do outro lado do keyframe
- (void)hold:(Grab)g {
    double inf;
    if (g.out) [self outOf:g.key inf:inf vel:g.vel0]; else [self inOf:g.key inf:inf vel:g.vel0];
    if (g.out ? g.key > 0 : g.key < (int)data.keys.size() - 1) {
        if (g.out) [self inOf:g.key inf:inf vel:g.other0]; else [self outOf:g.key inf:inf vel:g.other0];
    }
    grab = g;
}
// as duas alças do trecho no meio, uma sobre a outra: o lado para onde ele puxa diz qual é
- (void)sideOf:(NSPoint)p {
    const double dx = p.x - grab.start.x;
    const int twin = grab.key + (grab.out ? 1 : -1);
    if (!grab.speed || (grab.out ? dx <= 0 : dx >= 0) || ![self shows:twin out:!grab.out]) return;
    const NSPoint a = [self handlePoint:grab.key out:grab.out speed:true], b = [self handlePoint:twin out:!grab.out speed:true];
    if (hypot(a.x - b.x, a.y - b.y) >= 3) return;
    Grab other = grab;
    other.key = twin;
    other.out = !grab.out;
    [self hold:other];
    focus = twin;
}

- (void)mouseDragged:(NSEvent*)e {
    const NSPoint p = [self local:e];
    if (boxing) {
        boxTo = p;
        self.needsDisplay = YES;
        return;
    }
    if (grab.key < 0) return;
    if (!grab.moved) {
        if (hypot(p.x - grab.start.x, p.y - grab.start.y) < 1.5) return;
        [self sideOf:p];
        grab.moved = true;
    }
    const int i = grab.key;
    const NSEventModifierFlags mods = e.modifierFlags;
    const bool lock = mods & NSEventModifierFlagShift;                                  // trava a velocidade
    const bool snapping = snap && !(mods & (NSEventModifierFlagCommand | NSEventModifierFlagControl));
    grab.linked = join && !(mods & NSEventModifierFlagOption);                          // Option: só este lado
    grab.locked = lock;
    const bool out = grab.out;
    const double other_t = data.keys[out ? i + 1 : i - 1].t, other_v = data.keys[out ? i + 1 : i - 1].v;
    const double dt = std::fabs(other_t - data.keys[i].t), dir = out ? 1 : -1;
    const double reach = [self reach:grab.speed];
    double inf = std::min(1.0, std::max(0.01, dir * ([self T:p.x] - data.keys[i].t) / (dt * reach)));
    if (snapping && std::fabs([self X:data.keys[i].t + dir * reach * dt / 3] - p.x) < 5) inf = 1.0 / 3;
    double vel;
    if (lock) {
        vel = grab.vel0;
        if (data.bounded && vel > 0) inf = std::min(inf, std::max(0.01, std::fabs(other_v - data.keys[i].v) / (vel * dt)));
    } else if (grab.speed) {
        vel = [self S:p.y];
        if (snapping && std::fabs([self SY:0] - p.y) < 6) vel = 0;
    } else {
        double v = [self V:p.y];
        if (snapping && std::fabs([self Y:data.keys[i].v] - p.y) < 6) v = data.keys[i].v;
        else if (snapping && std::fabs([self Y:other_v] - p.y) < 6) v = other_v;
        vel = dir * (v - data.keys[i].v) / (inf * dt);
    }
    vel = [self limit:vel key:i out:out inf:inf];
    [self toBezier:i];
    Knot& k = data.keys[i];
    const int n = (int)data.keys.size();
    if (out) { k.ov = vel; k.oi = inf; if (i > 0) k.iv = grab.linked && !lock ? vel : grab.other0; }
    else { k.iv = vel; k.ii = inf; if (i < n - 1) k.ov = grab.linked && !lock ? vel : grab.other0; }
    data.note.clear();
    self.needsDisplay = YES;
}

- (void)mouseUp:(NSEvent*)e {
    if (boxing) {
        boxing = false;
        [self endBox];
        self.needsDisplay = YES;
        return;
    }
    const int i = grab.key;
    if (i < 0) return;
    const Grab done = grab;
    grab = Grab{};
    self.needsDisplay = YES;
    if (!done.moved) return;                        // só clicou na alça: nada a gravar
    const Knot k = data.keys[i];
    const double ratio = done.locked ? NAN : [self ratioOf:done.out ? k.ov : k.iv key:i out:done.out];
    [self write:{Change{i, !done.out || done.linked, done.out || done.linked, k.iv, k.ii, k.ov, k.oi}}
           tail:[self tailFor:{i} out:done.out linked:done.linked && !done.locked inf:done.out ? k.oi : k.ii ratio:ratio]];
}

// caixa pequena é um clique (escolhe o trecho); grande escolhe os keyframes dentro dela
- (void)endBox {
    const int n = (int)data.keys.size();
    if (n < 2) return;
    data.note.clear();
    const NSRect r = [self boxRect];
    if (r.size.width < 4 && r.size.height < 4) {
        int s = 0;
        while (s < n - 2 && [self T:boxFrom.x] >= data.keys[s + 1].t) s++;
        manual = s;
        focus = -1;
        picked.clear();
        if (!also.empty()) picked = {s, s + 1};     // com outras propriedades junto, o trecho são as duas pontas
        return;
    }
    if (!boxAdds) picked.clear();
    auto inside = [&](NSPoint p, NSRect graph) { return NSPointInRect(p, NSInsetRect(r, -1, -1)) && NSPointInRect(p, graph); };
    for (int i = 0; i < n; i++) {
        bool hit = inside([self valueKey:i], valueBox);
        for (int side = 0; side < 2 && !hit; side++)
            if (!NSIsEmptyRect(speedBox) && [self hasSpeedKey:i out:side == 1]) hit = inside([self speedKey:i out:side == 1], speedBox);
        if (hit) picked.insert(i);
    }
    manual = focus = -1;
}

- (void)mouseMoved:(NSEvent*)e {
    const NSPoint p = [self local:e];
    std::string hint;
    if (menuOpen) {
        for (const Item& row : menuRows)
            if (NSPointInRect(p, row.rect)) hint = row.label;
    } else {
        for (const Item& it : items)
            if (NSPointInRect(p, it.rect)) { if (it.field < 0) hint = it.hint; break; }
    }
    if (hint != hover) { hover = hint; self.needsDisplay = YES; }
}
- (void)mouseExited:(NSEvent*)e { hover.clear(); self.needsDisplay = YES; }

// rolar: zoom no tempo em volta do cursor; rolar de lado: andar
- (void)scrollWheel:(NSEvent*)e {
    if (![self hasCurve]) return;
    const double span = data.keys.back().t - data.keys.front().t;
    if (std::fabs(e.scrollingDeltaX) > std::fabs(e.scrollingDeltaY)) {
        const double move = -e.scrollingDeltaX / [self across] * (t1 - t0);
        t0 += move;
        t1 += move;
    } else {
        const double at = [self T:[self local:e].x];
        double factor = std::exp(-e.scrollingDeltaY * (e.hasPreciseScrollingDeltas ? 0.01 : 0.1));
        const double width = std::min(span * 4, std::max(4 / data.fps, (t1 - t0) * factor));
        factor = width / (t1 - t0);
        t0 = at - (at - t0) * factor;
        t1 = t0 + width;
    }
    zoomed = true;
    self.needsDisplay = YES;
}
@end

@interface VEPanel : NSPanel
@end
@implementation VEPanel
- (BOOL)canBecomeKeyWindow { return NO; }
- (BOOL)canBecomeMainWindow { return NO; }
@end

namespace {

VEPanel* panel = nil;
VEGraphView* view = nil;
NSTimer* timer = nil;
std::string where = "fechado";

// Área de keyframes do Effect Controls em coordenadas de tela.
bool locate(NSWindow** owner, NSRect* rect) {
    if (!kf::api().ok) return false;
    for (NSWindow* w in NSApp.windows) {
        if (!w.visible || w == panel || !w.contentView) continue;
        NSRect r;
        int budget = 6000;
        if (!kf::search(w.contentView, r, budget) || NSWidth(r) < 150 || NSHeight(r) < 150) continue;
        *owner = w;
        *rect = r;
        return true;
    }
    return false;
}

void close() {
    [timer invalidate];
    timer = nil;
    [view reset];
    if (panel) {
        [panel.parentWindow removeChildWindow:panel];
        [panel orderOut:nil];
    }
    where = "fechado";
}

void place() {
    bool alive;
    {
        std::lock_guard<std::mutex> lock(gate);
        alive = CFAbsoluteTimeGetCurrent() - lastContact < 4;
    }
    if (!alive) { close(); return; }          // o painel fechou ou travou: o gráfico some
    lang::refresh();
    [view adopt];
    NSWindow* owner = nil;
    NSRect rect;
    const CFAbsoluteTime start = CFAbsoluteTimeGetCurrent();
    const bool found = locate(&owner, &rect);
    const double ms = (CFAbsoluteTimeGetCurrent() - start) * 1000;
    if (!found) {
        [view reset];
        [panel.parentWindow removeChildWindow:panel];
        [panel orderOut:nil];
        where = "Effect Controls nao esta visivel";
        return;
    }
    [panel setFrame:rect display:NO];
    if (panel.parentWindow != owner) {
        [panel.parentWindow removeChildWindow:panel];
        [owner addChildWindow:panel ordered:NSWindowAbove];
    }
    view.needsDisplay = YES;
    char s[200];
    snprintf(s, sizeof s, "visivel %.0f,%.0f %.0fx%.0f localizar=%.1fms keys=%zu escolhidos=%zu digitando=%d", rect.origin.x, rect.origin.y,
             rect.size.width, rect.size.height, ms, view->data.keys.size(), view->picked.size(), view->editing);
    where = s;
}

void open() {
    if (!panel) {
        panel = [[VEPanel alloc] initWithContentRect:NSMakeRect(0, 0, 300, 300)
                                             styleMask:NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel
                                               backing:NSBackingStoreBuffered
                                                 defer:NO];
        panel.releasedWhenClosed = NO;
        panel.hidesOnDeactivate = NO;
        panel.hasShadow = NO;
        panel.acceptsMouseMovedEvents = YES;
        view = [[VEGraphView alloc] initWithFrame:NSMakeRect(0, 0, 300, 300)];
        view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        panel.contentView = view;
    }
    if (!timer) {
        timer = [NSTimer timerWithTimeInterval:0.3 repeats:YES block:^(NSTimer*) { place(); }];
        [NSRunLoop.mainRunLoop addTimer:timer forMode:NSRunLoopCommonModes];
    }
    place();
}

bool parse(const char* text, Model& m) {
    std::istringstream all(text);
    std::string line;
    while (std::getline(all, line)) {
        if (line.size() < 2) continue;
        const std::string v = line.substr(2);
        std::istringstream in(v);
        switch (line[0]) {
            case 'n': {
                std::string name;
                while (std::getline(in, name, '\t')) m.names.push_back(name);
                break;
            }
            case 'a': m.active = atoi(v.c_str()); break;
            case 'i': m.id = v; break;
            case 'm': m.message = v; break;
            case 'q': m.note = v; break;
            case 'd': m.unit = v; break;
            case 'b': m.bounded = atoi(v.c_str()) != 0; break;
            case 'z': m.filled = atoi(v.c_str()) != 0; break;
            case 'g': {
                int value = 1, speed = 1;
                in >> value >> speed;
                m.showValue = value != 0;
                m.showSpeed = speed != 0 || !m.showValue;
                break;
            }
            case 'f': in >> m.fps >> m.offset; break;
            case 'u': in >> m.playhead; break;
            case 'k': {
                Knot k;
                if (!(in >> k.t >> k.v >> k.mode >> k.iv >> k.ii >> k.ov >> k.oi)) return false;
                if (!m.keys.empty() && k.t <= m.keys.back().t) return false;
                m.keys.push_back(k);
                break;
            }
            case 's': {
                Saved s{};
                if (in >> s.index >> s.c[0] >> s.c[1] >> s.c[2] >> s.c[3]) {
                    std::getline(in >> std::ws, s.name);
                    m.saved.push_back(s);
                }
                break;
            }
        }
    }
    return true;
}

}  // namespace

// Mostra ou atualiza o gráfico.
ES_API long ovShow(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    Model m;
    if (!parse(argv[0].data.string, m)) return kESErrBadArgumentList;
    if (nativeAction) return retString(out, "nativo");      // o modo nativo já desenha o gráfico
    {
        std::lock_guard<std::mutex> lock(gate);
        incoming = m;
        revision++;
        lastContact = CFAbsoluteTimeGetCurrent();
    }
    dispatch_async(dispatch_get_main_queue(), ^{ open(); });
    return retString(out, "ok");
}

// Devolve o que o usuário fez no gráfico desde a última chamada.
ES_API long ovPoll(TaggedData*, long, TaggedData* out) {
    std::lock_guard<std::mutex> lock(gate);
    lastContact = CFAbsoluteTimeGetCurrent();
    std::string r = events;
    events.clear();
    return retString(out, r);
}

ES_API long ovHide(TaggedData*, long, TaggedData* out) {
    {
        std::lock_guard<std::mutex> lock(gate);
        events.clear();
    }
    dispatch_async(dispatch_get_main_queue(), ^{ close(); });
    return retString(out, "ok");
}

// onde o gráfico está (para os testes)
ES_API long ovWhere(TaggedData*, long, TaggedData* out) {
    __block std::string r = "a thread principal nao respondeu";
    if ([NSThread isMainThread]) return retString(out, where);
    dispatch_semaphore_t done = dispatch_semaphore_create(0);
    dispatch_async(dispatch_get_main_queue(), ^{ r = where + (panel ? " janela=" + std::to_string(panel.windowNumber) : ""); dispatch_semaphore_signal(done); });
    dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC));
    return retString(out, r);
}

namespace ovl {

static std::string lastModel;

void native(std::function<void(const std::string&)> action) { nativeAction = action; }

void update(const std::string& model) {
    if (model == lastModel) return;
    Model m;
    if (!parse(model.c_str(), m)) return;
    lastModel = model;
    {
        std::lock_guard<std::mutex> lock(gate);
        incoming = m;
        revision++;
    }
    view.needsDisplay = YES;
}

// a próxima update vale mesmo que seja igual (o desenho já mudou por conta própria)
void forget() { lastModel.clear(); }

void place(NSWindow* owner, NSRect area, bool follow, double t0, double t1) {
    if (!panel) {
        panel = [[VEPanel alloc] initWithContentRect:area styleMask:NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel
                                             backing:NSBackingStoreBuffered defer:NO];
        panel.releasedWhenClosed = NO;
        panel.hidesOnDeactivate = NO;
        panel.hasShadow = NO;
        panel.acceptsMouseMovedEvents = YES;
        view = [[VEGraphView alloc] initWithFrame:NSMakeRect(0, 0, area.size.width, area.size.height)];
        view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        panel.contentView = view;
        lastModel.clear();
    }
    bool redraw = view->follow != follow || view->f0 != t0 || view->f1 != t1;
    view->follow = follow;
    view->f0 = t0;
    view->f1 = t1;
    [view adopt];
    if (!NSEqualRects(panel.frame, area)) { [panel setFrame:area display:NO]; redraw = true; }
    if (panel.parentWindow != owner) {
        [panel.parentWindow removeChildWindow:panel];
        [owner addChildWindow:panel ordered:NSWindowAbove];
        redraw = true;
    }
    if (redraw) view.needsDisplay = YES;
}

void hide() {
    if (!panel) return;
    [view reset];
    [panel.parentWindow removeChildWindow:panel];
    [panel orderOut:nil];
}

std::set<int> picked() { return view ? view->picked : std::set<int>(); }

void pick(const std::set<int>& keys) {
    if (!view) return;
    view->picked = keys;
    view->also.clear();
    view->manual = view->focus = -1;
    view.needsDisplay = YES;
}

bool follow(const std::string& id, const std::set<int>& keys, const std::set<int>& also) {
    if (!view || view->shownId != id || view->grab.key >= 0 || view->boxing || view->editing >= 0) return false;
    if (view->picked == keys && view->also == also) return true;
    if (view->picked != keys) view->manual = view->focus = -1;
    view->picked = keys;
    view->also = also;
    view.needsDisplay = YES;
    return true;
}
std::set<int> also() { return view ? view->also : std::set<int>(); }

std::string status() {
    if (!panel || !panel.parentWindow) return "grafico escondido";
    char s[300];
    snprintf(s, sizeof s, "grafico %.0f,%.0f %.0fx%.0f janela=%ld keys=%zu escolhidos=%zu segue=%d t=%.4f..%.4f digitando=%d", panel.frame.origin.x,
             panel.frame.origin.y, panel.frame.size.width, panel.frame.size.height, static_cast<long>(panel.windowNumber),
             view->data.keys.size(), view->picked.size(), view->follow && !view->zoomed, view->t0, view->t1, view->editing);
    const Model& m = view->data;
    std::ostringstream out;
    out << s << " aba=" << m.active;
    for (int i : view->also) out << " +" << i;
    for (const std::string& name : m.names) out << " [" << name << "]";
    out << " unidade=" << m.unit;
    for (const Knot& k : m.keys) out << " (" << k.v << ' ' << k.mode << " e=" << k.iv << '/' << k.ii << " s=" << k.ov << '/' << k.oi << ')';
    return out.str();
}

// para os testes: clica um botão do gráfico pelo nome da ação ("easy", "linear", "tab 1"...)
bool press(const std::string& action) {
    if (!view) return false;
    for (const Item& it : view->items)
        if (it.action == action && it.enabled) {
            const NSPoint p = [view convertPoint:NSMakePoint(NSMidX(it.rect), NSMidY(it.rect)) toView:nil];
            NSEvent* e = [NSEvent mouseEventWithType:NSEventTypeLeftMouseDown location:p modifierFlags:0 timestamp:0
                                        windowNumber:panel.windowNumber context:nil eventNumber:0 clickCount:1 pressure:1];
            [view mouseDown:e];
            return true;
        }
    return false;
}

}  // namespace ovl
