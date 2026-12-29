// Grava ease bezier nos keyframes de um jeito que o Ctrl/Cmd+Z do Premiere desfaz.
// Segue a mesma receita do painel Properties: trava o backend, junta uma ação por keyframe
// numa ação composta e executa com nome. Toda posição de tabela é conferida pelo nome da
// função antes de ser chamada; se algo não bater, nada é gravado.
#pragma once
#include <cstddef>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <functional>
#include <map>
#include <memory>
#include <sstream>
#include <string>
#include <typeinfo>
#include <vector>
#include "ease.h"
#include "symbols.h"

// O libc++abi não publica estes no SDK.
namespace __cxxabiv1 {
class __class_type_info;
extern "C" void* __dynamic_cast(const void*, const __class_type_info*, const __class_type_info*, std::ptrdiff_t);
}

namespace writer {

// dvacore::classref::InterfaceRef<T>: ponteiro da interface + dono com contagem de referência.
struct Ref {
    void* ptr = nullptr;
    std::shared_ptr<void> owner;
    explicit operator bool() const { return ptr && owner; }
};

// std::basic_string longa no layout arm64 da Apple (o Premiere usa outro alocador, mas só lê).
struct Text {
    std::string buffer;
    struct { const char* data; uint64_t size; uint64_t cap; } raw;
    explicit Text(const std::string& s) : buffer(s) {
        raw = {buffer.c_str(), buffer.size(), (buffer.size() + 1) | (1ULL << 63)};
    }
    Text(const Text&) = delete;
};

struct Point { double x, y; };
using Key = std::shared_ptr<void>;

struct Api {
    void* (*getLock)() = nullptr;
    void (*lock)(void*, const char*) = nullptr;
    void (*unlock)(void*) = nullptr;
    Ref (*makeCompound)() = nullptr;
    Ref (*activeProject)() = nullptr;
    void (*toExecutor)(Ref*, const Ref*) = nullptr;
    void (*toAction)(Ref*, const Ref*) = nullptr;
    void (*toEditor)(Ref*, const Ref*) = nullptr;
    void (*execute)(const Ref*, const Ref*, const void*, const void*, const void*) = nullptr;
    void (*resetEase)(void*) = nullptr;
    void (*initEase)(const Ref*, void*) = nullptr;
    void (*setTangent)(void*, unsigned, const Point&) = nullptr;
    Key (*cloneFloat)(const void*) = nullptr;
    Key (*cloneDouble)(const void*) = nullptr;
    Key (*clonePoint)(const void*) = nullptr;
    const __cxxabiv1::__class_type_info* scriptType = nullptr;
    const __cxxabiv1::__class_type_info* liveType = nullptr;
};

inline Api api;

template <class T>
inline bool get(const MainImage& img, T& out, const char* symbol, std::string& missing) {
    uintptr_t a = findSymbol(img, symbol);
    if (!a) { missing += std::string(" ") + symbol; return false; }
    out = reinterpret_cast<T>(a);
    return true;
}

// Procura todas as funções. Devolve "" se esta versão do Premiere tem todas.
inline std::string locate() {
    if (api.liveType) return "";
    MainImage img = mainImage();
    if (!img.ok) return "sem tabela de simbolos";
    std::string missing;
    Api a;
    get(img, a.getLock, "__ZN2BE21GetBackendUpgradeLockEv", missing);
    get(img, a.lock, "__ZN2BE12UpgradeMutex4LockEPKc", missing);
    get(img, a.unlock, "__ZN2BE12UpgradeMutex6UnlockEv", missing);
    get(img, a.makeCompound, "__ZN3HSL18MakeCompoundActionEv", missing);
    get(img, a.activeProject, "__ZN2BE16GetActiveProjectEv", missing);
    get(img, a.toExecutor, "__ZN7dvacore8classref12InterfaceRefIN2BE9IExecutorEEC1INS2_8IProjectEEERKNS1_IT_EE", missing);
    get(img, a.toAction, "__ZN7dvacore8classref12InterfaceRefIN2BE7IActionEEC1INS2_15ICompoundActionEEERKNS1_IT_EE", missing);
    get(img, a.toEditor, "__ZN7dvacore8classref12InterfaceRefIN2BE21IComponentParamEditorEEC1INS2_15IComponentParamEEERKNS1_IT_EE", missing);
    a.execute = reinterpret_cast<decltype(a.execute)>(findPrefix(img, "__ZN2BE13ExecuteActionERKN7dvacore8classref12InterfaceRefINS_9IExecutorEEE"));
    if (!a.execute) missing += " ExecuteAction";
    get(img, a.resetEase, "__ZN2BE13KeyframeUtils29ResetKeyframeTemporalEaseDataERN2MF12KeyframeBaseE", missing);
    a.initEase = reinterpret_cast<decltype(a.initEase)>(findPrefix(img, "__ZN2BE13KeyframeUtils34InitializeKeyframeTemporalEaseDataE"));
    if (!a.initEase) missing += " InitializeKeyframeTemporalEaseData";
    a.setTangent = reinterpret_cast<decltype(a.setTangent)>(findPrefix(img, "__ZN2MF8KeyframeIN7dvacore4geom6PointTIdEEE17SetSpatialTangentE"));
    if (!a.setTangent) missing += " SetSpatialTangent";
    get(img, a.cloneFloat, "__ZNK2MF8KeyframeIfE5CloneEv", missing);
    get(img, a.cloneDouble, "__ZNK2MF8KeyframeIdE5CloneEv", missing);
    get(img, a.clonePoint, "__ZNK2MF8KeyframeIN7dvacore4geom6PointTIdEEE5CloneEv", missing);
    get(img, a.scriptType, "__ZTIN12dvascripting12ScriptObjectE", missing);
    get(img, a.liveType, "__ZTIN2SL24ComponentParamLiveObjectE", missing);
    if (!missing.empty()) return "nao existe nesta versao:" + missing;
    api = a;
    return "";
}

using ease::typeName;

// As funções de uma tabela virtual, na ordem dela, cada uma com os seus nomes. A tabela de
// símbolos é grande: cada tabela virtual é resolvida uma vez só, para todos os métodos de uma vez.
using Methods = std::vector<std::pair<uintptr_t, std::vector<const char*>>>;
inline Methods methodsOf(void** table) {
    const MainImage img = mainImage();
    const uintptr_t start = reinterpret_cast<uintptr_t>(table);
    uintptr_t end = start + 200 * sizeof(void*);        // não passa do fim da tabela
    for (uint32_t i = 0; i < img.count; i++) {
        const nlist_64& n = img.syms[i];
        if ((n.n_type & N_STAB) || (n.n_type & N_TYPE) != N_SECT) continue;
        const uintptr_t a = img.slide + n.n_value;
        if (a > start && a < end) end = a;
    }
    Methods methods;
    std::map<uintptr_t, std::vector<const char*>> names;
    for (void** p = table; reinterpret_cast<uintptr_t>(p) < end; p++) names[reinterpret_cast<uintptr_t>(*p)];
    if (names.empty()) return methods;
    const uintptr_t low = names.begin()->first, high = names.rbegin()->first;
    for (uint32_t i = 0; i < img.count; i++) {
        const nlist_64& n = img.syms[i];
        if ((n.n_type & N_STAB) || (n.n_type & N_TYPE) != N_SECT) continue;
        const uintptr_t a = img.slide + n.n_value;
        if (a < low || a > high) continue;
        const auto it = names.find(a);
        if (it == names.end()) continue;
        const char* name = img.strings + n.n_un.n_strx;
        if (!strchr(name, '.')) it->second.push_back(name);
    }
    for (void** p = table; reinterpret_cast<uintptr_t>(p) < end; p++) {
        const uintptr_t a = reinterpret_cast<uintptr_t>(*p);
        methods.push_back({a, names[a]});
    }
    return methods;
}

// Acha, na tabela virtual do objeto, a função cujo nome contém `part`.
inline void* method(void* object, const char* part) {
    static std::map<std::pair<void*, std::string>, void*> cache;
    static std::map<void**, Methods> tables;
    void** table = *reinterpret_cast<void***>(object);
    const std::pair<void*, std::string> id{table, part};
    if (cache.count(id)) return cache[id];
    if (!tables.count(table)) tables[table] = methodsOf(table);
    for (const auto& m : tables[table])
        for (const char* name : m.second)
            if (strstr(name, part)) return cache[id] = reinterpret_cast<void*>(m.first);
    return nullptr;
}

struct LockGuard {
    void* mutex;
    LockGuard() : mutex(api.getLock()) { api.lock(mutex, nullptr); }
    ~LockGuard() { api.unlock(mutex); }
    LockGuard(const LockGuard&) = delete;
};

// ---------- plano ----------
// Uma linha por keyframe, tempos em ticks, velocidade em unidades por segundo:
//   R t                                   apaga
//   U t v0 v1 infIn velIn infOut velOut   muda (bezier)
//   A t de v0 v1 infIn velIn infOut velOut  cria copiando o tipo do keyframe em `de`
//   L t                                   volta para linear
//   H t                                   segura o valor até o próximo (hold)
//   S t1 t2                               Posição: o caminho de t1 a t2 é curvo; as velocidades
//                                         vêm medidas em linha reta e aqui passam ao comprimento real
// "-" mantém o que já está. Na Posição, U aceita no fim "in", "out" ou "both": deixa reto esse
// lado do caminho (onde entram keyframes novos entre os dois).
struct Field { bool set = false; double v = 0; };
struct Op {
    char kind = 0;
    int64_t t = 0, from = 0;
    Field v0, v1, inInf, inVel, outInf, outVel;
    bool flatIn = false, flatOut = false;
};

inline std::vector<Op> ops;
inline std::map<int64_t, double> inScale, outScale;
inline Ref compound;
inline int count = 0;
inline std::string title;
inline std::string stageResult;

inline bool parseField(std::istringstream& in, Field& f) {
    std::string s;
    if (!(in >> s)) return false;
    if (s == "-") return true;
    char* end = nullptr;
    f.v = strtod(s.c_str(), &end);
    f.set = true;
    return end && *end == 0 && std::isfinite(f.v);
}

inline std::string parse(const std::string& plan) {
    ops.clear();
    std::istringstream lines(plan);
    std::string line;
    while (std::getline(lines, line)) {
        if (line.empty()) continue;
        std::istringstream in(line);
        Op op;
        long long t = 0, from = 0;
        if (!(in >> op.kind >> t)) return "linha invalida: " + line;
        op.t = t;
        if (op.kind == 'A' || op.kind == 'S') {
            if (!(in >> from)) return "linha invalida: " + line;
            op.from = from;
        }
        if (op.kind == 'U' || op.kind == 'A') {
            Field* f[] = {&op.v0, &op.v1, &op.inInf, &op.inVel, &op.outInf, &op.outVel};
            for (Field* x : f)
                if (!parseField(in, *x)) return "linha invalida: " + line;
            std::string side;
            if (in >> side) {
                op.flatIn = side == "in" || side == "both";
                op.flatOut = side == "out" || side == "both";
                if (!op.flatIn && !op.flatOut) return "linha invalida: " + line;
            }
        } else if (op.kind != 'R' && op.kind != 'L' && op.kind != 'H' && op.kind != 'S') {
            return "operacao desconhecida: " + line;
        }
        ops.push_back(op);
    }
    if (ops.empty() || ops.size() > 2000) return "plano vazio ou grande demais";
    return "";
}

enum class Kind { none, scalarFloat, scalarDouble, point };

inline Kind kindOf(const void* key) {
    const std::string n = typeName(key);
    if (n == "N2MF8KeyframeIfEE") return Kind::scalarFloat;
    if (n == "N2MF8KeyframeIdEE") return Kind::scalarDouble;
    if (n.rfind("N2MF8KeyframeIN7dvacore4geom6PointTIdEEE", 0) == 0) return Kind::point;
    return Kind::none;
}

// De onde vêm os keyframes: do objeto do script ou direto do parâmetro (gráfico nativo).
using Source = std::function<Key(int64_t)>;

// Cópia do keyframe em `t`: o original nunca é alterado fora de uma ação.
inline std::string fetch(const Source& source, int64_t t, Key& out, Kind& kind) {
    Key k = source(t);
    char at[40];
    snprintf(at, sizeof at, " em %lld", (long long)t);
    if (!k) return std::string("sem keyframe") + at;
    kind = kindOf(k.get());
    if (kind == Kind::none) return std::string("tipo nao suportado: ") + typeName(k.get());
    if (*reinterpret_cast<const int64_t*>(static_cast<const uint8_t*>(k.get()) + 0x08) != t)
        return std::string("o keyframe encontrado tem outro tempo") + at;
    out = kind == Kind::scalarFloat ? api.cloneFloat(k.get()) : kind == Kind::scalarDouble ? api.cloneDouble(k.get()) : api.clonePoint(k.get());
    return out ? "" : "falha ao copiar o keyframe";
}

inline void patch(void* key, const Op& op, Kind kind, const Ref* param) {
    auto* b = static_cast<uint8_t*>(key);
    auto* interp = reinterpret_cast<int32_t*>(b + 0x10);
    auto* flags = reinterpret_cast<uint32_t*>(b + 0x14);
    auto* in = reinterpret_cast<double*>(b + 0x18);    // {velocidade, influência}
    auto* out = reinterpret_cast<double*>(b + 0x28);
    if (kind == Kind::scalarFloat) {
        if (op.v0.set) *reinterpret_cast<float*>(b + 0x38) = static_cast<float>(op.v0.v);
    } else {
        if (op.v0.set) *reinterpret_cast<double*>(b + 0x38) = op.v0.v;
        if (op.v1.set && kind == Kind::point) *reinterpret_cast<double*>(b + 0x40) = op.v1.v;
    }
    // como o Premiere faz ao virar bezier: os dois lados começam lineares, e só o pedido muda
    if (op.kind == 'U' && *interp != 5) api.initEase(param, key);
    *flags &= ~7u;                                     // alças independentes
    // Caminho da Posição: o modo automático (opções 4) recalcula as tangentes a cada mudança.
    if (kind == Kind::point && (op.kind == 'A' || op.flatIn || op.flatOut)) {
        *reinterpret_cast<int32_t*>(b + 0x48) = 5;              // bezier manual
        *reinterpret_cast<uint32_t*>(b + 0x4c) &= ~7u;
        if (op.kind == 'A' || op.flatIn) api.setTangent(key, 0, Point{0, 0});
        if (op.kind == 'A' || op.flatOut) api.setTangent(key, 1, Point{0, 0});
    }
    if (op.kind == 'L') {
        api.resetEase(key);
        *interp = 0;
        return;
    }
    if (op.kind == 'H') {
        *interp = 4;
        return;
    }
    *interp = 5;
    auto influence = [](double v) { return v < 0.001 ? 0.001 : v > 1 ? 1.0 : v; };
    const int64_t at = *reinterpret_cast<const int64_t*>(b + 0x08);
    if (op.inVel.set) in[0] = op.inVel.v * (inScale.count(at) ? inScale[at] : 1);
    if (op.inInf.set) in[1] = influence(op.inInf.v);
    if (op.outVel.set) out[0] = op.outVel.v * (outScale.count(at) ? outScale[at] : 1);
    if (op.outInf.set) out[1] = influence(op.outInf.v);
}

// comprimento do caminho entre dois keyframes de Posição dividido pela distância em linha reta
inline double pathRatio(const void* a, const void* b) {
    auto pair = [](const void* key, int offset) {
        const auto* d = reinterpret_cast<const double*>(static_cast<const uint8_t*>(key) + offset);
        return Point{d[0], d[1]};
    };
    const Point p0 = pair(a, 0x38), p3 = pair(b, 0x38), t1 = pair(a, 0x60), t0 = pair(b, 0x50);
    const Point p1{p0.x + t1.x, p0.y + t1.y}, p2{p3.x + t0.x, p3.y + t0.y};
    const double chord = std::hypot(p3.x - p0.x, p3.y - p0.y);
    if (chord < 1e-9) return 1;
    double length = 0;
    Point last = p0;
    for (int i = 1; i <= 512; i++) {
        const double u = i / 512.0, m = 1 - u;
        const double w0 = m * m * m, w1 = 3 * m * m * u, w2 = 3 * m * u * u, w3 = u * u * u;
        const Point q{w0 * p0.x + w1 * p1.x + w2 * p2.x + w3 * p3.x, w0 * p0.y + w1 * p1.y + w2 * p2.y + w3 * p3.y};
        length += std::hypot(q.x - last.x, q.y - last.y);
        last = q;
    }
    return length / chord;
}

inline std::string run(const Ref* param, const Source& source) {
    if (!compound) return "begin() nao foi chamado";
    if (!*param || !strstr(typeName(param->ptr), "ComponentParam")) return "parametro nao reconhecido";
    Ref editor;
    api.toEditor(&editor, param);
    if (!editor) return "parametro sem editor";

    using Update = Ref (*)(void*, Key, bool);
    using Add = Ref (*)(void*, Key);
    using Remove = Ref (*)(void*, ease::TickTime);
    using AddAction = void (*)(void*, Ref);
    auto update = reinterpret_cast<Update>(method(editor.ptr, "26CreateUpdateKeyframeActionENSt3__110shared_ptr"));
    auto add = reinterpret_cast<Add>(method(editor.ptr, "23CreateAddKeyframeActionENSt3__110shared_ptr"));
    auto del = reinterpret_cast<Remove>(method(editor.ptr, "26CreateRemoveKeyframeActionEN13dvamediatypes8TickTimeE"));
    auto push = reinterpret_cast<AddAction>(method(compound.ptr, "14CompoundAction9AddActionE"));
    if (!update || !add || !del || !push) {
        char which[80];
        snprintf(which, sizeof which, "funcao ausente (muda=%d cria=%d apaga=%d junta=%d) em ", !!update, !!add, !!del, !!push);
        return which + std::string(typeName(editor.ptr));
    }

    LockGuard guard;
    inScale.clear();
    outScale.clear();
    for (const Op& op : ops) {
        if (op.kind != 'S') continue;
        Key a, b;
        Kind ka = Kind::none, kb = Kind::none;
        std::string error = fetch(source, op.t, a, ka);
        if (error.empty()) error = fetch(source, op.from, b, kb);
        if (!error.empty()) return error;
        if (ka != Kind::point || kb != Kind::point) return "S so vale para Posicao";
        outScale[op.t] = inScale[op.from] = pathRatio(a.get(), b.get());
    }
    // apaga primeiro, depois cria, depois muda
    for (const Op& op : ops) {
        if (op.kind != 'R') continue;
        Ref action = del(editor.ptr, ease::TickTime{op.t});
        if (!action) return "o Premiere recusou apagar um keyframe";
        push(compound.ptr, action);
        count++;
    }
    for (const Op& op : ops) {
        if (op.kind != 'A') continue;
        Key key;
        Kind kind = Kind::none;
        std::string error = fetch(source, op.from, key, kind);
        if (!error.empty()) return error;
        *reinterpret_cast<int64_t*>(static_cast<uint8_t*>(key.get()) + 0x08) = op.t;
        patch(key.get(), op, kind, param);
        Ref action = add(editor.ptr, key);
        if (!action) return "o Premiere recusou criar um keyframe";
        push(compound.ptr, action);
        count++;
    }
    for (const Op& op : ops) {
        if (op.kind != 'U' && op.kind != 'L' && op.kind != 'H') continue;
        Key key;
        Kind kind = Kind::none;
        std::string error = fetch(source, op.t, key, kind);
        if (!error.empty()) return error;
        patch(key.get(), op, kind, param);
        Ref action = update(editor.ptr, key, false);
        if (!action) return "o Premiere recusou mudar um keyframe";
        push(compound.ptr, action);
        count++;
    }
    return "ok";
}

inline Source fromScript(void* live) {
    return [live](int64_t t) { return ease::getKeyframe(live, ease::TickTime{t}); };
}
inline std::string run(void* script) {
    void* live = __cxxabiv1::__dynamic_cast(script, api.scriptType, api.liveType, -1);
    if (!live) return "o objeto do script nao e um parametro de clipe";
    return run(reinterpret_cast<const Ref*>(static_cast<const uint8_t*>(live) + 0x118), fromScript(live));
}

// ---------- leitura dos keyframes para o gráfico ----------
inline std::vector<int64_t> inspectTicks;
inline std::string inspectResult;

// 1ª linha "point" ou "scalar"; depois uma por keyframe:
//   x y modo velEntrada infEntrada velSaída infSaída comprimentoDoCaminho/linhaRetaAtéOPróximo
inline std::string describe(void* script) {
    void* live = __cxxabiv1::__dynamic_cast(script, api.scriptType, api.liveType, -1);
    if (!live) return "o objeto do script nao e um parametro de clipe";
    std::vector<Key> keys(inspectTicks.size());
    Kind kind = Kind::none;
    for (size_t i = 0; i < keys.size(); i++) {
        std::string error = fetch(fromScript(live), inspectTicks[i], keys[i], kind);
        if (!error.empty()) return error;
    }
    std::string out = kind == Kind::point ? "point" : "scalar";
    for (size_t i = 0; i < keys.size(); i++) {
        const auto* p = static_cast<const uint8_t*>(keys[i].get());
        auto real = [p](int offset) { return *reinterpret_cast<const double*>(p + offset); };
        const double x = kind == Kind::scalarFloat ? *reinterpret_cast<const float*>(p + 0x38) : real(0x38);
        const double y = kind == Kind::point ? real(0x40) : 0;
        const double ratio = kind == Kind::point && i + 1 < keys.size() ? pathRatio(keys[i].get(), keys[i + 1].get()) : 1;
        char line[256];
        snprintf(line, sizeof line, "\n%.10g %.10g %d %.10g %.10g %.10g %.10g %.10g", x, y,
                 *reinterpret_cast<const int32_t*>(p + 0x10), real(0x18), real(0x20), real(0x28), real(0x30), ratio);
        out += line;
    }
    return out;
}

inline void onInspect(void* script) {
    try {
        inspectResult = describe(script);
    } catch (...) {
        inspectResult = "o Premiere levantou um erro ao ler os keyframes";
    }
}

inline void onParam(void* script) {
    try {
        stageResult = run(script);
    } catch (...) {
        stageResult = "o Premiere levantou um erro ao montar as acoes";
    }
}

inline void cancel() {
    compound = Ref{};
    ops.clear();
    count = 0;
    stageResult.clear();
}

inline std::string begin(const std::string& name) {
    std::string error = locate();
    if (!error.empty()) return error;
    cancel();
    title = name;
    LockGuard guard;
    compound = api.makeCompound();
    return compound ? "ok" : "nao consegui criar a acao composta";
}

// Executa tudo o que foi juntado como um único passo de desfazer.
inline std::string commit() {
    if (!compound) return "nada preparado";
    std::string result = "ok";
    try {
        if (count) {
            Ref project = api.activeProject();
            if (!project) return "sem projeto ativo";
            Ref executor, action;
            api.toExecutor(&executor, &project);
            api.toAction(&action, &compound);
            if (!executor || !action) return "projeto sem executor";
            Text id("VEHub.Curvas"), name(title);
            uint64_t validator = 0;                    // BE::UpgradeValidator é um tipo vazio
            LockGuard guard;
            api.execute(&executor, &action, &id.raw, &name.raw, &validator);
        }
        char done[32];
        snprintf(done, sizeof done, "ok %d", count);
        result = done;
    } catch (...) {
        result = "o Premiere levantou um erro ao executar";
    }
    cancel();
    return result;
}

}  // namespace writer
