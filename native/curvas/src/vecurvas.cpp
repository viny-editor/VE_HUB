// VE_CURVAS: biblioteca carregada pelo ExtendScript (ExternalObject) para dentro do Premiere.
// Lê e grava o ease bezier dos keyframes; a gravação entra no desfazer.
#include <unistd.h>
#include <cstdio>
#include "ease.h"
#include "es.h"
#include "symbols.h"
#include "writer.h"

#define VE_VERSION "1.2"

static char kSignatures[] = "ping,symbol_s,check,arm_s,result,begin_s,stage_s,staged,commit,cancel,inspect_s,inspected,ovShow_s,ovPoll,ovHide,ovWhere,mkShow_s,mkPoll,mkHide,mkWhere,natStart,natStop,natGraph_s,natPick_s,natAct_s,natParams,natStatus,natPress_s,natEase_s,natForce_s";

ES_API long ESGetVersion() { return 1; }
ES_API char* ESInitialize(const TaggedData*, long) { return kSignatures; }
ES_API void ESTerminate() {}
ES_API void ESFreeMem(void* p) { free(p); }

ES_API long ping(TaggedData*, long, TaggedData* out) {
    MainImage img = mainImage();
    char buf[200];
    snprintf(buf, sizeof buf, "VE_CURVAS %s pid=%d simbolos=%u", VE_VERSION, getpid(), img.ok ? img.count : 0);
    return retString(out, buf);
}

// Diz se uma função do Premiere existe e onde está.
ES_API long symbol(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    uintptr_t a = findSymbol(mainImage(), argv[0].data.string);
    char buf[40];
    snprintf(buf, sizeof buf, "0x%llx", (unsigned long long)a);
    return retString(out, buf);
}

// Só confere se dá para interceptar nesta versão. Não escreve nada.
ES_API long check(TaggedData*, long, TaggedData* out) {
    std::string error = ease::locate();
    if (error.empty()) error = writer::locate();
    return retString(out, error.empty() ? "ok" : error);
}

// arm("ticks,ticks,..."): a próxima chamada de getValueAtKey lê o ease desses tempos.
ES_API long arm(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    std::vector<int64_t> times;
    for (const char* p = argv[0].data.string; *p && times.size() < 64;) {
        char* end = nullptr;
        long long t = strtoll(p, &end, 10);
        if (end == p) break;
        times.push_back(t);
        p = *end == ',' ? end + 1 : end;
    }
    if (times.empty()) return kESErrBadArgumentList;
    ease::wanted = times;
    ease::output.clear();
    std::string error = ease::install(&ease::readWanted);
    return retString(out, error.empty() ? "armado" : error);
}

// Devolve o que foi lido e garante que a tabela voltou ao original.
ES_API long result(TaggedData*, long, TaggedData* out) {
    const bool restored = ease::remove();
    const bool called = ease::wanted.empty();
    ease::wanted.clear();
    ease::pending = nullptr;
    std::string r = called ? ease::output : "getValueAtKey nao passou pela interceptacao\n";
    r += restored ? "tabela restaurada" : "ATENCAO: tabela NAO restaurada";
    return retString(out, r);
}

// ---------- gravação ----------
// begin("nome no desfazer"), depois para cada parâmetro: stage(plano) + p.getValueAtKey(k) +
// staged(); por fim commit(). Qualquer erro: cancel() e nada é gravado.
ES_API long begin(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    return retString(out, writer::begin(argv[0].data.string));
}

ES_API long stage(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    std::string error = writer::parse(argv[0].data.string);
    writer::stageResult = "getValueAtKey nao passou pela interceptacao";
    if (error.empty()) error = ease::install(&writer::onParam);
    return retString(out, error.empty() ? "armado" : error);
}

ES_API long staged(TaggedData*, long, TaggedData* out) {
    ease::pending = nullptr;
    if (!ease::remove()) return retString(out, "ATENCAO: tabela NAO restaurada");
    return retString(out, writer::stageResult);
}

ES_API long commit(TaggedData*, long, TaggedData* out) { return retString(out, writer::commit()); }

ES_API long cancel(TaggedData*, long, TaggedData* out) {
    ease::pending = nullptr;
    ease::remove();
    writer::cancel();
    return retString(out, "ok");
}

// inspect("t1 t2 t3 …") + p.getValueAtKey(k) + inspected(): os keyframes do parâmetro.
ES_API long inspect(TaggedData* argv, long argc, TaggedData* out) {
    if (argc != 1 || argv[0].type != kTypeString) return kESErrBadArgumentList;
    std::istringstream in(argv[0].data.string);
    std::vector<int64_t> ticks;
    for (long long t = 0; in >> t;) ticks.push_back(t);
    if (ticks.size() < 2 || ticks.size() > 500 || !in.eof()) return kESErrBadArgumentList;
    std::string error = writer::locate();
    writer::inspectTicks = ticks;
    writer::inspectResult = "getValueAtKey nao passou pela interceptacao";
    if (error.empty()) error = ease::install(&writer::onInspect);
    return retString(out, error.empty() ? "armado" : error);
}

ES_API long inspected(TaggedData*, long, TaggedData* out) {
    ease::pending = nullptr;
    if (!ease::remove()) return retString(out, "ATENCAO: tabela NAO restaurada");
    return retString(out, writer::inspectResult);
}
