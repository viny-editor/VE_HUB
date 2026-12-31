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
#include "shapes.h"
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
std::vector<std::string> followed;  // seleção do Effect Controls que o gráfico já acompanhou
bool tabClicked = false;
long told = 0;                      // de quantas propriedades o último aviso falou
// curvas prontas que passam do começo ou do fim (as mesmas do gráfico e do botão direito)
const double kBeyond[3][4] = {{0.34, 1.56, 0.64, 1}, {0.36, 0, 0.66, -0.56}, {0.68, -0.6, 0.32, 1.6}};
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

// quantos iguais vêm antes (dois Gaussian Blur no mesmo clip)
int turnOf(const pr::Scene& s, size_t i) {
    int turn = 0;
    for (size_t j = 0; j < i; j++) turn += s.params[j].effect == s.params[i].effect && s.params[j].name == s.params[i].name;
    return turn;
}
std::string keyOf(const pr::Scene& s, size_t i) {
    const int turn = turnOf(s, i);
    return s.params[i].effect + "/" + s.params[i].name + (turn ? "#" + std::to_string(turn) : "");
}

int activeOf(const pr::Scene& s) {
    for (size_t i = 0; i < s.params.size(); i++)
        if (keyOf(s, i) == activeKey) return static_cast<int>(i);
    return std::max(0, std::min(activeIndex, static_cast<int>(s.params.size()) - 1));
}

std::vector<std::pair<int, int>> sectionsOf(const pr::Param& p);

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
        const int turn = turnOf(s, i);
        std::string name = !twice ? s.params[i].name : s.params[i].effect + (turn ? " " + std::to_string(turn + 1) : "") + " › " + s.params[i].name;
        std::replace(name.begin(), name.end(), '\t', ' ');
        std::replace(name.begin(), name.end(), '\n', ' ');
        out << (i ? "\t" : "") << name;
    }
    const Units u = unitsOf(p, s.width, s.height);
    shown = Shown{idOf(p), {}, u.sIn, u.sOut};
    out << "\na " << active << "\ni " << shown.id << '\n';
    out << "f " << s.fps << ' ' << p.offset / pr::kTPS << "\nu " << (s.cursor - p.offset) / pr::kTPS << '\n';
    out << "b " << (p.point ? 1 : 0) << '\n';
    if (sectionsOf(p).size() + 1 < p.keys.size()) out << "z 1\n";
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

std::vector<int> selectedOf(const pr::Param& p) {
    std::vector<int> out;
    for (size_t i = 0; i < p.keys.size(); i++)
        if (std::find(p.selected.begin(), p.selected.end(), p.keys[i].t) != p.selected.end()) out.push_back(static_cast<int>(i));
    return out;
}

// ---------- um lado de um keyframe (velocidades na unidade do gráfico) ----------
struct Sides { bool in = false, out = false; double iv = 0, ii = 0, ov = 0, oi = 0; };
struct Side { double inf, vel; };

double slopeOf(const Units& u, int s) { return (u.v[s + 1] - u.v[s]) / (u.t[s + 1] - u.t[s]); }
bool hasSide(const pr::Param& p, int k, bool out) {
    if (out ? k >= static_cast<int>(p.keys.size()) - 1 : k <= 0) return false;
    return p.keys[k].mode != 4 && (out || p.keys[k - 1].mode != 4);
}
Side sideNow(const pr::Param& p, const Units& u, int k, bool out) {
    const pr::Key& key = p.keys[k];
    if (key.mode != 5) return {1.0 / 6, slopeOf(u, out ? k : k - 1)};
    return out ? Side{key.oi, key.ov * u.sOut[k]} : Side{key.ii, key.iv * u.sIn[k]};
}

// as mudanças no formato do writer
// `straight`: lados da Posição em que o caminho fica reto ("in", "out" ou "both")
std::string planOf(const pr::Param& p, const Units& u, std::map<int, Sides>& changes, const std::map<int, std::string>& straight = {}) {
    const int n = static_cast<int>(p.keys.size());
    std::ostringstream plan;
    plan.precision(12);
    for (auto& pair : changes) {
        const int k = pair.first;
        Sides& x = pair.second;
        // Ao virar bezier, o Premiere deixaria o lado não pedido em "auto" e o movimento dele
        // mudaria: esse lado é gravado como estava (reta, influência 1/6).
        const int mode = p.keys[k].mode;
        if (mode != 5) {
            if (!x.in && k > 0) {
                x.in = true;
                x.iv = slopeOf(u, k - 1);
                x.ii = mode == 4 ? 0.001 : 1.0 / 6;
            }
            if (!x.out && k < n - 1) {
                x.out = true;
                x.ov = slopeOf(u, k);
                x.oi = 1.0 / 6;
            }
        }
        plan << "U " << p.keys[k].t << " - - ";
        if (x.in) plan << x.ii << ' ' << x.iv / u.sIn[k]; else plan << "- -";
        plan << ' ';
        if (x.out) plan << x.oi << ' ' << x.ov / u.sOut[k]; else plan << "- -";
        if (straight.count(k)) plan << ' ' << straight.at(k);
        plan << '\n';
    }
    return plan.str();
}

// ---------- curvas com keyframes no meio (Quicar, Elástico e, na Posição, as que passam do ponto) ----------
// as que o próprio VE_HUB cria: os keyframes do meio delas são reconhecidos pelo tempo e pelo valor
std::vector<shapes::Curve> readyCurves(bool point) {
    std::vector<shapes::Curve> list{shapes::bounce(), shapes::elastic()};
    if (!point) return list;
    for (const auto& c : kBeyond) list.push_back(shapes::single(c));
    for (NSDictionary* saved in savedCurves()) {
        double c[4];
        if (bezierOf(saved, c) && shapes::beyond(c)) list.push_back(shapes::single(c));
    }
    for (shapes::Curve& c : list) c = shapes::turns(c);
    return list;
}
int64_t tickAt(const pr::Param& p, int a, int b, double x) { return p.keys[a].t + llround(x * (p.keys[b].t - p.keys[a].t)); }

// trechos do usuário: pares (a, b) sem os keyframes que uma curva pronta criou no meio
std::vector<std::pair<int, int>> sectionsOf(const pr::Param& p) {
    const int n = static_cast<int>(p.keys.size());
    const std::vector<shapes::Curve> ready = n > 2 ? readyCurves(p.point) : std::vector<shapes::Curve>();
    std::vector<std::pair<int, int>> out;
    for (int a = 0; a < n - 1;) {
        int b = a + 1;
        for (const shapes::Curve& c : ready) {
            const int end = a + static_cast<int>(c.size()) - 1;
            if (end <= b || end >= n) continue;
            const pr::Key &from = p.keys[a], &to = p.keys[end];
            const double dx = to.x - from.x, dy = to.y - from.y, slack = 0.002 * std::hypot(dx, dy) + 1e-6;
            bool same = true;
            for (int i = 1; same && a + i < end; i++) {
                const pr::Key& k = p.keys[a + i];
                same = std::llabs(k.t - tickAt(p, a, end, c[i].x)) < pr::kTPS * 1e-5 &&
                       std::hypot(k.x - from.x - dx * c[i].y, p.point ? k.y - from.y - dy * c[i].y : 0) <= slack;
            }
            if (same) b = end;
        }
        out.push_back({a, b});
        a = b;
    }
    return out;
}
// os trechos de que ele escolheu as duas pontas (ou algum keyframe do meio); sem nenhum, o de cada keyframe
std::vector<std::pair<int, int>> chosenSections(const pr::Param& p, const std::vector<int>& keys) {
    const std::vector<std::pair<int, int>> all = sectionsOf(p);
    auto has = [&](int k) { return std::find(keys.begin(), keys.end(), k) != keys.end(); };
    std::vector<std::pair<int, int>> out;
    for (const auto& s : all) {
        bool in = has(s.first) && has(s.second);
        for (int k = s.first + 1; k < s.second; k++) in = in || has(k);
        if (in) out.push_back(s);
    }
    if (!out.empty()) return out;
    for (const auto& s : all)
        if (has(s.first) || (s == all.back() && has(s.second))) out.push_back(s);
    return out;
}
constexpr double kShortest = 0.08;              // num trecho de até 2 quadros não cabe keyframe no meio

std::string shapePlan(const pr::Param& p, const std::vector<int>& keys, const shapes::Curve& shape, int width, int height) {
    const Units u = unitsOf(p, width, height);
    const shapes::Curve c = p.point ? shapes::turns(shape) : shape;
    std::map<int, Sides> ends;
    std::map<int, std::string> straight;
    std::ostringstream plan;
    plan.precision(17);
    for (const auto& section : chosenSections(p, keys)) {
        const int a = section.first, b = section.second;
        const pr::Key &from = p.keys[a], &to = p.keys[b];
        const int64_t length = to.t - from.t;
        const bool middle = c.size() > 2;
        if (middle && length < kShortest * pr::kTPS) continue;
        const double dx = to.x - from.x, dy = to.y - from.y;
        // com keyframes no meio (novos ou que vão sair) o caminho da Posição é reto
        const bool flat = p.point && (middle || b > a + 1);
        const double whole = !p.point ? dx : std::hypot(dx, dy) * (flat ? 1 : from.ratio);
        std::set<int64_t> stay;
        for (size_t i = 0; i + 1 < c.size(); i++) {
            const shapes::Point &A = c[i], &B = c[i + 1];
            const double h = B.x - A.x, seconds = (tickAt(p, a, b, B.x) - tickAt(p, a, b, A.x)) / pr::kTPS;
            const double way = p.point && B.y < A.y ? -whole : whole;       // na Posição a velocidade é a do caminho
            const double oi = std::min(1.0, std::max(0.001, (A.ox - A.x) / h)), ii = std::min(1.0, std::max(0.001, (B.x - B.ix) / h));
            const double ov = (A.oy - A.y) * way / (oi * seconds), iv = (B.y - B.iy) * way / (ii * seconds);
            if (i == 0) { Sides& s = ends[a]; s.out = true; s.oi = oi; s.ov = ov * u.sOut[a]; }
            else plan << ' ' << oi << ' ' << ov << '\n';                    // termina a linha do keyframe do meio
            if (i + 2 == c.size()) { Sides& s = ends[b]; s.in = true; s.ii = ii; s.iv = iv * u.sIn[b]; continue; }
            const int64_t t = tickAt(p, a, b, B.x);
            bool there = false;
            for (int k = a + 1; k < b; k++) there = there || p.keys[k].t == t;
            stay.insert(t);
            plan << (there ? "U " : "A ") << t;
            if (!there) plan << ' ' << from.t;
            plan << ' ' << from.x + dx * B.y << ' ';
            if (p.point) plan << from.y + dy * B.y; else plan << '-';
            plan << ' ' << ii << ' ' << iv;
        }
        for (int k = a + 1; k < b; k++)
            if (!stay.count(p.keys[k].t)) plan << "R " << p.keys[k].t << '\n';
        if (flat) {
            straight[a] = straight.count(a) ? "both" : "out";
            straight[b] = "in";
        }
    }
    return plan.str() + planOf(p, u, ends, straight);
}

// ---------- as outras propriedades escolhidas acompanham a do gráfico ----------
// o keyframe de `q` que corresponde ao `k` de `p`: com a mesma quantidade, o da mesma vez; senão o do
// trecho que mais coincide no tempo com o da alça e, no empate, o mais perto. -1 quando nenhum tem esse lado.
int partner(const pr::Param& p, const pr::Param& q, int k, bool out, bool anySide = false) {
    const std::vector<int> a = selectedOf(p), b = selectedOf(q);
    const auto at = std::find(a.begin(), a.end(), k);
    auto fits = [&](int j) { return anySide || hasSide(q, j, out); };
    if (at != a.end() && a.size() == b.size() && fits(b[at - a.begin()])) return b[at - a.begin()];
    if (at == a.end() && p.keys.size() == q.keys.size() && fits(k)) return k;
    auto when = [](const pr::Param& x, int j) { return x.keys[j].t + x.offset; };
    auto shared = [&](int j) -> int64_t {
        if (anySide || !hasSide(p, k, out)) return 0;
        const int a = out ? k : k - 1, b = out ? j : j - 1;
        return std::max<int64_t>(0, std::min(when(p, a + 1), when(q, b + 1)) - std::max(when(p, a), when(q, b)));
    };
    auto nearest = [&](const std::vector<int>& from) {
        int best = -1;
        int64_t common = 0, gap = 0;
        for (int j : from) {
            if (!fits(j)) continue;
            const int64_t c = shared(j), d = std::llabs(when(q, j) - when(p, k));
            if (best < 0 || c > common || (c == common && d < gap)) { best = j; common = c; gap = d; }
        }
        return best;
    };
    const int chosen = at != a.end() ? nearest(b) : -1;
    if (chosen >= 0) return chosen;
    std::vector<int> all;
    for (int j = 0; j < static_cast<int>(q.keys.size()); j++) all.push_back(j);
    return nearest(all);
}

// alça puxada ou número digitado: influência e velocidade (em proporção à média do trecho); NAN mantém
struct Pull { bool out, linked; double inf, ratio; };
std::string pullPlan(const pr::Param& q, const std::vector<int>& keys, const Pull& pull, int width, int height) {
    const Units u = unitsOf(q, width, height);
    std::map<int, Sides> changes;
    for (int k : keys) {
        if (!hasSide(q, k, pull.out)) continue;
        double vel = 0;
        auto put = [&](bool out, bool first) {
            const int s = out ? k : k - 1;
            const Side now = sideNow(q, u, k, out);
            const double inf = first && !std::isnan(pull.inf) ? pull.inf : now.inf;
            if (first) vel = std::isnan(pull.ratio) ? now.vel : pull.ratio * slopeOf(u, s);
            double v = vel;                     // na Posição o progresso não volta nem passa
            if (q.point) v = std::min(std::max(0.0, v), std::fabs(slopeOf(u, s)) / inf);
            Sides& x = changes[k];
            if (out) { x.out = true; x.ov = v; x.oi = inf; } else { x.in = true; x.iv = v; x.ii = inf; }
        };
        put(pull.out, true);
        if (pull.linked && hasSide(q, k, !pull.out)) put(!pull.out, false);
    }
    return planOf(q, u, changes);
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
    if (mode == "bounce") return shapePlan(p, keys, shapes::bounce(), width, height);
    if (mode == "elastic") return shapePlan(p, keys, shapes::elastic(), width, height);
    const Units u = unitsOf(p, width, height);
    std::map<int, Sides> changes;
    constexpr double third = 1.0 / 3;
    if (mode == "curve") {
        // por cima de um Quicar, a curva fica no lugar dele; na Posição, passar do ponto pede keyframes no meio
        bool middle = p.point && shapes::beyond(c);
        for (const auto& s : chosenSections(p, keys)) middle = middle || s.second > s.first + 1;
        if (middle) {
            shapes::Curve one = shapes::single(c);
            if (p.point && !shapes::beyond(c)) {
                one[0].oy = std::min(1.0, std::max(0.0, one[0].oy));
                one[1].iy = std::min(1.0, std::max(0.0, one[1].iy));
            }
            const std::string plan = shapePlan(p, keys, one, width, height);
            if (!plan.empty()) return plan;
        }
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
            a.out = true; a.ov = dv * y1 / (oi * dt); a.oi = oi;
            Sides& b = changes[s + 1];
            b.in = true; b.iv = dv * (1 - y2) / (ii * dt); b.ii = ii;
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
    return planOf(p, u, changes);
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
    std::vector<std::pair<const pr::Param*, std::string>> others;
    while (in >> word) {
        if (word == "&") {                      // as outras propriedades escolhidas, no mesmo desfazer
            std::string side, inf, ratio;
            int linked = 0;
            if (!(in >> side >> linked >> inf >> ratio)) return;
            const Pull pull{side == "o", linked != 0, inf == "-" ? NAN : atof(inf.c_str()), ratio == "-" ? NAN : atof(ratio.c_str())};
            std::vector<int> pulled;
            for (int k; in >> k;)
                if (k >= 0 && k < static_cast<int>(p->keys.size())) pulled.push_back(k);
            for (const pr::Param& q : s.params) {
                if (&q == p || selectedOf(q).empty()) continue;
                std::set<int> pairs;
                for (int k : pulled) pairs.insert(partner(*p, q, k, pull.out));
                pairs.erase(-1);
                const std::string more = pullPlan(q, std::vector<int>(pairs.begin(), pairs.end()), pull, s.width, s.height);
                if (!more.empty()) others.push_back({&q, more});
            }
            break;
        }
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
    if (plan.str().empty()) return;
    others.insert(others.begin(), {p, plan.str()});
    report(apply(others));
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
        const bool same = keys == selectedOf(*p);
        if (!ovl::also().empty())               // as outras propriedades escolhidas no Effect Controls
            for (const pr::Param& q : s.params) {
                std::vector<int> more = selectedOf(q);
                if (&q == p || more.empty()) continue;
                if (!same) {                    // escolheu outros keyframes no gráfico: valem os correspondentes
                    std::set<int> pairs;
                    for (int k : keys) pairs.insert(partner(*p, q, k, true, true));
                    more.assign(pairs.begin(), pairs.end());
                }
                jobs.push_back({&q, planFor(q, more, mode, c, s.width, s.height)});
            }
    } else {
        for (const pr::Param& p : s.params) {
            const std::vector<int> keys = selectedOf(p);
            if (!keys.empty()) jobs.push_back({&p, planFor(p, keys, mode, c, s.width, s.height)});
        }
    }
    if (jobs.empty()) return false;
    jobs.erase(std::remove_if(jobs.begin(), jobs.end(), [](const auto& j) { return j.second.empty(); }), jobs.end());
    if (!jobs.empty()) report(apply(jobs));
    else if (mode == "bounce" || mode == "elastic") say(tr("Trecho curto demais para essa curva.", "This section is too short for that curve."));
    ovl::forget();
    return true;
}

// ---------- o gráfico segue a seleção do Effect Controls ----------
// uma linha por propriedade: qual é e que keyframes estão escolhidos (vazia quando nenhum)
std::vector<std::string> marksOf(const pr::Scene& s) {
    std::vector<std::string> marks;
    for (size_t i = 0; i < s.params.size(); i++) {
        std::ostringstream m;
        const std::vector<int> keys = selectedOf(s.params[i]);
        if (!keys.empty()) m << keyOf(s, i) << ' ' << idOf(s.params[i]);
        for (int k : keys) m << ' ' << k;
        marks.push_back(m.str());
    }
    return marks;
}
// a propriedade a mostrar: a que acabou de ganhar keyframe escolhido; no empate, a que já aparece
int chosenOf(const std::vector<std::string>& marks, int current) {
    int fresh = -1, first = -1;
    for (int i = 0; i < static_cast<int>(marks.size()); i++) {
        if (marks[i].empty()) continue;
        if (first < 0) first = i;
        if (std::find(followed.begin(), followed.end(), marks[i]) != followed.end()) continue;
        if (i == current) return i;
        if (fresh < 0) fresh = i;
    }
    if (fresh >= 0) return fresh;
    return first < 0 || (current < static_cast<int>(marks.size()) && !marks[current].empty()) ? current : first;
}

void draw(const pr::Scene& s) {
    const std::vector<std::string> marks = marksOf(s);
    const bool news = marks != followed || tabClicked;
    if (news && !tabClicked && !s.params.empty()) {
        activeIndex = chosenOf(marks, activeOf(s));
        activeKey = keyOf(s, activeIndex);
        const long many = std::count_if(marks.begin(), marks.end(), [](const std::string& m) { return !m.empty(); });
        if (many > 1 && many != told) say(tr("Vale para as ", "Applies to the ") + std::to_string(many) + tr(" propriedades selecionadas.", " selected properties."));
        else if (!many && s.flat) say(tr("Esse keyframe não tem curva para suavizar.", "That keyframe has no curve to ease."));
        told = many;
    }
    ovl::update(model(s));
    const int active = s.params.empty() ? 0 : activeOf(s);
    const int64_t offset = s.params.empty() ? 0 : s.params[active].offset;
    const double t0 = (s.zoomIn - offset) / pr::kTPS;
    ovl::place(s.owner, s.area, !s.params.empty(), t0, t0 + s.secondsPerPixel * s.area.size.width);
    if (!news) return;
    if (s.params.empty()) {
        followed = marks;
        tabClicked = false;
        return;
    }
    const std::vector<int> keys = selectedOf(s.params[active]);
    std::set<int> also;
    for (int i = 0; i < static_cast<int>(marks.size()); i++)
        if (i != active && !marks[i].empty()) also.insert(i);
    // sem nada escolhido no Effect Controls, fica o que ele escolheu no próprio gráfico
    const std::set<int> pick = keys.empty() ? ovl::picked() : std::set<int>(keys.begin(), keys.end());
    if (!ovl::follow(shown.id, pick, keys.empty() ? std::set<int>() : also)) return;       // arrastando: tenta na próxima volta
    followed = marks;
    tabClicked = false;
}

// ---------- ações do gráfico ----------
void tick();

void setGraph(bool on) {
    graphOn = on;
    followed.clear();                           // ao abrir, já mostra o que está escolhido no Effect Controls
    told = 0;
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
            if (i == activeOf(s) && !ovl::also().empty()) return ovl::pick(ovl::picked());     // solta as outras
            activeIndex = i;
            activeKey = keyOf(s, i);
            tabClicked = true;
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
    } else if (verb == "e") {                   // botão ou curva com várias propriedades escolhidas
        std::string mode;
        in >> mode;
        double c[4] = {0, 0, 1, 1};
        if (mode == "curve") in >> c[0] >> c[1] >> c[2] >> c[3];
        if (!easeSelected(mode, c)) say(tr("A seleção mudou: nada foi gravado.", "The selection changed: nothing was written."));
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
    draw(s);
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
    addItem(curves, @(tr("Quicar", "Bounce")), "bounce", @"", 0);
    addItem(curves, @(tr("Elástico", "Elastic")), "elastic", @"", 0);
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
