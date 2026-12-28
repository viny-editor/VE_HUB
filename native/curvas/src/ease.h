// Lê o ease dos keyframes de um parâmetro. O objeto C++ do parâmetro é obtido interceptando
// UMA chamada de getValueAtKey do ExtendScript; a interceptação se desfaz nessa mesma chamada.
// A mesma interceptação serve para gravar (writer.h).
#pragma once
#include <cstdio>
#include <memory>
#include <string>
#include <typeinfo>
#include <vector>
#include "slot.h"
#include "symbols.h"

namespace ease {

struct TickTime { int64_t ticks; };
using GetKeyframe = std::shared_ptr<void> (*)(void* param, TickTime time);
// operator() do std::function: (this, args&&, opções&&, parâmetro&&)
using Invoke = void (*)(void* self, void* args, void* options, void** param);

inline Invoke original = nullptr;
inline void** slot = nullptr;
inline void* target = nullptr;            // SL::ComponentParamLiveObject::DVAGetValueAtKey
inline GetKeyframe getKeyframe = nullptr;
inline std::vector<int64_t> wanted;
inline std::string output;
inline void (*pending)(void* script) = nullptr;   // o que fazer na próxima chamada interceptada

inline const char* typeName(const void* object) {
    const auto* table = *reinterpret_cast<const std::type_info* const* const*>(object);
    return table[-1]->name();
}

inline bool remove() {
    if (!slot || !original) return true;
    if (*slot == reinterpret_cast<void*>(original)) return true;
    return writeSlot(slot, reinterpret_cast<void*>(original));
}

inline void read(void* param) {
    MainImage img = mainImage();
    for (int64_t t : wanted) {
        std::shared_ptr<void> k = getKeyframe(param, TickTime{t});
        char line[320];
        if (!k) {
            snprintf(line, sizeof line, "%lld sem keyframe\n", (long long)t);
        } else {
            const auto* b = static_cast<const uint8_t*>(k.get());
            const auto* in = reinterpret_cast<const double*>(b + 0x18);
            const auto* out = reinterpret_cast<const double*>(b + 0x28);
            const char* type = nameAt(img, reinterpret_cast<uintptr_t>(*reinterpret_cast<void* const*>(b)) - 16);
            snprintf(line, sizeof line,
                     "%lld in=(vel %.17g, inf %.17g) out=(vel %.17g, inf %.17g) +08=%lld +10=%lld tipo=%.60s\n",
                     (long long)t, in[0], in[1], out[0], out[1],
                     (long long)*reinterpret_cast<const int64_t*>(b + 0x08),
                     (long long)*reinterpret_cast<const int64_t*>(b + 0x10), type);
        }
        output += line;
        if (k && strstr(typeName(k.get()), "PointT")) {
            const auto* d = reinterpret_cast<const double*>(static_cast<const uint8_t*>(k.get()) + 0x38);
            const auto* m = reinterpret_cast<const int32_t*>(static_cast<const uint8_t*>(k.get()) + 0x48);
            snprintf(line, sizeof line, "   pos=(%.5f, %.5f) tan0=(%.5f, %.5f) tan1=(%.5f, %.5f) espacial=%d opcoes=%d\n", d[0], d[1], d[3], d[4], d[5], d[6], m[0], m[1]);
            output += line;
        }
    }
}

inline void readWanted(void* script) {
    read(script);
    wanted.clear();
}

inline void hook(void* self, void* args, void* options, void** param) {
    void* fn = *reinterpret_cast<void**>(static_cast<uint8_t*>(self) + 8);
    if (fn == target && pending && param && *param) {
        remove();                 // uma vez só
        auto run = pending;
        pending = nullptr;
        run(*param);
    }
    original(self, args, options, param);
}

// Acha a tabela e confere se a posição 6 é mesmo o operator(). Devolve "" se estiver tudo certo.
inline std::string locate() {
    if (slot && original) return "";         // já achado: varrer 4,8 milhões de símbolos custa caro
    MainImage img = mainImage();
    if (!img.ok) return "sem tabela de simbolos";
    uintptr_t table = findPrefix(img, "__ZTVNSt3__110__function6__funcINS_6__bindIPF", "SL24ComponentParamLiveObject");
    target = reinterpret_cast<void*>(findPrefix(img, "__ZN2SL24ComponentParamLiveObject16DVAGetValueAtKeyE"));
    getKeyframe = reinterpret_cast<GetKeyframe>(findPrefix(img, "__ZN2SL24ComponentParamLiveObject17GetKeyframeAtTimeE"));
    if (!table || !target || !getKeyframe) return "funcao ou tabela ausente nesta versao";
    slot = reinterpret_cast<void**>(table + 16) + 6;
    void* current = *slot;
    if (current == reinterpret_cast<void*>(&hook)) return "";
    const char* name = nameAt(img, reinterpret_cast<uintptr_t>(current));
    if (!strstr(name, "__function6__func") || !strstr(name, "EEclE")) return std::string("posicao 6 inesperada: ") + name;
    original = reinterpret_cast<Invoke>(current);
    return "";
}

// A próxima chamada de getValueAtKey roda `run` com o objeto do parâmetro.
inline std::string install(void (*run)(void*)) {
    std::string error = locate();
    if (!error.empty()) return error;
    pending = run;
    if (*slot != reinterpret_cast<void*>(&hook) && !writeSlot(slot, reinterpret_cast<void*>(&hook))) {
        pending = nullptr;
        return "o sistema nao deixou escrever na tabela";
    }
    return "";
}

}  // namespace ease
