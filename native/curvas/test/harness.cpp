// Testa a biblioteca fora do Premiere: carrega como o ExtendScript carregaria.
#include <dlfcn.h>
#include <cstdio>
#include "../src/es.h"
#include "../src/slot.h"

extern "C" __attribute__((visibility("default"), used)) int ve_harness_marker() { return 42; }

struct Base { virtual int f() const { return 1; } virtual ~Base() = default; };
static int replacement(const Base*) { return 2; }

// Testa a troca de ponteiro numa vtable real (em __DATA_CONST), como no Premiere.
static bool slotTest() {
    Base* volatile b = new Base;
    void** slot = *reinterpret_cast<void***>(b);
    void* old = *slot;
    bool ok = writeSlot(slot, reinterpret_cast<void*>(&replacement)) && b->f() == 2;
    ok = writeSlot(slot, old) && b->f() == 1 && ok;
    printf("troca de ponteiro em vtable: %s\n", ok ? "ok" : "FALHOU");
    delete b;
    return ok;
}

int main(int argc, char** argv) {
    if (!slotTest()) return 1;
    void* h = dlopen(argv[1], RTLD_NOW | RTLD_LOCAL);
    if (!h) { printf("ERRO %s\n", dlerror()); return 1; }
    auto init = (char* (*)(const TaggedData*, long))dlsym(h, "ESInitialize");
    auto ping = (long (*)(TaggedData*, long, TaggedData*))dlsym(h, "ping");
    auto sym = (long (*)(TaggedData*, long, TaggedData*))dlsym(h, "symbol");
    auto freeMem = (void (*)(void*))dlsym(h, "ESFreeMem");
    if (!init || !ping || !sym || !freeMem) { puts("ERRO exportacao ausente"); return 1; }
    printf("assinaturas: %s\n", init(nullptr, 0));
    TaggedData out{};
    ping(nullptr, 0, &out);
    printf("ping: %s\n", out.data.string);
    freeMem(out.data.string);
    TaggedData in{}; in.type = kTypeString; char name[] = "_ve_harness_marker"; in.data.string = name;
    sym(&in, 1, &out);
    printf("symbol: %s (esperado %p)\n", out.data.string, (void*)&ve_harness_marker);
    freeMem(out.data.string);

    // gravação fora do Premiere: plano ruim é recusado e nada é armado
    auto stage = (long (*)(TaggedData*, long, TaggedData*))dlsym(h, "stage");
    auto begin = (long (*)(TaggedData*, long, TaggedData*))dlsym(h, "begin");
    auto commit = (long (*)(TaggedData*, long, TaggedData*))dlsym(h, "commit");
    if (!stage || !begin || !commit) { puts("ERRO gravacao nao exportada"); return 1; }
    const char* plans[] = {"X 1", "U 1 - - 0.5 nan - -", "A 2 1 3", "", "U 1 - - 0.33 0 0.33 12.5\nR 2\nA 3 1 4 - 0.5 1 0.5 1\nL 4"};
    for (const char* plan : plans) {
        TaggedData p{}; p.type = kTypeString; p.data.string = const_cast<char*>(plan);
        stage(&p, 1, &out);
        printf("plano [%.12s]: %.60s\n", plan, out.data.string);
        freeMem(out.data.string);
    }
    begin(&in, 1, &out);
    printf("begin fora do Premiere: %.60s\n", out.data.string);
    freeMem(out.data.string);
    commit(nullptr, 0, &out);
    printf("commit sem begin: %s\n", out.data.string);
    freeMem(out.data.string);
    return 0;
}
