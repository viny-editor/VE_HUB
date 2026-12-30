// Testa fora do Premiere a parte do modo nativo que não depende dele: ligar e desligar, avisos, curvas
// salvas e idioma. Uso: sh test/native.sh (usa uma pasta de dados temporária, nunca a do usuário)
#import "../src/native.mm"

static int failures = 0;
static void check(bool ok, const std::string& what) {
    printf("%s %s\n", ok ? "ok   " : "FALHA", what.c_str());
    if (!ok) failures++;
}
static void spin(double s) { [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:s]]; }

int main() {
    @autoreleasepool {
        [NSApplication sharedApplication];
        NSString* home = NSHomeDirectory();
        if (![home containsString:@"ve_native_test"]) { puts("FALHA pasta de dados de verdade: use test/native.sh"); return 1; }
        auto choose = [&](NSString* l) {
            [[NSString stringWithFormat:@"{\"tab\": \"curves\", \"lang\": \"%@\"}", l] writeToFile:lang::file() atomically:YES encoding:NSUTF8StringEncoding error:nil];
            spin(0.4);
        };
        start();
        spin(0.3);
        check(started && [buttonView.toolTip isEqual:@"Curvas VE_HUB"], "liga em português sem o hub.json");
        choose(@"en");
        check([buttonView.toolTip isEqual:@"VE_HUB curves"], "o botão acompanha o EN com o Premiere aberto");
        pr::Scene empty;
        check(model(empty).find("m Select a clip with 2 or more keyframes.\n") != std::string::npos, "aviso de seleção em inglês");
        const double c[4] = {0.2, 0, 0.3, 1};
        keepCurve(c);
        check(note == "Curve saved: Graph 1", "salvar curva em inglês: " + note);
        NSURL* file = [NSURL fileURLWithPath:[home stringByAppendingPathComponent:@"x.vecurves"]];
        exportTo(file);
        check(note == "1 curve(s) exported.", "exportar: " + note);
        importFrom(file);
        check(note == "0 curve(s) imported, 1 already there.", "importar: " + note);
        deleteCurve(0);
        check(note == "Curve deleted: Graph 1", "apagar: " + note);
        choose(@"pt");
        check([buttonView.toolTip isEqual:@"Curvas VE_HUB"] && note.empty(), "volta para português e limpa o aviso antigo");
        // a marcação do monitor também relê o idioma: quem chega primeiro não pode esconder a troca do gráfico
        [@"{\"lang\": \"en\"}" writeToFile:lang::file() atomically:YES encoding:NSUTF8StringEncoding error:nil];
        lang::refresh();
        spin(0.4);
        check([buttonView.toolTip isEqual:@"VE_HUB curves"], "acompanha a troca mesmo com a marcação do monitor aberta");
        choose(@"pt");
        keepCurve(c);
        check(note == "Curva salva: Gráfico 1", "salvar curva em português: " + note);
        stop();
        spin(0.2);
        check(!started, "desliga");
        start();
        spin(0.2);
        check(started, "liga de novo");
        stop();
    }
    printf("%d falha(s)\n", failures);
    return failures ? 1 : 0;
}
