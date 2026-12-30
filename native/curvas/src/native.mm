// Gráfico 100% nativo: botão ao lado do funil do Effect Controls, gráfico sobre os keyframes,
// F9 / Shift+F9 / Cmd+Shift+F9 e curvas no botão direito. Os dados vêm de premiere.h e a gravação
// de writer.h, sem ExtendScript no caminho. O Hub só liga (natStart) e pode abrir e fechar.
#import <Cocoa/Cocoa.h>
#import <objc/runtime.h>
#include <sys/stat.h>
#include <algorithm>
#include <cmath>
#include <sstream>
#include <string>
#include <vector>
#include "es.h"
#include "lang.h"
#include "overlay.h"
#include "premiere.h"
#include "writer.h"

@interface VEButtonView : NSView {
  @public
    bool on, hot;
}
@end
@interface VEButtonPanel : NSPanel
@end
@interface VEMenuTarget : NSObject
- (void)pick:(NSMenuItem*)item;
@end

namespace {

// o Motion, a régua e os keyframes mostrados no gráfico, para a ação voltar ao lugar certo
struct Shown {
    std::string id;
    std::vector<int64_t> ticks;
    std::vector<double> sIn, sOut;
};

bool started = false, graphOn = false, busy = false, force = false, shownEnglish = false;
NSTimer* timer = nil;
VEButtonPanel* buttonPanel = nil;
VEButtonView* buttonView = nil;
id keyMonitor = nil, menuBegin = nil, menuEnd = nil;
VEMenuTarget* menuTarget = nil;
NSMutableArray<NSMenuItem*>* menuAdded = nil;
NSMutableDictionary* prefs = nil;
timespec prefsStamp{0, 0};
bool prefsBroken = false;
NSRect area;                        // área de keyframes na última leitura
std::string activeKey, note, lastError, readError;
int activeIndex = 0;
CFAbsoluteTime noteUntil = 0;
double readMs = 0;
Shown shown;

// com o Better Premiere instalado, o F9 é dele (senão cada toque viraria dois desfazer)
bool better() { return objc_getClass("KZCurveButton") != nil; }

void say(const std::string& text) {
    note = text;
    noteUntil = CFAbsoluteTimeGetCurrent() + 3.5;
}

// ---------- curvas salvas e opções (o mesmo curves.json do Hub) ----------
NSString* prefsFile() { return [NSHomeDirectory() stringByAppendingPathComponent:@"Library/Application Support/VE_HUB/curves.json"]; }

void loadPrefs() {
    struct stat st;
    if (stat(prefsFile().fileSystemRepresentation, &st) != 0) {
        if (!prefs) prefs = [NSMutableDictionary dictionary];
        prefsBroken = false;
        return;
    }
    if (prefs && st.st_mtimespec.tv_sec == prefsStamp.tv_sec && st.st_mtimespec.tv_nsec == prefsStamp.tv_nsec) return;
    NSData* data = [NSData dataWithContentsOfFile:prefsFile()];
    id json = data ? [NSJSONSerialization JSONObjectWithData:data options:NSJSONReadingMutableContainers error:nil] : nil;
    prefsBroken = ![json isKindOfClass:NSDictionary.class];
    if (!prefsBroken) {
        prefs = json;
        prefsStamp = st.st_mtimespec;
    } else if (!prefs) {
        prefs = [NSMutableDictionary dictionary];
    }
}
NSMutableArray* savedCurves() {
    if (![prefs[@"saved"] isKindOfClass:NSMutableArray.class]) prefs[@"saved"] = [NSMutableArray array];
    return prefs[@"saved"];
}
bool storePrefs() {
    if (prefsBroken) {                          // arquivo que não deu para ler nunca é sobrescrito
        say(tr("Não consegui ler as curvas salvas: nada foi gravado.", "I could not read the saved curves: nothing was written."));
        return false;
    }
    NSData* data = [NSJSONSerialization dataWithJSONObject:prefs options:NSJSONWritingPrettyPrinted error:nil];
    [NSFileManager.defaultManager createDirectoryAtPath:prefsFile().stringByDeletingLastPathComponent
                            withIntermediateDirectories:YES attributes:nil error:nil];
    return data && [data writeToFile:prefsFile() atomically:YES];
}
bool option(NSString* name) { return ![prefs[name] isKindOfClass:NSNumber.class] || [prefs[name] boolValue]; }

// curva de dois pontos (a que cabe num ease do Premiere): os dois pontos de controle
bool bezierOf(NSDictionary* curve, double c[4]) {
    NSArray* q = [curve isKindOfClass:NSDictionary.class] ? curve[@"points"] : nil;
    if (![q isKindOfClass:NSArray.class] || q.count != 2) return false;
    NSString* keys[4] = {@"ox", @"oy", @"ix", @"iy"};
    for (int i = 0; i < 4; i++) {
        NSDictionary* p = q[i / 2];
        if (![p isKindOfClass:NSDictionary.class] || ![p[keys[i]] isKindOfClass:NSNumber.class]) return false;
        c[i] = [p[keys[i]] doubleValue];
    }
    return true;
}
std::string curveName(NSDictionary* curve) {
    NSString* n = [curve isKindOfClass:NSDictionary.class] ? curve[@"name"] : nil;
    if (![n isKindOfClass:NSString.class]) return "curva";
    std::string s = n.UTF8String;
    std::replace(s.begin(), s.end(), '\n', ' ');
    std::replace(s.begin(), s.end(), '\r', ' ');
    return s;
}

// ---------- unidades do gráfico ----------
// Posição: o gráfico mostra o quanto já andou pelo caminho (px na Posição, % nos outros pontos).
struct Units {
    std::string unit;
    std::vector<double> t, v, sIn, sOut;
};
Units unitsOf(const pr::Param& p, int width, int height) {
    Units u;
    const size_t n = p.keys.size();
    for (const pr::Key& k : p.keys) u.t.push_back(k.t / pr::kTPS);
    if (!p.point) {
        for (const pr::Key& k : p.keys) u.v.push_back(k.x);
        u.sIn.assign(n, 1);
        u.sOut.assign(n, 1);
        return u;
    }
    const bool px = p.name.find("Position") != std::string::npos || p.name.find("Posição") != std::string::npos;
    std::vector<double> ratio;
    u.v.push_back(0);
    for (size_t i = 0; i + 1 < n; i++) {
        const double dx = p.keys[i + 1].x - p.keys[i].x, dy = p.keys[i + 1].y - p.keys[i].y, chord = std::hypot(dx, dy);
        ratio.push_back(!px ? 100 : chord > 1e-9 ? std::hypot(dx * width, dy * height) / chord : width);
        u.v.push_back(u.v[i] + chord * p.keys[i].ratio * ratio[i]);
    }
    u.unit = px ? "px" : "%";
    for (size_t i = 0; i < n; i++) {
        u.sIn.push_back(ratio[i ? i - 1 : 0]);
        u.sOut.push_back(ratio[std::min(ratio.size() - 1, i)]);
    }
    return u;
}

std::string idOf(const pr::Param& p) {
    char s[120];
    snprintf(s, sizeof s, "%p %lld %lld %zu", p.item, (long long)p.offset, (long long)p.keys.front().t, p.keys.size());
    return s;
}

int activeOf(const pr::Scene& s) {
    for (size_t i = 0; i < s.params.size(); i++)
        if (s.params[i].effect + "/" + s.params[i].name == activeKey) return static_cast<int>(i);
    return std::max(0, std::min(activeIndex, static_cast<int>(s.params.size()) - 1));
}

// o mesmo texto que o painel mandava no ovShow
std::string model(const pr::Scene& s) {
    std::ostringstream out;
    out.precision(12);
    out << "g " << (option(@"graphValue") ? 1 : 0) << ' ' << (option(@"graphSpeed") ? 1 : 0) << '\n';
    if (s.params.empty()) {
        shown = Shown{};
        out << "i -\nm " << tr("Selecione um clip com 2 ou mais keyframes.", "Select a clip with 2 or more keyframes.") << '\n';
        return out.str();
    }
    const int active = activeOf(s);
    const pr::Param& p = s.params[active];
    out << "n ";
    for (size_t i = 0; i < s.params.size(); i++) {
        bool twice = false;
        for (size_t j = 0; j < s.params.size(); j++) twice = twice || (i != j && s.params[i].name == s.params[j].name);
        std::string name = twice ? s.params[i].effect + " › " + s.params[i].name : s.params[i].name;
        std::replace(name.begin(), name.end(), '\t', ' ');
        std::replace(name.begin(), name.end(), '\n', ' ');
        out << (i ? "\t" : "") << name;
    }
    const Units u = unitsOf(p, s.width, s.height);
    shown = Shown{idOf(p), {}, u.sIn, u.sOut};
    out << "\na " << active << "\ni " << shown.id << '\n';
    out << "f " << s.fps << ' ' << p.offset / pr::kTPS << "\nu " << (s.cursor - p.offset) / pr::kTPS << '\n';
    out << "b " << (p.point ? 1 : 0) << '\n';
    if (!u.unit.empty()) out << "d " << u.unit << '\n';
    if (!note.empty() && CFAbsoluteTimeGetCurrent() < noteUntil) out << "q " << note << '\n';
    for (size_t i = 0; i < p.keys.size(); i++) {
        const pr::Key& k = p.keys[i];
        shown.ticks.push_back(k.t);
        out << "k " << u.t[i] << ' ' << u.v[i] << ' ' << k.mode << ' ' << k.iv * u.sIn[i] << ' ' << k.ii << ' ' << k.ov * u.sOut[i] << ' ' << k.oi << '\n';
    }
    NSArray* saved = savedCurves();
    for (NSUInteger i = 0; i < saved.count; i++) {
        double c[4];
        if (bezierOf(saved[i], c)) out << "s " << i << ' ' << c[0] << ' ' << c[1] << ' ' << c[2] << ' ' << c[3] << ' ' << curveName(saved[i]) << '\n';
    }
    return out.str();
}

// ---------- gravação ----------
// um passo de desfazer para todos os planos. Os ponteiros de `jobs` têm que ser de uma leitura
// feita agora, na mesma volta da thread principal.
std::string apply(const std::vector<std::pair<const pr::Param*, std::string>>& jobs) {
    std::string r = writer::begin("Curva VE_HUB");
    if (r != "ok") return r;
    for (const auto& job : jobs) {
        r = writer::parse(job.second);
        if (r.empty()) {
            const void* param = job.first->param;
            const pr::GetKey get = pr::keyGetter(param);
            r = writer::run(pr::refOf(*job.first), [param, get](int64_t t) { return get(param, pr::TickTime{t}); });
        }
        if (r != "ok") {
            writer::cancel();
            return r;
        }
    }
    r = writer::commit();
    return r.rfind("ok", 0) == 0 ? "" : r;
}

void report(const std::string& error) {
    lastError = error;
    if (!error.empty()) say(tr("O Premiere recusou a gravação: ", "Premiere refused the change: ") + error);
}

// arrasto, botões e miniaturas do gráfico: "w k iv ii ov oi …", "L k …", "H k …"
void writeFromGraph(const std::string& verb, std::istringstream& in) {
    pr::Scene s;
    if (!pr::read(s, true).empty() || s.params.empty()) return say(tr("O Effect Controls mudou: nada foi gravado.", "Effect Controls changed: nothing was written."));
    const pr::Param* p = nullptr;
    for (const pr::Param& q : s.params)
        if (idOf(q) == shown.id) p = &q;
    if (!p || p->keys.size() != shown.ticks.size()) return say(tr("A seleção mudou: nada foi gravado.", "The selection changed: nothing was written."));
    for (size_t i = 0; i < shown.ticks.size(); i++)
        if (p->keys[i].t != shown.ticks[i]) return say(tr("Os keyframes mudaram: nada foi gravado.", "The keyframes changed: nothing was written."));
    std::ostringstream plan;
    plan.precision(12);
    std::string word;
    while (in >> word) {
        const size_t k = static_cast<size_t>(atoi(word.c_str()));
        if (k >= shown.ticks.size()) return;
        if (verb != "w") {
            plan << verb << ' ' << shown.ticks[k] << '\n';
            continue;
        }
        std::string iv, ii, ov, oi;
        if (!(in >> iv >> ii >> ov >> oi)) return;
        plan << "U " << shown.ticks[k] << " - - " << ii << ' ';
        if (iv == "-") plan << '-'; else plan << atof(iv.c_str()) / shown.sIn[k];
        plan << ' ' << oi << ' ';
        if (ov == "-") plan << '-'; else plan << atof(ov.c_str()) / shown.sOut[k];
        plan << '\n';
    }
    if (!plan.str().empty()) report(apply({{p, plan.str()}}));
}

std::vector<int> selectedOf(const pr::Param& p) {
    std::vector<int> out;
    for (size_t i = 0; i < p.keys.size(); i++)
        if (std::find(p.selected.begin(), p.selected.end(), p.keys[i].t) != p.selected.end()) out.push_back(static_cast<int>(i));
    return out;
}

// plano de "easy", "in", "out", "linear", "hold" ou de uma curva (c) nos keyframes dados
std::string planFor(const pr::Param& p, const std::vector<int>& keys, const std::string& mode, const double* c, int width, int height) {
    const int n = static_cast<int>(p.keys.size());
    std::ostringstream plan;
    plan.precision(12);
    if (mode == "linear" || mode == "hold") {
        for (int k : keys)
            if (mode == "linear") plan << "L " << p.keys[k].t << '\n';
            else if (k < n - 1) plan << "H " << p.keys[k].t << '\n';
        return plan.str();
    }
    const Units u = unitsOf(p, width, height);
    struct Sides { bool in = false, out = false; double iv = 0, ii = 0, ov = 0, oi = 0; };
    std::map<int, Sides> changes;
    constexpr double third = 1.0 / 3;
    if (mode == "curve") {
        // trechos com as duas pontas escolhidas; sem nenhum, o que começa em cada keyframe
        std::set<int> segments;
        for (int k : keys)
            if (std::find(keys.begin(), keys.end(), k + 1) != keys.end()) segments.insert(k);
        if (segments.empty())
            for (int k : keys) segments.insert(std::min(k, n - 2));
        for (int s : segments) {
            const double dt = u.t[s + 1] - u.t[s], dv = u.v[s + 1] - u.v[s];
            const double oi = std::min(1.0, std::max(0.001, c[0])), ii = std::min(1.0, std::max(0.001, 1 - c[2]));
            double y1 = c[1], y2 = c[3];
            if (p.point) { y1 = std::min(1.0, std::max(0.0, y1)); y2 = std::min(1.0, std::max(0.0, y2)); }
            Sides& a = changes[s];
            a.out = true; a.ov = dv * y1 / (oi * dt) / u.sOut[s]; a.oi = oi;
            Sides& b = changes[s + 1];
            b.in = true; b.iv = dv * (1 - y2) / (ii * dt) / u.sIn[s + 1]; b.ii = ii;
        }
    } else {
        for (int k : keys) {
            const bool out = mode != "in" && k < n - 1;
            const bool in = mode != "out" && k > 0 && !(!out && p.keys[k].mode == 4);
            if (!in && !out) continue;
            Sides& x = changes[k];
            x.in = in; x.out = out; x.ii = x.oi = third;
        }
    }
    for (auto& pair : changes) {
        const int k = pair.first;
        Sides& x = pair.second;
        // Ao virar bezier, o Premiere deixaria o lado não pedido em "auto" e o movimento dele
        // mudaria: esse lado é gravado como estava (reta, influência 1/6).
        const int mode_ = p.keys[k].mode;
        if (mode_ != 5) {
            if (!x.in && k > 0) {
                x.in = true;
                x.iv = (u.v[k] - u.v[k - 1]) / (u.t[k] - u.t[k - 1]) / u.sIn[k];
                x.ii = mode_ == 4 ? 0.001 : 1.0 / 6;
            }
            if (!x.out && k < n - 1) {
                x.out = true;
                x.ov = (u.v[k + 1] - u.v[k]) / (u.t[k + 1] - u.t[k]) / u.sOut[k];
                x.oi = 1.0 / 6;
            }
        }
        plan << "U " << p.keys[k].t << " - - ";
        if (x.in) plan << x.ii << ' ' << x.iv; else plan << "- -";
        plan << ' ';
        if (x.out) plan << x.oi << ' ' << x.ov; else plan << "- -";
        plan << '\n';
    }
    return plan.str();
}

// F9 e botão direito: nos keyframes escolhidos no gráfico ou no Effect Controls.
// Falso quando não há nenhum escolhido (a tecla segue para o Premiere).
bool easeSelected(const std::string& mode, const double* c = nullptr) {
    pr::Scene s;
    if (!pr::read(s, true).empty() || s.params.empty()) return false;
    std::vector<std::pair<const pr::Param*, std::string>> jobs;
    if (graphOn) {                              // o gráfico cobre os keyframes: vale o que está escolhido nele
        const std::set<int> drawn = ovl::picked();
        const pr::Param* p = nullptr;
        for (const pr::Param& q : s.params)
            if (idOf(q) == shown.id) p = &q;
        if (!p) return false;
        std::vector<int> keys;
        for (int k : drawn)
            if (k >= 0 && k < static_cast<int>(p->keys.size())) keys.push_back(k);
        if (keys.empty()) return false;
        jobs.push_back({p, planFor(*p, keys, mode, c, s.width, s.height)});
    } else {
        for (const pr::Param& p : s.params) {
            const std::vector<int> keys = selectedOf(p);
            if (!keys.empty()) jobs.push_back({&p, planFor(p, keys, mode, c, s.width, s.height)});
        }
    }
    if (jobs.empty()) return false;
    jobs.erase(std::remove_if(jobs.begin(), jobs.end(), [](const auto& j) { return j.second.empty(); }), jobs.end());
    if (!jobs.empty()) report(apply(jobs));
    ovl::forget();
    return true;
}

// ---------- ações do gráfico ----------
void tick();

void setGraph(bool on) {
    graphOn = on;
    if (!on) ovl::hide();
    buttonView->on = on;
    buttonView.needsDisplay = YES;
    ovl::forget();
    tick();
}

void keepCurve(const double c[4]) {
    loadPrefs();
    NSMutableArray* saved = savedCurves();
    NSString* name = [NSString stringWithFormat:@"%@ %lu", @(tr("Gráfico", "Graph")), static_cast<unsigned long>(saved.count + 1)];
    [saved addObject:@{@"name": name, @"points": @[@{@"x": @0, @"y": @0, @"ox": @(c[0]), @"oy": @(c[1])},
                                                   @{@"x": @1, @"y": @1, @"ix": @(c[2]), @"iy": @(c[3])}]}];
    if (storePrefs()) say(std::string(tr("Curva salva: ", "Curve saved: ")) + name.UTF8String);
}

void deleteCurve(int i) {
    loadPrefs();
    NSMutableArray* saved = savedCurves();
    if (i < 0 || i >= static_cast<int>(saved.count)) return;
    const std::string name = curveName(saved[i]);
    [saved removeObjectAtIndex:i];
    prefs[@"preset"] = @"";
    if (storePrefs()) say(tr("Curva apagada: ", "Curve deleted: ") + name);
}

void toggleShow(const std::string& which) {
    loadPrefs();
    NSString* name = which == "value" ? @"graphValue" : @"graphSpeed";
    NSString* other = which == "value" ? @"graphSpeed" : @"graphValue";
    const bool next = !option(name);
    prefs[name] = @(next);
    if (!next) prefs[other] = @YES;             // um dos dois gráficos sempre fica
    storePrefs();
}

// só os campos de uma curva válida; qualquer outra coisa no arquivo fica de fora
NSMutableDictionary* cleanCurve(id raw) {
    if (![raw isKindOfClass:NSDictionary.class]) return nil;
    NSString* name = raw[@"name"];
    NSArray* points = raw[@"points"];
    if (![name isKindOfClass:NSString.class] || ![points isKindOfClass:NSArray.class] || points.count < 2 || points.count > 60) return nil;
    NSMutableArray* clean = [NSMutableArray array];
    double before = -1;
    for (NSUInteger i = 0; i < points.count; i++) {
        NSDictionary* p = points[i];
        if (![p isKindOfClass:NSDictionary.class]) return nil;
        NSMutableArray* keys = [NSMutableArray arrayWithObjects:@"x", @"y", nil];
        if (i) [keys addObjectsFromArray:@[@"ix", @"iy"]];
        if (i + 1 < points.count) [keys addObjectsFromArray:@[@"ox", @"oy"]];
        NSMutableDictionary* q = [NSMutableDictionary dictionary];
        for (NSString* key in keys) {
            if (![p[key] isKindOfClass:NSNumber.class] || !std::isfinite([p[key] doubleValue])) return nil;
            q[key] = p[key];
        }
        const double x = [q[@"x"] doubleValue];
        if (i && x <= before) return nil;
        before = x;
        if ([p[@"smooth"] isKindOfClass:NSNumber.class] && [p[@"smooth"] boolValue]) q[@"smooth"] = @YES;
        [clean addObject:q];
    }
    if ([clean.firstObject[@"x"] doubleValue] != 0 || [clean.lastObject[@"x"] doubleValue] != 1) return nil;
    NSString* trimmed = [name stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (!trimmed.length) return nil;
    if (trimmed.length > 40) trimmed = [trimmed substringToIndex:40];
    return [NSMutableDictionary dictionaryWithDictionary:@{@"name": trimmed, @"points": clean}];
}
std::string shape(NSDictionary* curve) {
    std::ostringstream out;
    NSArray* points = curve[@"points"];
    if (![points isKindOfClass:NSArray.class]) return "";
    for (NSDictionary* p in points)
        for (NSString* key in @[@"x", @"y", @"ix", @"iy", @"ox", @"oy"]) {
            NSNumber* v = [p isKindOfClass:NSDictionary.class] ? p[key] : nil;
            if ([v isKindOfClass:NSNumber.class]) out << llround(v.doubleValue * 1e4);
            out << ',';
        }
    return out.str();
}

void exportTo(NSURL* url) {
    NSDictionary* data = @{@"app": @"VE_HUB", @"kind": @"curves", @"version": @1, @"curves": savedCurves()};
    const bool ok = [[NSJSONSerialization dataWithJSONObject:data options:NSJSONWritingPrettyPrinted error:nil] writeToURL:url atomically:YES];
    say(ok ? std::to_string(savedCurves().count) + tr(" curva(s) exportada(s).", " curve(s) exported.") : tr("Não consegui salvar o arquivo.", "I could not save the file."));
}

void exportCurves() {
    loadPrefs();
    if (!savedCurves().count) return say(tr("Nenhuma curva salva para exportar.", "No saved curves to export."));
    NSSavePanel* save = [NSSavePanel savePanel];
    save.title = @(tr("Exportar curvas", "Export curves"));
    save.nameFieldStringValue = @"curvas.vecurves";
    save.directoryURL = [NSURL fileURLWithPath:[NSHomeDirectory() stringByAppendingPathComponent:@"Desktop"]];
    busy = true;
    ovl::hide();                                // a janela do gráfico não fica por cima da de salvar
    [save beginWithCompletionHandler:^(NSModalResponse r) {
        busy = false;
        if (r != NSModalResponseOK || !save.URL) return;
        NSURL* url = [save.URL.pathExtension.lowercaseString isEqualToString:@"vecurves"] ? save.URL : [save.URL URLByAppendingPathExtension:@"vecurves"];
        exportTo(url);
    }];
}

// só acrescenta: nada do que já está salvo é trocado
void importFrom(NSURL* url) {
    NSData* data = [NSData dataWithContentsOfURL:url];
    id json = data && data.length < 2000000 ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
    if (![json isKindOfClass:NSDictionary.class] || ![json[@"kind"] isEqual:@"curves"] || ![json[@"curves"] isKindOfClass:NSArray.class])
        return say(tr("Esse arquivo não é de curvas do VE_HUB.", "That is not a VE_HUB curves file."));
    loadPrefs();
    NSMutableArray* saved = savedCurves();
    std::set<std::string> have;
    NSMutableSet* names = [NSMutableSet set];
    for (NSDictionary* c in saved) {
        have.insert(shape(c));
        [names addObject:@(curveName(c).c_str())];
    }
    int added = 0, repeated = 0, bad = 0;
    for (id raw in (NSArray*)json[@"curves"]) {
        NSMutableDictionary* c = cleanCurve(raw);
        if (!c) { bad++; continue; }
        if (!have.insert(shape(c)).second) { repeated++; continue; }
        NSString* name = c[@"name"];
        for (int n = 2; [names containsObject:name]; n++) name = [NSString stringWithFormat:@"%@ %d", c[@"name"], n];
        c[@"name"] = name;
        [names addObject:name];
        [saved addObject:c];
        added++;
    }
    if (added && !storePrefs()) return;
    say(std::to_string(added) + tr(" curva(s) importada(s)", " curve(s) imported") + (repeated ? ", " + std::to_string(repeated) + tr(" já existia(m)", " already there") : "") +
        (bad ? ", " + std::to_string(bad) + tr(" inválida(s)", " invalid") : "") + ".");
}
void importCurves() {
    NSOpenPanel* open = [NSOpenPanel openPanel];
    open.title = @(tr("Importar curvas", "Import curves"));
    open.directoryURL = [NSURL fileURLWithPath:[NSHomeDirectory() stringByAppendingPathComponent:@"Desktop"]];
    busy = true;
    ovl::hide();
    [open beginWithCompletionHandler:^(NSModalResponse r) {
        busy = false;
        if (r == NSModalResponseOK && open.URL) importFrom(open.URL);
        ovl::forget();
    }];
}

void act(const std::string& action) {
    std::istringstream in(action);
    std::string verb;
    in >> verb;
    if (verb == "x") return setGraph(false);
    if (verb == "tab") {
        pr::Scene s;
        int i = 0;
        in >> i;
        if (pr::read(s, true).empty() && i >= 0 && i < static_cast<int>(s.params.size())) {
            activeIndex = i;
            activeKey = s.params[i].effect + "/" + s.params[i].name;
        }
    } else if (verb == "save") {
        double c[4];
        if (in >> c[0] >> c[1] >> c[2] >> c[3]) keepCurve(c);
    } else if (verb == "export" || verb == "import") {
        std::string file;                       // só os testes mandam o caminho
        std::getline(in >> std::ws, file);
        if (file.empty()) {
            if (verb == "export") exportCurves(); else importCurves();
        } else {
            loadPrefs();
            NSURL* url = [NSURL fileURLWithPath:@(file.c_str())];
            if (verb == "export") exportTo(url); else importFrom(url);
        }
    } else if (verb == "del") {
        int i = -1;
        in >> i;
        deleteCurve(i);
    } else if (verb == "show") {
        std::string which;
        in >> which;
        toggleShow(which);
    } else if (verb == "w" || verb == "L" || verb == "H") {
        writeFromGraph(verb, in);
    }
    ovl::forget();
    tick();
}

// ---------- botão e gráfico sobre o Effect Controls ----------
void placeButton(const pr::Scene& s) {
    // barra de baixo, à esquerda do funil (e do botão do Better Premiere, se houver)
    const double step = 31, side = 22;
    NSRect r;
    if (NSIsEmptyRect(s.anchor)) r = NSMakeRect(NSMaxX(s.area) - side, NSMinY(s.area) - side, side, side);
    else r = NSMakeRect(NSMidX(s.anchor) - step * (better() ? 3 : 2) - side / 2, NSMidY(s.anchor) - side / 2, side, side);
    if (!NSEqualRects(buttonPanel.frame, r)) [buttonPanel setFrame:r display:YES];
    if (buttonPanel.parentWindow != s.owner) {
        [buttonPanel.parentWindow removeChildWindow:buttonPanel];
        [s.owner addChildWindow:buttonPanel ordered:NSWindowAbove];
    }
}

void hideAll() {
    ovl::hide();
    [buttonPanel.parentWindow removeChildWindow:buttonPanel];
    [buttonPanel orderOut:nil];
}

void tick() {
    if (!started || busy) return;
    lang::refresh();
    if (shownEnglish != lang::english()) {      // trocaram PT | EN no Hub (quem releu pode ter sido a marcação do monitor)
        shownEnglish = lang::english();
        note.clear();
        ovl::forget();
        buttonView.toolTip = @(tr("Curvas VE_HUB", "VE_HUB curves"));
    }
    pr::Scene s;
    const CFAbsoluteTime before = CFAbsoluteTimeGetCurrent();
    const std::string error = pr::read(s, graphOn);
    readMs = (CFAbsoluteTimeGetCurrent() - before) * 1000;
    readError = error;
    if (!error.empty()) {
        area = NSZeroRect;
        return hideAll();
    }
    area = s.area;
    placeButton(s);
    if (!graphOn) return;
    loadPrefs();
    ovl::update(model(s));
    const int64_t offset = s.params.empty() ? 0 : s.params[activeOf(s)].offset;
    const double t0 = (s.zoomIn - offset) / pr::kTPS;
    ovl::place(s.owner, s.area, !s.params.empty(), t0, t0 + s.secondsPerPixel * s.area.size.width);
}

// ---------- botão direito ----------
void addItem(NSMenu* menu, NSString* title, const std::string& action, NSString* key, NSEventModifierFlags flags) {
    NSMenuItem* item = [[NSMenuItem alloc] initWithTitle:title action:@selector(pick:) keyEquivalent:key];
    item.keyEquivalentModifierMask = flags;
    item.target = menuTarget;
    item.representedObject = @(action.c_str());
    [menu addItem:item];
}

void removeItems() {
    for (NSMenuItem* item in menuAdded) [item.menu removeItem:item];
    [menuAdded removeAllObjects];
}

void extendMenu(NSMenu* menu) {
    if (!started || menu.supermenu || menu == NSApp.mainMenu) return;
    if (NSIsEmptyRect(area) || !NSPointInRect(NSEvent.mouseLocation, area)) return;
    pr::Scene s;
    if (!pr::read(s, true).empty()) return;
    bool any = false;
    for (const pr::Param& p : s.params) any = any || !selectedOf(p).empty();
    if (!any) return;
    removeItems();
    loadPrefs();
    NSMenu* curves = [[NSMenu alloc] initWithTitle:@(tr("Curvas VE_HUB", "VE_HUB curves"))];
    const bool keys = !better() || force;       // o atalho só aparece quando é nosso
    const unichar f9 = NSF9FunctionKey;
    NSString* k = keys ? [NSString stringWithCharacters:&f9 length:1] : @"";
    addItem(curves, @"Easy ease", "easy", k, 0);
    addItem(curves, @"Ease in", "in", k, keys ? NSEventModifierFlagShift : 0);
    addItem(curves, @"Ease out", "out", k, keys ? NSEventModifierFlagShift | NSEventModifierFlagCommand : 0);
    addItem(curves, @"Linear", "linear", @"", 0);
    addItem(curves, @"Hold", "hold", @"", 0);
    [curves addItem:NSMenuItem.separatorItem];
    const struct { const char* name; double c[4]; } ready[] = {
        {"Sine", {0.37, 0, 0.63, 1}}, {"Quad", {0.45, 0, 0.55, 1}}, {"Cubic", {0.65, 0, 0.35, 1}}, {"Expo", {0.87, 0, 0.13, 1}},
        {tr("Ease out forte", "Strong ease out"), {0.16, 1, 0.3, 1}}, {tr("Ease in forte", "Strong ease in"), {0.7, 0, 0.84, 0}}, {tr("Passa no fim", "Overshoot"), {0.34, 1.56, 0.64, 1}},
        {tr("Recua no começo", "Anticipate"), {0.36, 0, 0.66, -0.56}}, {tr("Recua e passa", "Anticipate and overshoot"), {0.68, -0.6, 0.32, 1.6}},
    };
    auto curve = [](const double* c) {
        std::ostringstream o;
        o << "curve " << c[0] << ' ' << c[1] << ' ' << c[2] << ' ' << c[3];
        return o.str();
    };
    for (const auto& r : ready) addItem(curves, @(r.name), curve(r.c), @"", 0);
    bool first = true;
    for (NSDictionary* saved in savedCurves()) {
        double c[4];
        if (!bezierOf(saved, c)) continue;
        if (first) [curves addItem:NSMenuItem.separatorItem];
        first = false;
        addItem(curves, @(curveName(saved).c_str()), curve(c), @"", 0);
    }
    NSMenuItem* line = NSMenuItem.separatorItem;
    NSMenuItem* top = [[NSMenuItem alloc] initWithTitle:@(tr("Curvas VE_HUB", "VE_HUB curves")) action:nil keyEquivalent:@""];
    top.submenu = curves;
    [menu addItem:line];
    [menu addItem:top];
    [menuAdded addObject:line];
    [menuAdded addObject:top];
}

void menuPick(const std::string& action) {
    std::istringstream in(action);
    std::string mode;
    in >> mode;
    double c[4] = {0, 0, 1, 1};
    if (mode == "curve") in >> c[0] >> c[1] >> c[2] >> c[3];
    easeSelected(mode, c);
    tick();
}

void start() {
    if (started) return;
    started = true;
    menuTarget = [VEMenuTarget new];
    menuAdded = [NSMutableArray array];
    lang::refresh();
    shownEnglish = lang::english();
    loadPrefs();

    buttonPanel = [[VEButtonPanel alloc] initWithContentRect:NSMakeRect(0, 0, 22, 22)
                                                   styleMask:NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel
                                                     backing:NSBackingStoreBuffered
                                                       defer:NO];
    buttonPanel.releasedWhenClosed = NO;
    buttonPanel.hidesOnDeactivate = NO;
    buttonPanel.hasShadow = NO;
    buttonPanel.opaque = NO;
    buttonPanel.backgroundColor = NSColor.clearColor;
    buttonPanel.acceptsMouseMovedEvents = YES;
    buttonView = [[VEButtonView alloc] initWithFrame:NSMakeRect(0, 0, 22, 22)];
    buttonView.toolTip = @(tr("Curvas VE_HUB", "VE_HUB curves"));
    [buttonView addTrackingArea:[[NSTrackingArea alloc] initWithRect:NSZeroRect
                                                             options:NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways | NSTrackingInVisibleRect
                                                               owner:buttonView
                                                            userInfo:nil]];
    buttonPanel.contentView = buttonView;

    ovl::native([](const std::string& a) { if (started) act(a); });

    keyMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^NSEvent*(NSEvent* e) {
        if (e.keyCode != 101 || busy || NSApp.modalWindow || (better() && !force)) return e;      // 101: F9
        const NSEventModifierFlags m = e.modifierFlags & (NSEventModifierFlagShift | NSEventModifierFlagCommand |
                                                          NSEventModifierFlagOption | NSEventModifierFlagControl);
        const char* mode = m == 0 ? "easy" : m == NSEventModifierFlagShift ? "in"
                         : m == (NSEventModifierFlagShift | NSEventModifierFlagCommand) ? "out" : nullptr;
        return mode && easeSelected(mode) ? nil : e;
    }];
    NSNotificationCenter* center = NSNotificationCenter.defaultCenter;
    menuBegin = [center addObserverForName:NSMenuDidBeginTrackingNotification object:nil queue:nil usingBlock:^(NSNotification* n) { extendMenu(n.object); }];
    menuEnd = [center addObserverForName:NSMenuDidEndTrackingNotification object:nil queue:nil usingBlock:^(NSNotification* n) {
        if (!((NSMenu*)n.object).supermenu) dispatch_async(dispatch_get_main_queue(), ^{ removeItems(); });   // depois da ação do item
    }];

    timer = [NSTimer timerWithTimeInterval:0.1 repeats:YES block:^(NSTimer*) { tick(); }];
    [NSRunLoop.mainRunLoop addTimer:timer forMode:NSRunLoopCommonModes];
}

// desfaz tudo o que start() ligou (o Hub usa quando volta para o gráfico antigo)
void stop() {
    if (!started) return;
    graphOn = false;
    hideAll();
    started = false;
    [timer invalidate];
    timer = nil;
    [NSEvent removeMonitor:keyMonitor];
    keyMonitor = nil;
    [NSNotificationCenter.defaultCenter removeObserver:menuBegin];
    [NSNotificationCenter.defaultCenter removeObserver:menuEnd];
    menuBegin = menuEnd = nil;
    removeItems();
    ovl::native(nullptr);
    buttonPanel.contentView = nil;
    buttonPanel = nil;
    buttonView = nil;
}

// roda na thread principal e espera a resposta
std::string onMain(std::string (^work)()) {
    if (NSThread.isMainThread) return work();
    __block std::string r = "a thread principal nao respondeu";
    dispatch_semaphore_t done = dispatch_semaphore_create(0);
    dispatch_async(dispatch_get_main_queue(), ^{ r = work(); dispatch_semaphore_signal(done); });
    dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC));
    return r;
}

std::string status() {
    char s[400];
    snprintf(s, sizeof s, "ligado=%d grafico=%d better=%d leitura=%.1fms area=%.0f,%.0f %.0fx%.0f botao=%.0f,%.0f falha=%s ultimo=%s | ", started, graphOn,
             better(), readMs, area.origin.x, area.origin.y, area.size.width, area.size.height,
             buttonPanel.parentWindow ? buttonPanel.frame.origin.x : -1.0, buttonPanel.parentWindow ? buttonPanel.frame.origin.y : -1.0,
             readError.c_str(), lastError.c_str());
    return s + ovl::status();
}

std::string argument(TaggedData* argv, long argc) { return argc == 1 && argv[0].type == kTypeString ? argv[0].data.string : ""; }

}  // namespace

@implementation VEButtonView
- (BOOL)acceptsFirstMouse:(NSEvent*)e { return YES; }
- (void)mouseDown:(NSEvent*)e { setGraph(!graphOn); }
- (void)mouseEntered:(NSEvent*)e { hot = true; self.needsDisplay = YES; }
- (void)mouseExited:(NSEvent*)e { hot = false; self.needsDisplay = YES; }
- (void)drawRect:(NSRect)dirty {
    // o fundo quase invisível faz a janela inteira receber o clique
    [[NSColor colorWithSRGBRed:1 green:1 blue:1 alpha:hot ? 0.12 : 0.01] setFill];
    [[NSBezierPath bezierPathWithRoundedRect:self.bounds xRadius:4 yRadius:4] fill];
    NSColor* color = on ? [NSColor colorWithSRGBRed:0.31 green:0.65 blue:0.94 alpha:1]
                        : [NSColor colorWithSRGBRed:0.78 green:0.78 blue:0.78 alpha:1];
    NSBezierPath* curve = [NSBezierPath bezierPath];
    [curve moveToPoint:NSMakePoint(5, 6)];
    [curve curveToPoint:NSMakePoint(17, 16) controlPoint1:NSMakePoint(13, 6) controlPoint2:NSMakePoint(9, 16)];
    curve.lineWidth = 1.6;
    [color setStroke];
    [curve stroke];
    [color setFill];
    NSRectFill(NSMakeRect(3, 4, 4, 4));
    NSRectFill(NSMakeRect(15, 14, 4, 4));
}
@end

@implementation VEButtonPanel
- (BOOL)canBecomeKeyWindow { return NO; }
- (BOOL)canBecomeMainWindow { return NO; }
@end

@implementation VEMenuTarget
- (void)pick:(NSMenuItem*)item {
    NSString* action = item.representedObject;
    if (action) menuPick(action.UTF8String);
}
@end

// ---------- ExtendScript (o Hub e os testes) ----------
// as posições que o modo direto lê foram medidas no 27.0: nas outras versões fica o gráfico antigo
static bool testedVersion() {
    NSString* v = [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
    return [v hasPrefix:@"27.0"];
}
ES_API long natStart(TaggedData*, long, TaggedData* out) {
    if (!testedVersion() || !pr::api().ok) return retString(out, "esta versao do Premiere nao e suportada");
    return retString(out, onMain(^{ start(); return std::string("ok"); }));
}
ES_API long natStop(TaggedData*, long, TaggedData* out) { return retString(out, onMain(^{ stop(); return std::string("ok"); })); }
// "1" abre o gráfico, "0" fecha, "" só diz como está
ES_API long natGraph(TaggedData* argv, long argc, TaggedData* out) {
    const std::string want = argument(argv, argc);
    return retString(out, onMain(^{
        if (!started) return std::string("desligado");
        if (want == "1" || want == "0") setGraph(want == "1");
        return std::string(graphOn ? "1" : "0");
    }));
}
ES_API long natStatus(TaggedData*, long, TaggedData* out) { return retString(out, onMain(^{ return status(); })); }
// testes: uma ação do gráfico que não é botão ("del 3", "show speed", "import /caminho")
ES_API long natAct(TaggedData* argv, long argc, TaggedData* out) {
    const std::string action = argument(argv, argc);
    return retString(out, onMain(^{ if (started) act(action); return std::string(note); }));
}
// testes: "efeito/parâmetro:keyframes" de tudo o que o gráfico enxerga
ES_API long natParams(TaggedData*, long, TaggedData* out) {
    return retString(out, onMain(^{
        pr::Scene s;
        std::string r = pr::read(s, true);
        for (const pr::Param& p : s.params) r += "[" + p.effect + "/" + p.name + ":" + std::to_string(p.keys.size()) + "]";
        return r + " " + std::to_string(s.width) + "x" + std::to_string(s.height) + " fps=" + std::to_string(s.fps);
    }));
}
// testes: clica um botão do gráfico ("easy", "linear", "tab 1"…)
ES_API long natPress(TaggedData* argv, long argc, TaggedData* out) {
    const std::string action = argument(argv, argc);
    return retString(out, onMain(^{ return std::string(ovl::press(action) ? "ok" : "sem esse botao"); }));
}
// testes: o caminho do F9 e do botão direito ("easy", "in", "out", "linear", "hold", "curve a b c d")
ES_API long natEase(TaggedData* argv, long argc, TaggedData* out) {
    const std::string action = argument(argv, argc);
    return retString(out, onMain(^{
        std::istringstream in(action);
        std::string mode;
        in >> mode;
        double c[4] = {0, 0, 1, 1};
        if (mode == "curve") in >> c[0] >> c[1] >> c[2] >> c[3];
        lastError.clear();
        const bool did = started && easeSelected(mode, c);
        return std::string(!did ? "nenhum keyframe escolhido" : lastError.empty() ? "ok" : lastError);
    }));
}
// testes: escolhe keyframes no gráfico ("0 1")
ES_API long natPick(TaggedData* argv, long argc, TaggedData* out) {
    const std::string want = argument(argv, argc);
    return retString(out, onMain(^{
        std::istringstream in(want);
        std::set<int> keys;
        for (int k; in >> k;) keys.insert(k);
        ovl::pick(keys);
        return std::string("ok");
    }));
}
// testes: liga o F9 e o atalho do menu mesmo com o Better Premiere instalado
ES_API long natForce(TaggedData* argv, long argc, TaggedData* out) {
    const std::string want = argument(argv, argc);
    return retString(out, onMain(^{ force = want == "1"; return std::string(force ? "1" : "0"); }));
}
