// Diagnóstico da interface: lista janelas e views do Premiere. Só leitura.
#import <Cocoa/Cocoa.h>
#import <objc/runtime.h>
#include <string>
#include <typeinfo>
#include "es.h"
#include "keyframes.h"

static char kSignatures[] = "views,ivars_s,menu_s,tree_s,dva_s,monitor,magnify_s";
ES_API long ESGetVersion() { return 1; }
ES_API char* ESInitialize(const TaggedData*, long) { return kSignatures; }
ES_API void ESTerminate() {}
ES_API void ESFreeMem(void* p) { free(p); }

// O ExtendScript não roda na thread principal: manda o trabalho para lá e espera no máximo 3 s.
static std::string onMain(std::string (^work)(void)) {
    if ([NSThread isMainThread]) return work();
    __block std::string result = "a thread principal nao respondeu";
    dispatch_semaphore_t done = dispatch_semaphore_create(0);
    dispatch_async(dispatch_get_main_queue(), ^{ result = work(); dispatch_semaphore_signal(done); });
    dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC));
    return result;
}

static std::string cppName(void* object) {
    if (!object) return "-";
    const auto* table = *reinterpret_cast<const std::type_info* const* const*>(object);
    return table ? table[-1]->name() : "?";
}

static std::string ax(id e) {
    std::string o;
    if ([e respondsToSelector:@selector(accessibilityRole)] && [e accessibilityRole]) o += std::string(" papel=") + [[e accessibilityRole] UTF8String];
    if ([e respondsToSelector:@selector(accessibilityTitle)] && [[e accessibilityTitle] length]) o += std::string(" titulo=\"") + [[[e accessibilityTitle] description] UTF8String] + "\"";
    if ([e respondsToSelector:@selector(accessibilityLabel)] && [[e accessibilityLabel] length]) o += std::string(" rotulo=\"") + [[[e accessibilityLabel] description] UTF8String] + "\"";
    return o;
}

static void walk(NSView* v, int depth, std::string& out, int& budget) {
    if (budget-- <= 0 || depth > 7) return;
    NSRect r = [v convertRect:v.bounds toView:nil];
    char line[300];
    snprintf(line, sizeof line, "%*s%s %.0f,%.0f %.0fx%.0f%s%s\n", depth * 2, "", class_getName(v.class),
             r.origin.x, r.origin.y, r.size.width, r.size.height, v.hidden ? " oculta" : "", v.wantsLayer ? " layer" : "");
    out += line;
    Ivar iv = class_getInstanceVariable(v.class, "_dvaView");
    if (iv && !v.hidden && r.size.width > 0) {
        void* dva = *reinterpret_cast<void**>(static_cast<uint8_t*>((__bridge void*)v) + ivar_getOffset(iv));
        out.pop_back();
        out += " dva=" + cppName(dva).substr(0, 70) + ax(v) + "\n";
    }
    for (NSView* s in v.subviews) walk(s, depth + 1, out, budget);
}

ES_API long views(TaggedData*, long, TaggedData* out) {
    return retString(out, onMain(^{
        std::string o;
        int budget = 160;
        for (NSWindow* w in NSApp.windows) {
            if (!w.visible) continue;
            char line[300];
            snprintf(line, sizeof line, "== %s \"%s\" %.0f,%.0f %.0fx%.0f escala=%.0f\n", class_getName(w.class), w.title.UTF8String,
                     w.frame.origin.x, w.frame.origin.y, w.frame.size.width, w.frame.size.height, w.backingScaleFactor);
            o += line;
            if (w.contentView) walk(w.contentView, 1, o, budget);
        }
        return o;
    }));
}

// ivars das classes de uma view (para achar o ponteiro dela para a árvore dvaui)
ES_API long ivars(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    std::string o;
    for (Class c = objc_getClass(argv[0].data.string); c && c != [NSView class] && c != [NSWindow class] && c != [NSObject class]; c = class_getSuperclass(c)) {
        o += std::string("classe ") + class_getName(c) + "\n";
        unsigned n = 0;
        Ivar* list = class_copyIvarList(c, &n);
        for (unsigned i = 0; i < n; i++)
            o += std::string("  ") + ivar_getName(list[i]) + " +" + std::to_string(ivar_getOffset(list[i])) + " " + std::string(ivar_getTypeEncoding(list[i])).substr(0, 90) + "\n";
        free(list);
    }
    return retString(out, o);
}

// clica num item do menu Window pelo título (o mesmo que o usuário faria)
ES_API long menu(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    NSString* want = [NSString stringWithUTF8String:argv[0].data.string];
    return retString(out, onMain(^{
        for (NSMenuItem* top in NSApp.mainMenu.itemArray) {
            if (![top.title isEqualToString:@"Window"]) continue;
            NSInteger i = [top.submenu indexOfItemWithTitle:want];
            if (i < 0) {
                std::string o = "item nao achado; ha:";
                for (NSMenuItem* it in top.submenu.itemArray) o += std::string(" [") + it.title.UTF8String + "]";
                return o;
            }
            [top.submenu performActionForItemAtIndex:i];
            return std::string("ok");
        }
        return std::string("sem menu Window");
    }));
}

static void axWalk(id e, int depth, std::string& out, int& budget, const char* filter) {
    if (!e || budget <= 0 || depth > 14) return;
    budget--;
    std::string line = std::string(depth, ' ') + class_getName([e class]) + ax(e);
    if ([e respondsToSelector:@selector(accessibilityFrame)]) {
        NSRect r = [e accessibilityFrame];
        char f[80];
        snprintf(f, sizeof f, " @%.0f,%.0f %.0fx%.0f", r.origin.x, r.origin.y, r.size.width, r.size.height);
        line += f;
    }
    if (!*filter || line.find(filter) != std::string::npos) out += line + "\n";
    if ([e respondsToSelector:@selector(accessibilityChildren)])
        for (id c in [e accessibilityChildren]) axWalk(c, depth + 1, out, budget, filter);
}

// árvore de acessibilidade da janela principal; o argumento filtra as linhas
ES_API long tree(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    std::string filter = argv[0].data.string;
    return retString(out, onMain(^{
        std::string o;
        int budget = 3000;
        for (NSWindow* w in NSApp.windows)
            if (w.visible && w.contentView) axWalk(w.contentView, 0, o, budget, filter.c_str());
        o += "(restaram " + std::to_string(budget) + ")";
        return o.substr(0, 60000);
    }));
}

// árvore dvaui de cada painel à mostra: nome da SubView, retângulo na tela e se está visível
static void dvaWalk(void* node, int depth, std::string& out, int& budget) {
    if (!node || budget-- <= 0 || depth > 16) return;
    const kf::Api& a = kf::api();
    void* top = kf::mostDerived(node);
    const kf::TypeInfo* type = kf::dynamicType(top);
    int next = depth;
    if (void* impl = kf::findBase(top, type, "N3UIF11SubViewImplE")) {
        char name[80] = "";
        if (void* view = kf::subViewOf(impl, name)) {
            const kf::Rect4 b = a.bounds(view);
            kf::Point2 o{0, 0};
            a.toScreen(view, o);
            char line[240];
            snprintf(line, sizeof line, "%*s%s %d,%d %dx%d%s\n", depth, "", name, o.x, o.y, b.w, b.h, a.visible(view) ? "" : " oculta");
            out += line;
            next = depth + 1;
        }
    }
    if (void* box = kf::findBase(top, type, "N5dvaui2ui12UI_ContainerE")) {
        void** it = a.childBegin(box);
        void** end = a.childEnd(box);
        const unsigned long n = a.childSize(box);
        if (n < 4096 && static_cast<unsigned long>(end - it) == n)
            for (; it != end; ++it) dvaWalk(*it, next, out, budget);
    }
}
static void dvaViews(NSView* v, std::string& out, const char* filter) {
    if (v.hidden) return;
    Ivar iv = class_getInstanceVariable(v.class, "_dvaView");
    if (iv && v.bounds.size.width > 0) {
        void* dva = *reinterpret_cast<void**>(static_cast<uint8_t*>((__bridge void*)v) + ivar_getOffset(iv));
        if (dva && strstr(kf::nameOf(kf::dynamicType(dva)), "TabViewImpl")) {
            std::string part;
            int budget = 6000;
            dvaWalk(dva, 1, part, budget);
            if (!*filter || part.find(filter) != std::string::npos) out += "== painel\n" + part;
        }
    }
    for (NSView* s in v.subviews) dvaViews(s, out, filter);
}
ES_API long dva(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    std::string filter = argv[0].data.string;
    return retString(out, onMain(^{
        std::string o;
        if (!kf::api().ok) return std::string("sem simbolos");
        for (NSWindow* w in NSApp.windows)
            if (w.visible && w.contentView) dvaViews(w.contentView, o, filter.c_str());
        return o.substr(0, 60000);
    }));
}

// retângulos da imagem guardados pelo Program Monitor (só leitura)
static void monitorWalk(void* node, int depth, std::string& out, int& budget) {
    if (!node || budget-- <= 0 || depth > 16) return;
    const kf::Api& a = kf::api();
    void* top = kf::mostDerived(node);
    const kf::TypeInfo* type = kf::dynamicType(top);
    if (void* impl = kf::findBase(top, type, "N3UIF11SubViewImplE")) {
        char name[80] = "";
        if (void* view = kf::subViewOf(impl, name)) {
            if (strstr(name, "MediaBackgroundView")) {
                const kf::Rect4 b = a.bounds(view);
                kf::Point2 o{0, 0};
                a.toScreen(view, o);
                void* whole = kf::mostDerived(view);
                void* base = kf::findBase(whole, kf::dynamicType(whole), "N14HandlerMonitor19MediaBackgroundViewE");
                kf::Rect4 z{}, v{};
                if (base) { kf::peek(static_cast<char*>(base) + 0xa4, z); kf::peek(static_cast<char*>(base) + 0xd4, v); }
                char line[300];
                snprintf(line, sizeof line, "%s %d,%d %dx%d visivel=%d base=%d zoomed=%d,%d %dx%d video=%d,%d %dx%d\n", name, o.x, o.y, b.w, b.h, a.visible(view), base != nullptr,
                         z.x, z.y, z.w, z.h, v.x, v.y, v.w, v.h);
                out += line;
            }
        }
    }
    if (void* box = kf::findBase(top, type, "N5dvaui2ui12UI_ContainerE")) {
        void** it = a.childBegin(box);
        void** end = a.childEnd(box);
        const unsigned long n = a.childSize(box);
        if (n < 4096 && static_cast<unsigned long>(end - it) == n)
            for (; it != end; ++it) monitorWalk(*it, depth + 1, out, budget);
    }
}
static void monitorViews(NSView* v, std::string& out) {
    if (v.hidden) return;
    Ivar iv = class_getInstanceVariable(v.class, "_dvaView");
    if (iv && v.bounds.size.width > 0) {
        void* dva = *reinterpret_cast<void**>(static_cast<uint8_t*>((__bridge void*)v) + ivar_getOffset(iv));
        if (dva && strstr(kf::nameOf(kf::dynamicType(dva)), "TabViewImpl")) {
            int budget = 6000;
            monitorWalk(dva, 1, out, budget);
        }
    }
    for (NSView* s in v.subviews) monitorViews(s, out);
}
ES_API long monitor(TaggedData*, long, TaggedData* out) {
    return retString(out, onMain(^{
        std::string o;
        if (!kf::api().ok) return std::string("sem simbolos");
        for (NSWindow* w in NSApp.windows)
            if (w.visible && w.contentView) monitorViews(w.contentView, o);
        return o.empty() ? std::string("nenhum monitor") : o;
    }));
}
// View > Magnification > <titulo>; sem título certo, lista o que há
ES_API long magnify(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    NSString* want = [NSString stringWithUTF8String:argv[0].data.string];
    return retString(out, onMain(^{
        std::string o = "menus:";
        for (NSMenuItem* top in NSApp.mainMenu.itemArray) {
            o += std::string(" [") + top.title.UTF8String + "]";
            if (![top.title isEqualToString:@"View"]) continue;
            for (NSMenuItem* sub in top.submenu.itemArray) {
                if (![sub.title isEqualToString:@"Magnification"] || !sub.submenu) continue;
                [sub.submenu update];
                NSInteger i = [sub.submenu indexOfItemWithTitle:want];
                if (i >= 0) { [sub.submenu performActionForItemAtIndex:i]; return std::string("ok"); }
                std::string l = "ha:";
                for (NSMenuItem* it in sub.submenu.itemArray) l += std::string(" [") + it.title.UTF8String + "]";
                return l;
            }
        }
        return o;
    }));
}
