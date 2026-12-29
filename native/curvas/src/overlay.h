// O gráfico de overlay.mm visto pelo modo nativo (native.mm): os dados entram no mesmo formato
// do ovShow e as ações do usuário voltam por uma função, sem passar pelo painel. Só na thread principal.
#pragma once
#import <Cocoa/Cocoa.h>
#include <functional>
#include <set>
#include <string>

namespace ovl {
void native(std::function<void(const std::string&)> action);
void update(const std::string& model);
// sobre `area`; com `follow`, o tempo do gráfico é o da régua do Effect Controls (t0..t1, segundos)
void place(NSWindow* owner, NSRect area, bool follow, double t0, double t1);
void forget();
void hide();
std::set<int> picked();
void pick(const std::set<int>& keys);
std::string status();
bool press(const std::string& action);
}
