// Acha a área de keyframes do Effect Controls perguntando à própria interface do Premiere, só
// lendo: view do Cocoa -> árvore dvaui -> HandlerEffectControls::EffectControlsKeyframeView.
// (A árvore de acessibilidade ficava desatualizada quando o painel mudava de tamanho.)
#pragma once
#import <Cocoa/Cocoa.h>
#include <objc/runtime.h>
#include <mach/mach.h>
#include <mach/mach_vm.h>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <typeinfo>
#include "symbols.h"

namespace kf {

struct Rect4 { int32_t x, y, w, h; };      // dvacore::geom::RectT<int>
struct Point2 { int32_t x, y; };

struct TypeInfo { const void* vtable; const char* name; };
struct SiType { TypeInfo t; const TypeInfo* base; };
struct Base { const TypeInfo* type; long offsetFlags; };
struct VmiType { TypeInfo t; unsigned flags; unsigned count; Base bases[1]; };

inline const TypeInfo* dynamicType(const void* obj) { return static_cast<const TypeInfo* const*>(*static_cast<const void* const*>(obj))[-1]; }
inline const char* nameOf(const TypeInfo* t) { return reinterpret_cast<const std::type_info*>(t)->name(); }
inline void* mostDerived(void* obj) {
    const auto* table = *static_cast<const std::ptrdiff_t* const*>(obj);
    return static_cast<char*>(obj) + table[-2];
}
// a base chamada `name` dentro do objeto (herança simples, múltipla ou virtual)
inline void* findBase(void* obj, const TypeInfo* type, const char* name, int depth = 0) {
    if (!obj || !type || depth > 24) return nullptr;
    if (strcmp(nameOf(type), name) == 0) return obj;
    const char* kind = nameOf(dynamicType(type));
    if (strstr(kind, "si_class")) return findBase(obj, reinterpret_cast<const SiType*>(type)->base, name, depth + 1);
    if (!strstr(kind, "vmi_class")) return nullptr;
    const auto* v = reinterpret_cast<const VmiType*>(type);
    for (unsigned i = 0; i < v->count; i++) {
        long offset = v->bases[i].offsetFlags >> 8;
        if (v->bases[i].offsetFlags & 1)
            offset = *reinterpret_cast<const long*>(*static_cast<const char* const*>(obj) + offset);
        if (void* r = findBase(static_cast<char*>(obj) + offset, v->bases[i].type, name, depth + 1)) return r;
    }
    return nullptr;
}

// lê sem derrubar o programa se o endereço não existir
template <class T>
bool peek(const void* address, T& value) {
    mach_vm_size_t got = 0;
    return mach_vm_read_overwrite(mach_task_self(), reinterpret_cast<mach_vm_address_t>(address), sizeof(T),
                                  reinterpret_cast<mach_vm_address_t>(&value), &got) == KERN_SUCCESS && got == sizeof(T);
}

struct Api {
    void** (*childBegin)(void*) = nullptr;
    void** (*childEnd)(void*) = nullptr;
    unsigned long (*childSize)(const void*) = nullptr;
    Rect4 (*bounds)(const void*) = nullptr;
    void (*toScreen)(const void*, Point2&) = nullptr;
    bool (*visible)(const void*) = nullptr;
    size_t subViewAt = 0;                  // onde o nó guarda a view dele (lido do construtor)
    bool ok = false;
};
inline const Api& api() {
    static const Api once = [] {
        Api a;
        const MainImage img = mainImage();
        auto find = [&](auto& f, const char* symbol) { f = reinterpret_cast<std::remove_reference_t<decltype(f)>>(findSymbol(img, symbol)); };
        find(a.childBegin, "__ZN5dvaui2ui12UI_Container10ChildBeginEv");
        find(a.childEnd, "__ZN5dvaui2ui12UI_Container8ChildEndEv");
        find(a.childSize, "__ZNK5dvaui2ui12UI_Container9ChildSizeEv");
        find(a.bounds, "__ZNK3UIF7SubView9GetBoundsEv");
        find(a.toScreen, "__ZNK3UIF7SubView14ClientToScreenERN7dvacore4geom6PointTIiEE");
        find(a.visible, "__ZNK3UIF7SubView13IsViewVisibleEv");
        const uint32_t* code = nullptr;
        find(code, "__ZN3UIF11SubViewImplC2ERKNSt3__18weak_ptrINS_7SubViewEEE");
        for (int i = 0; code && i < 90; i++)
            if ((code[i] & 0xFFC00000) == 0x3D800000) {   // str q, [x, #n]: grava o weak_ptr
                a.subViewAt = ((code[i] >> 10) & 0xFFF) * 16;
                break;
            }
        a.ok = a.childBegin && a.childEnd && a.childSize && a.bounds && a.toScreen && a.visible && a.subViewAt;
        return a;
    }();
    return once;
}

// a UIF::SubView por trás de um nó e o nome do tipo dela; nullptr se não der para ler com segurança
inline void* subViewOf(void* impl, char (&name)[80]) {
    struct { void* view; const long* control; } weak{};
    long owners = -1;
    const void* table = nullptr;
    const void* info = nullptr;
    uintptr_t text = 0;
    char raw[sizeof name];
    if (!peek(static_cast<char*>(impl) + api().subViewAt, weak) || !weak.view || !weak.control) return nullptr;
    if (!peek(weak.control + 1, owners) || owners < 0) return nullptr;
    if (!peek(weak.view, table) || !peek(static_cast<const void* const*>(table) - 1, info)) return nullptr;
    if (!peek(static_cast<const char*>(info) + 8, text) || !peek(reinterpret_cast<const void*>(text & ~(1ULL << 63)), raw)) return nullptr;
    memcpy(name, raw, sizeof name);
    name[sizeof name - 1] = 0;
    return weak.view;
}

inline bool walk(void* node, int depth, NSRect& rect, int& budget) {
    if (!node || budget-- <= 0 || depth > 14) return false;
    const Api& a = api();
    void* top = mostDerived(node);
    const TypeInfo* type = dynamicType(top);
    if (void* impl = findBase(top, type, "N3UIF11SubViewImplE")) {
        char name[80] = "";
        if (void* view = subViewOf(impl, name)) {
            if (strcmp(name, "N21HandlerEffectControls26EffectControlsKeyframeViewE") == 0) {
                if (!a.visible(view)) return false;
                const Rect4 b = a.bounds(view);
                Point2 o{0, 0};
                a.toScreen(view, o);                 // coordenadas com a origem no alto da tela
                const double screen = NSScreen.screens.firstObject.frame.size.height;
                rect = NSMakeRect(o.x, screen - o.y - b.h, b.w, b.h);
                return true;
            }
            if (strstr(name, "EffectControlsListView")) return false;   // as linhas da esquerda: muitas e inúteis aqui
        }
    }
    if (void* box = findBase(top, type, "N5dvaui2ui12UI_ContainerE")) {
        void** it = a.childBegin(box);
        void** end = a.childEnd(box);
        const unsigned long n = a.childSize(box);
        if (n < 4096 && static_cast<unsigned long>(end - it) == n)
            for (; it != end; ++it)
                if (walk(*it, depth + 1, rect, budget)) return true;
    }
    return false;
}

// procura nos painéis que estão à mostra dentro de `v`
inline bool search(NSView* v, NSRect& rect, int& budget) {
    if (v.hidden) return false;
    Ivar iv = class_getInstanceVariable(v.class, "_dvaView");
    if (iv && v.bounds.size.width > 0) {
        void* dva = *reinterpret_cast<void**>(static_cast<uint8_t*>((__bridge void*)v) + ivar_getOffset(iv));
        if (dva && strstr(nameOf(dynamicType(dva)), "TabViewImpl") && walk(dva, 0, rect, budget)) return true;
    }
    for (NSView* s in v.subviews)
        if (search(s, rect, budget)) return true;
    return false;
}

}  // namespace kf
