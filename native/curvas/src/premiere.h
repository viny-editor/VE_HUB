// Lê o Effect Controls direto do Premiere, sem ExtendScript: parâmetros animados do clip,
// keyframes, seleção, régua e botões. Todo ponteiro é conferido pelo nome RTTI do objeto antes
// de ser usado; se algo não bater (outra versão do Premiere), a leitura para e diz onde parou.
// Posições dos campos medidas no Premiere 27.0.1.
#pragma once
#import <Cocoa/Cocoa.h>
#include <map>
#include <set>
#include <string>
#include <vector>
#include "keyframes.h"
#include "symbols.h"
#include "writer.h"

namespace pr {

constexpr double kTPS = 254016000000.0;

// ---------- leitura com cuidado ----------
// Cada leitura segura é uma chamada ao sistema: o texto vem em blocos e o nome de cada classe
// é lido uma vez só (guardado pelo endereço da tabela virtual, que não muda).
inline std::string readName(const void* address) {
    std::string name;
    const char* at = static_cast<const char*>(address);
    while (name.size() < 256) {
        char block[64];
        if (kf::peek(at, block)) {
            for (char c : block) {
                if (!c) return name;
                if (c < 32 || c > 126) return "";
                name += c;
            }
            at += sizeof block;
            continue;
        }
        char c = 0;                             // fim de uma página: byte a byte
        if (!kf::peek(at++, c)) return "";
        if (!c) return name;
        if (c < 32 || c > 126) return "";
        name += c;
    }
    return "";
}
inline const std::string& typeNameOf(const void* obj) {
    static std::map<const void*, std::string> names;
    static const std::string none;
    if (!obj || (reinterpret_cast<uintptr_t>(obj) & 7)) return none;
    const void* vt = nullptr;
    if (!kf::peek(obj, vt) || !vt || (reinterpret_cast<uintptr_t>(vt) & 7)) return none;
    const auto found = names.find(vt);
    if (found != names.end()) return found->second;
    const void* ti = nullptr;
    uintptr_t text = 0;
    if (!kf::peek(static_cast<const void* const*>(vt) - 1, ti) || !ti) return none;
    if (!kf::peek(static_cast<const char*>(ti) + 8, text)) return none;
    const std::string name = readName(reinterpret_cast<const void*>(text & ~(1ULL << 63)));
    if (name.size() < 3) return none;           // não é um objeto: não guarda
    return names[vt] = name;
}
inline bool is(const void* obj, const char* part) { return typeNameOf(obj).find(part) != std::string::npos; }
inline bool derives(const void* obj, const char* base) {
    const void* vt = nullptr;
    const kf::TypeInfo* ti = nullptr;
    if (!obj || !kf::peek(obj, vt) || !vt || !kf::peek(static_cast<const void* const*>(vt) - 1, ti) || !ti) return false;
    return kf::findBase(const_cast<void*>(obj), ti, base) != nullptr;
}
// ponteiro guardado em obj+offset, só se o objeto apontado for do tipo esperado
inline const void* member(const void* obj, size_t offset, const char* type) {
    const void* p = nullptr;
    if (!obj || !kf::peek(static_cast<const char*>(obj) + offset, p) || !is(p, type)) return nullptr;
    return p;
}

// Textos devolvidos pelo Premiere (std::basic_string com o alocador dele): o nome de um parâmetro
// vem em UTF-16, o de um efeito em UTF-8. Quem devolve é liberado pelo destrutor do próprio Premiere.
struct Raw { uint64_t w[3]; };          // parâmetro (UTF-16)
struct Raw8 { uint64_t w[3]; };         // efeito (UTF-8)
inline std::string text(const Raw& r) {
    const auto* b = reinterpret_cast<const unsigned char*>(&r);
    const bool far = b[23] & 0x80;
    const unichar* c = far ? reinterpret_cast<const unichar*>(r.w[0]) : reinterpret_cast<const unichar*>(b);
    const size_t n = far ? r.w[1] : b[23] & 0x7f;
    if (!c || n > 200 || (!far && n > 11)) return "";
    NSString* t = [NSString stringWithCharacters:c length:n];
    return t ? t.UTF8String : "";
}
inline std::string text(const Raw8& r) {
    const auto* b = reinterpret_cast<const unsigned char*>(&r);
    const bool far = b[23] & 0x80;
    const char* c = far ? reinterpret_cast<const char*>(r.w[0]) : reinterpret_cast<const char*>(b);
    const size_t n = far ? r.w[1] : b[23] & 0x7f;
    if (!c || n > 200 || (!far && n > 23)) return "";
    return std::string(c, n);
}

struct TickTime { int64_t ticks; };
struct FrameRate { int64_t ticksPerFrame; };

struct Api {
    void* (*effectItems)(const void*) = nullptr;
    int64_t (*zoomIn)(const void*) = nullptr;
    int64_t (*cursor)(const void*) = nullptr;
    double (*timePerPixel)(const void*) = nullptr;
    FrameRate (*frameRate)(const void*) = nullptr;
    int64_t (*toSequence)(const void*, TickTime) = nullptr;
    Raw8 (*componentName)(const void*) = nullptr;
    void (*freeText)(Raw*) = nullptr;
    void (*freeText8)(Raw8*) = nullptr;
    kf::Rect4 (*frameRect)(const void*) = nullptr;
    kf::Rect4 (*toGlobal)(const void*, const kf::Rect4&) = nullptr;
    bool ok = false;
};
inline const Api& api() {
    static const Api once = [] {
        Api a;
        const MainImage img = mainImage();
        std::string missing;
        writer::get(img, a.effectItems, "__ZNK21HandlerEffectControls22EffectControlsListView14GetEffectItemsEv", missing);
        writer::get(img, a.zoomIn, "__ZNK3UIF14TimeBarControl9GetZoomInEv", missing);
        writer::get(img, a.cursor, "__ZNK3UIF14TimeBarControl7GetTimeEv", missing);
        writer::get(img, a.timePerPixel, "__ZNK3UIF14TimeBarControl15GetTimePerPixelEv", missing);
        writer::get(img, a.frameRate, "__ZNK3UIF14TimeBarControl12GetFrameRateEv", missing);
        writer::get(img, a.toSequence, "__ZNK3HSL16ParameterControl22ClipTimeToSequenceTimeEN13dvamediatypes8TickTimeE", missing);
        writer::get(img, a.componentName, "__ZNK2MZ9Component14GetDisplayNameEv", missing);
        writer::get(img, a.freeText, "__ZNSt3__112basic_stringItNS_11char_traitsItEEN7dvacore9allocator12STLAllocatorItEEED1Ev", missing);
        writer::get(img, a.freeText8, "__ZNSt3__112basic_stringIhNS_11char_traitsIhEEN7dvacore9allocator12STLAllocatorIhEEED1Ev", missing);
        writer::get(img, a.frameRect, "__ZNK2BE8Sequence17GetVideoFrameRectEv", missing);
        writer::get(img, a.toGlobal, "__ZNK5dvaui2ui7UI_Node16UI_LocalToGlobalERKN7dvacore4geom5RectTIiEE", missing);
        a.ok = missing.empty() && kf::api().ok;
        return a;
    }();
    return once;
}

// ---------- achar a área de keyframes ----------
inline void* viewIn(void* node, int depth, int& budget) {
    if (!node || budget-- <= 0 || depth > 14) return nullptr;
    const kf::Api& a = kf::api();
    void* top = kf::mostDerived(node);
    const kf::TypeInfo* type = kf::dynamicType(top);
    if (void* impl = kf::findBase(top, type, "N3UIF11SubViewImplE")) {
        char name[80] = "";
        if (void* view = kf::subViewOf(impl, name)) {
            if (strcmp(name, "N21HandlerEffectControls26EffectControlsKeyframeViewE") == 0) return a.visible(view) ? view : nullptr;
            if (strstr(name, "EffectControlsListView")) return nullptr;
        }
    }
    if (void* box = kf::findBase(top, type, "N5dvaui2ui12UI_ContainerE")) {
        void** it = a.childBegin(box);
        void** end = a.childEnd(box);
        const unsigned long n = a.childSize(box);
        if (n < 4096 && static_cast<unsigned long>(end - it) == n)
            for (; it != end; ++it)
                if (void* v = viewIn(*it, depth + 1, budget)) return v;
    }
    return nullptr;
}
inline void* viewUnder(NSView* v, int& budget) {
    if (v.hidden) return nullptr;
    Ivar iv = class_getInstanceVariable(v.class, "_dvaView");
    if (iv && v.bounds.size.width > 0) {
        void* dva = *reinterpret_cast<void**>(static_cast<uint8_t*>((__bridge void*)v) + ivar_getOffset(iv));
        if (dva && strstr(kf::nameOf(kf::dynamicType(dva)), "TabViewImpl"))
            if (void* r = viewIn(dva, 0, budget)) return r;
    }
    for (NSView* s in v.subviews)
        if (void* r = viewUnder(s, budget)) return r;
    return nullptr;
}

// ---------- o que está na tela ----------
struct Key {
    int64_t t = 0;                  // ticks no tempo do clip
    double x = 0, y = 0;            // valor (y só na Posição)
    int mode = 0;                   // 0 linear, 4 hold, 5 bezier
    double iv = 0, ii = 0, ov = 0, oi = 0;
    double ratio = 1;               // comprimento do caminho / linha reta até o próximo (Posição)
};
struct Param {
    const void* item = nullptr;     // HSL::ParameterControl
    const void* param = nullptr;    // BE::IComponentParam
    std::string name, effect;
    bool point = false;
    std::vector<Key> keys;
    std::vector<int64_t> selected;  // tempos dos keyframes escolhidos no Effect Controls
    int64_t offset = 0;             // tempo da sequência quando o tempo do clip é 0
};
struct Scene {
    NSWindow* owner = nil;
    NSRect area = NSZeroRect;       // área de keyframes, coordenadas Cocoa
    NSRect anchor = NSZeroRect;     // botão "tocar só o áudio", na barra de baixo
    int64_t zoomIn = 0, cursor = 0; // régua do Effect Controls (tempo da sequência)
    double secondsPerPixel = 0, fps = 30;
    int width = 1920, height = 1080;
    std::vector<Param> params;
    bool flat = false;              // há keyframe escolhido num parâmetro sem curva (cor, liga/desliga…)
};

inline NSRect cocoa(const kf::Rect4& r) {
    const double screen = NSScreen.screens.firstObject.frame.size.height;
    return NSMakeRect(r.x, screen - r.y - r.h, r.w, r.h);
}

inline std::string nameOfParam(const void* param, Raw (*get)(const void*)) {
    Raw r = get(param);
    const std::string name = text(r);
    api().freeText(&r);
    return name;
}
inline std::string nameOfEffect(const void* component) {
    Raw8 r = api().componentName(component);
    const std::string name = text(r);
    api().freeText8(&r);
    return name;
}

inline std::vector<int64_t> selection(const void* item) {
    std::vector<int64_t> out;
    const char* sel = static_cast<const char*>(member(item, 0x158, "17KeyframeSelection"));
    if (!sel) return out;
    uintptr_t node = 0;
    size_t size = 0;
    if (!kf::peek(sel + 0x20, node) || !kf::peek(sel + 0x30, size) || size > 2000) return out;
    const uintptr_t end = reinterpret_cast<uintptr_t>(sel + 0x28);
    // std::set em ordem: {esquerda, direita, pai, cor, valor}
    for (size_t n = 0; n < size && node && node != end; n++) {
        int64_t t = 0;
        uintptr_t right = 0;
        if (!kf::peek(reinterpret_cast<const void*>(node + 0x20), t) || !kf::peek(reinterpret_cast<const void*>(node + 8), right)) break;
        out.push_back(t);
        if (right) {
            node = right;
            uintptr_t left = 0;
            for (int d = 0; d < 64 && kf::peek(reinterpret_cast<const void*>(node), left) && left; d++) node = left;
        } else {
            uintptr_t up = 0;
            for (int d = 0; d < 64 && kf::peek(reinterpret_cast<const void*>(node + 0x10), up) && up; d++) {
                uintptr_t left = 0;
                kf::peek(reinterpret_cast<const void*>(up), left);
                const bool fromLeft = left == node;
                node = up;
                if (fromLeft) break;
            }
        }
    }
    return out;
}

using GetKey = std::shared_ptr<void> (*)(const void*, TickTime);
inline GetKey keyGetter(const void* param) {
    return reinterpret_cast<GetKey>(writer::method(const_cast<void*>(param), "14GetKeyframePtrEN13dvamediatypes8TickTimeE"));
}

// parâmetro animado com gráfico (número ou ponto, 2 keyframes ou mais)
inline bool readParam(const void* item, Param& p) {
    const void* param = member(item, 0x128, "ComponentParam");
    if (!param) return false;
    void* object = const_cast<void*>(param);
    auto varying = reinterpret_cast<bool (*)(const void*)>(writer::method(object, "13IsTimeVaryingEv"));
    auto next = reinterpret_cast<void (*)(const void*, TickTime*)>(writer::method(object, "16FindNextKeyframeERN13dvamediatypes8TickTimeE"));
    auto count = reinterpret_cast<size_t (*)(const void*)>(writer::method(object, "16GetKeyframeCountEv"));
    auto display = reinterpret_cast<Raw (*)(const void*)>(writer::method(object, "14GetDisplayNameEv"));
    const GetKey get = keyGetter(param);
    if (!varying || !next || !count || !display || !get || !varying(param)) return false;
    const size_t total = count(param);
    if (total < 2 || total > 500) return false;

    constexpr int64_t kNone = -101606400000000000LL;   // o "sem tempo" do Premiere
    TickTime t{kNone};
    std::vector<std::shared_ptr<void>> raw;
    for (size_t i = 0; i < total; i++) {
        const int64_t before = t.ticks;
        next(param, &t);
        if (t.ticks == kNone || t.ticks <= before) break;
        std::shared_ptr<void> k = get(param, t);
        if (!k) return false;
        const writer::Kind kind = writer::kindOf(k.get());
        const auto* b = static_cast<const uint8_t*>(k.get());
        const int mode = *reinterpret_cast<const int32_t*>(b + 0x10);
        if (kind == writer::Kind::none || mode == 6) return false;    // 6: velocidade do Time Remapping
        Key key;
        key.t = t.ticks;
        auto real = [b](int offset) { return *reinterpret_cast<const double*>(b + offset); };
        key.x = kind == writer::Kind::scalarFloat ? *reinterpret_cast<const float*>(b + 0x38) : real(0x38);
        key.y = kind == writer::Kind::point ? real(0x40) : 0;
        key.mode = mode;
        key.iv = real(0x18);
        key.ii = real(0x20);
        key.ov = real(0x28);
        key.oi = real(0x30);
        p.point = kind == writer::Kind::point;
        p.keys.push_back(key);
        raw.push_back(k);
    }
    if (p.keys.size() < 2) return false;
    if (p.point)
        for (size_t i = 0; i + 1 < raw.size(); i++) p.keys[i].ratio = writer::pathRatio(raw[i].get(), raw[i + 1].get());
    p.item = item;
    p.param = param;
    p.name = nameOfParam(param, display);
    p.selected = selection(item);
    p.offset = api().toSequence(item, TickTime{0});
    return true;
}

// filhos de um grupo: vector<shared_ptr<EffectItem>> em +0x38
inline std::vector<const void*> itemsIn(const void* vector) {
    std::vector<const void*> out;
    uintptr_t begin = 0, end = 0;
    if (!vector || !kf::peek(vector, begin) || !kf::peek(static_cast<const char*>(vector) + 8, end)) return out;
    if (end <= begin || (end - begin) % 16 || (end - begin) / 16 > 600) return out;
    for (uintptr_t p = begin; p < end; p += 16) {
        const void* item = nullptr;
        if (kf::peek(reinterpret_cast<const void*>(p), item) && derives(item, "N3HSL10EffectItemE")) out.push_back(item);
    }
    return out;
}

inline const void* componentOf(const void* item) {
    const void* component = nullptr;
    const void* control = nullptr;
    if (!kf::peek(static_cast<const char*>(item) + 0x118, component) || !kf::peek(static_cast<const char*>(item) + 0x120, control)) return nullptr;
    return component && is(control, "MZ9Component") ? component : nullptr;
}

inline void collect(const void* item, int depth, std::set<const void*>& seen, Scene& s, std::vector<Param>& found, std::string& effect, int& controls) {
    if (depth > 5) return;
    if (derives(item, "N3HSL16ParameterControlE")) {
        controls++;
        if (effect.empty())
            if (const void* component = componentOf(item)) effect = nameOfEffect(component);
        Param p;
        const bool read = readParam(item, p);
        if (!read && !selection(item).empty()) s.flat = true;
        if (read && seen.insert(p.param).second) {
            found.push_back(p);
            if (const void* sequence = member(item, 0x100, "2BE8SequenceE")) {
                const kf::Rect4 r = api().frameRect(sequence);
                if (r.w > 0 && r.h > 0) { s.width = r.w; s.height = r.h; }
            }
        }
    }
    for (const void* child : itemsIn(static_cast<const char*>(item) + 0x38)) collect(child, depth + 1, seen, s, found, effect, controls);
}

// "" quando leu; senão diz onde parou. Só na thread principal.
inline std::string read(Scene& s, bool withParams) {
    if (!api().ok) return "Esta versão do Premiere não é suportada pelo gráfico.";
    void* view = nullptr;
    for (NSWindow* w in NSApp.windows) {
        if (!w.visible || !w.contentView) continue;
        int budget = 6000;
        if ((view = viewUnder(w.contentView, budget))) { s.owner = w; break; }
    }
    if (!view) return "Effect Controls não está visível";
    const kf::Api& a = kf::api();
    const kf::Rect4 b = a.bounds(view);
    kf::Point2 o{0, 0};
    a.toScreen(view, o);
    s.area = cocoa(kf::Rect4{o.x, o.y, b.w, b.h});
    const void* self = kf::mostDerived(view);
    const void* panel = member(self, 0x160, "18EffectControlsViewE");
    const void* list = member(self, 0x168, "22EffectControlsListViewE");
    if (!panel || !list) return "Effect Controls diferente do esperado (painel).";
    const void* ruler = member(panel, 0x108, "14TimeBarControlE");
    if (!ruler) return "Effect Controls diferente do esperado (régua).";
    s.zoomIn = api().zoomIn(ruler);
    s.cursor = api().cursor(ruler);
    s.secondsPerPixel = api().timePerPixel(ruler);
    const int64_t frame = api().frameRate(ruler).ticksPerFrame;
    if (frame > 0 && frame < static_cast<int64_t>(kTPS)) s.fps = kTPS / frame;
    if (const void* play = member(panel, 0x1b0, "16UI_PictureButtonE")) s.anchor = cocoa(api().toGlobal(play, kf::Rect4{0, 0, 16, 24}));
    if (!withParams) return "";

    struct Effect { std::string name; std::vector<Param> params; int controls = 0; };
    std::vector<Effect> effects;
    std::set<const void*> seen;
    for (const void* top : itemsIn(api().effectItems(list))) {
        Effect e;
        collect(top, 0, seen, s, e.params, e.name, e.controls);
        effects.push_back(e);
    }
    // o Motion a mais que o parenting do VE_HUB cria é calculado: não entra. O do clip é o primeiro
    // efeito (o nome muda com o idioma, e só o Motion tem tantos controles).
    const Effect* motion = nullptr;
    for (const Effect& e : effects)
        if (!e.name.empty()) { motion = &e; break; }
    const Effect* extra = nullptr;
    for (const Effect& e : effects)
        if (motion && &e != motion && motion->controls >= 8 && e.name == motion->name) extra = &e;
    for (Effect& e : effects) {
        if (&e == extra) continue;
        for (Param& p : e.params) {
            p.effect = e.name;
            s.params.push_back(p);
        }
    }
    return "";
}

// para a gravação: a referência do parâmetro dentro do controle
inline const writer::Ref* refOf(const Param& p) { return reinterpret_cast<const writer::Ref*>(static_cast<const char*>(p.item) + 0x128); }

}  // namespace pr
