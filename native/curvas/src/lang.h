// Idioma dos textos desenhados pela biblioteca: o PT | EN do topo do Hub ("lang" em hub.json).
// Só na thread principal. O que volta para o painel continua em português: lá quem traduz é o i18n.js.
#pragma once
#import <Foundation/Foundation.h>
#include <sys/stat.h>

namespace lang {
inline bool& english() { static bool on = false; return on; }
inline NSString* __strong& file() {
    static NSString* __strong path = [NSHomeDirectory() stringByAppendingPathComponent:@"Library/Application Support/VE_HUB/hub.json"];
    return path;
}
// relê o arquivo só quando ele mudou; true quando o idioma trocou nesta chamada (o gráfico, o modo
// nativo e a marcação chamam: para saber se já redesenhou, cada um compara com o que mostrou)
inline bool refresh() {
    static timespec stamp{0, 0};
    struct stat st;
    if (stat(file().fileSystemRepresentation, &st) != 0) return false;
    if (st.st_mtimespec.tv_sec == stamp.tv_sec && st.st_mtimespec.tv_nsec == stamp.tv_nsec) return false;
    NSData* data = [NSData dataWithContentsOfFile:file()];
    id json = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
    if (![json isKindOfClass:NSDictionary.class]) return false;      // o Hub está gravando: fica para a próxima
    stamp = st.st_mtimespec;
    const bool on = [json[@"lang"] isEqual:@"en"];
    if (on == english()) return false;
    english() = on;
    return true;
}
}  // namespace lang

inline const char* tr(const char* pt, const char* en) { return lang::english() ? en : pt; }
