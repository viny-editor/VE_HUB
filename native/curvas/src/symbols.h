// Localiza funções do executável principal pelo nome, lendo a tabela de símbolos já mapeada
// na memória. Só leitura: não altera nada no processo.
#pragma once
#include <mach-o/dyld.h>
#include <mach-o/loader.h>
#include <mach-o/nlist.h>
#include <cstdint>
#include <cstring>

struct MainImage {
    intptr_t slide = 0;
    const nlist_64* syms = nullptr;
    const char* strings = nullptr;
    uint32_t count = 0;
    bool ok = false;
};

inline MainImage mainImage() {
    MainImage img;
    for (uint32_t i = 0; i < _dyld_image_count(); i++) {
        const auto* h = reinterpret_cast<const mach_header_64*>(_dyld_get_image_header(i));
        if (!h || h->magic != MH_MAGIC_64 || h->filetype != MH_EXECUTE) continue;
        img.slide = _dyld_get_image_vmaddr_slide(i);
        const symtab_command* st = nullptr;
        const segment_command_64* linkedit = nullptr;
        const auto* p = reinterpret_cast<const uint8_t*>(h + 1);
        for (uint32_t c = 0; c < h->ncmds; c++) {
            const auto* lc = reinterpret_cast<const load_command*>(p);
            if (lc->cmd == LC_SYMTAB) st = reinterpret_cast<const symtab_command*>(lc);
            if (lc->cmd == LC_SEGMENT_64) {
                const auto* sg = reinterpret_cast<const segment_command_64*>(lc);
                if (strcmp(sg->segname, SEG_LINKEDIT) == 0) linkedit = sg;
            }
            p += lc->cmdsize;
        }
        if (!st || !linkedit) return img;
        const uint8_t* base = reinterpret_cast<const uint8_t*>(img.slide + linkedit->vmaddr - linkedit->fileoff);
        img.syms = reinterpret_cast<const nlist_64*>(base + st->symoff);
        img.strings = reinterpret_cast<const char*>(base + st->stroff);
        img.count = st->nsyms;
        img.ok = true;
        return img;
    }
    return img;
}

// `name` é o nome "mangled" como aparece no nm (com o _ inicial). Devolve 0 se não achar.
inline uintptr_t findSymbol(const MainImage& img, const char* name) {
    if (!img.ok) return 0;
    for (uint32_t i = 0; i < img.count; i++) {
        const nlist_64& n = img.syms[i];
        if ((n.n_type & N_STAB) || (n.n_type & N_TYPE) != N_SECT) continue;
        if (strcmp(img.strings + n.n_un.n_strx, name) == 0) return img.slide + n.n_value;
    }
    return 0;
}

// Primeiro símbolo que começa com `prefix` (e contém `part`), sem as variantes .cold/.island.
inline uintptr_t findPrefix(const MainImage& img, const char* prefix, const char* part = "") {
    if (!img.ok) return 0;
    const size_t len = strlen(prefix);
    for (uint32_t i = 0; i < img.count; i++) {
        const nlist_64& n = img.syms[i];
        if ((n.n_type & N_STAB) || (n.n_type & N_TYPE) != N_SECT) continue;
        const char* name = img.strings + n.n_un.n_strx;
        if (strncmp(name, prefix, len) == 0 && !strchr(name, '.') && strstr(name, part)) return img.slide + n.n_value;
    }
    return 0;
}

// Nome do símbolo que começa exatamente em `address`, ou "?".
inline const char* nameAt(const MainImage& img, uintptr_t address) {
    if (!img.ok) return "?";
    for (uint32_t i = 0; i < img.count; i++) {
        const nlist_64& n = img.syms[i];
        if ((n.n_type & N_STAB) || (n.n_type & N_TYPE) != N_SECT) continue;
        if (img.slide + n.n_value == address) return img.strings + n.n_un.n_strx;
    }
    return "?";
}
