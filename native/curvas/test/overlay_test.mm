// Dirige o gráfico fora do Premiere: manda eventos de mouse e teclado direto para a view e confere
// as linhas que ele devolveria ao painel. Uso: sh test/overlay.sh
#import "../src/overlay.mm"

static int failures = 0;
static void check(bool ok, const std::string& what) {
    printf("%s %s\n", ok ? "ok   " : "FALHA", what.c_str());
    if (!ok) failures++;
}

static VEGraphView* g;
static NSWindow* win;
const double W = 404, H = 437;

static void picture(const char* file) {
    NSBitmapImageRep* rep = [g bitmapImageRepForCachingDisplayInRect:g.bounds];
    [g cacheDisplayInRect:g.bounds toBitmapImageRep:rep];
    [[rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:@(file) atomically:YES];
}
static std::string take() {
    std::lock_guard<std::mutex> lock(gate);
    std::string r = events;
    events.clear();
    return r;
}
static void load(const char* extra = "", const char* id = "a") {
    std::string text = std::string("n Position\tScale\na 0\ni ") + id + "\nd %\nf 30 0\nu 0.1\n"
        "k 0 0 5 0 0.33333 0 0.33333\nk 1 100 5 0 0.33333 0 0.33333\nk 2 50 5 0 0.33333 0 0.33333\nk 3 200 5 0 0.33333 0 0.33333\n"
        "s 2 0.2 0 0.3 1 Minha curva\n" + extra;
    Model m;
    check(parse(text.c_str(), m), "modelo lido");
    {
        std::lock_guard<std::mutex> lock(gate);
        incoming = m;
        revision++;
    }
    [g adopt];
    [g layoutItems];
    [g fit];
    take();
}
static void refresh() { [g layoutItems]; [g fit]; }
static NSEvent* mouse(NSEventType type, NSPoint p, NSEventModifierFlags mods) {
    return [NSEvent mouseEventWithType:type location:NSMakePoint(p.x, H - p.y) modifierFlags:mods timestamp:0
                          windowNumber:win.windowNumber context:nil eventNumber:0 clickCount:1 pressure:1];
}
static void down(NSPoint p, NSEventModifierFlags m = 0) { refresh(); [g mouseDown:mouse(NSEventTypeLeftMouseDown, p, m)]; }
static void drag(NSPoint p, NSEventModifierFlags m = 0) { [g mouseDragged:mouse(NSEventTypeLeftMouseDragged, p, m)]; }
static void up(NSPoint p, NSEventModifierFlags m = 0) { [g mouseUp:mouse(NSEventTypeLeftMouseUp, p, m)]; refresh(); }
static void click(NSPoint p, NSEventModifierFlags m = 0) { down(p, m); up(p, m); }
static NSPoint center(const std::string& action, int field = -1, int preset = -1) {
    refresh();
    for (const Item& it : g->items)
        if (it.action == action && (field < 0 || it.field == field) && (preset < 0 || it.preset == preset))
            return NSMakePoint(NSMidX(it.rect), NSMidY(it.rect));
    printf("FALHA item %s não existe\n", action.c_str());
    failures++;
    return NSZeroPoint;
}
static std::set<int> set(std::initializer_list<int> l) { return std::set<int>(l); }
static void key(unsigned short code, NSString* chars, NSEventModifierFlags m = 0) {
    NSEvent* e = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint modifierFlags:m timestamp:0 windowNumber:win.windowNumber
                                   context:nil characters:chars charactersIgnoringModifiers:chars isARepeat:NO keyCode:code];
    [g intercept:e];
    refresh();
}
static void type(NSString* s) {
    for (NSUInteger i = 0; i < s.length; i++) key(0, [s substringWithRange:NSMakeRange(i, 1)]);
}
static std::vector<double> numbers(const std::string& line) {       // "w k iv ii ov oi ..." ('-' vira -999)
    std::istringstream in(line.substr(1));
    std::vector<double> r;
    std::string t;
    while (in >> t) r.push_back(t == "-" ? -999 : atof(t.c_str()));
    return r;
}
static bool near(double a, double b, double tol = 0.002) { return std::fabs(a - b) <= tol; }
static int lines(const std::string& s) { return (int)std::count(s.begin(), s.end(), '\n'); }

int main() {
    @autoreleasepool {
        [NSApplication sharedApplication];
        NSApp.activationPolicy = NSApplicationActivationPolicyProhibited;
        win = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, W, H) styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
        g = [[VEGraphView alloc] initWithFrame:NSMakeRect(0, 0, W, H)];
        win.contentView = g;

        // ---------- seleção ----------
        load();
        check(g->data.saved.size() == 1 && g->data.saved[0].index == 2 && g->data.saved[0].name == "Minha curva", "curva salva com índice e nome");
        const NSPoint corner = NSMakePoint(3, g->valueBox.origin.y + 3);
        const NSPoint stop = NSMakePoint([g X:2] + 8, NSMaxY(g->valueBox) - 1);
        down(corner); drag(stop); up(stop);
        check(g->picked == set({0, 1, 2}), "caixa escolhe os keyframes de dentro");
        check(take().empty(), "escolher não grava nada");
        click([g valueKey:3], NSEventModifierFlagShift);
        check(g->picked == set({0, 1, 2, 3}), "Shift+clique acrescenta");
        click([g valueKey:1], NSEventModifierFlagShift);
        check(g->picked == set({0, 2, 3}), "Shift+clique tira");
        click([g valueKey:1]);
        check(g->picked == set({1}), "clique simples escolhe só um");
        const NSPoint a = NSMakePoint([g X:2] - 8, g->valueBox.origin.y + 2), b = NSMakePoint([g X:3] + 8, NSMaxY(g->valueBox) - 1);
        down(a, NSEventModifierFlagShift); drag(b, NSEventModifierFlagShift); up(b, NSEventModifierFlagShift);
        check(g->picked == set({1, 2, 3}), "Shift+caixa acrescenta");
        const NSPoint empty = NSMakePoint([g X:1.5], g->valueBox.origin.y + 3);
        click(empty);
        check(g->picked.empty() && g->manual == 1, "clique no vazio limpa e escolhe o trecho");

        // ---------- botões e presets sobre a seleção ----------
        load("", "b");
        g->picked = set({0, 1, 2});
        click(center("preset", -1, 1));                         // Quad
        std::string out = take();
        std::vector<double> n = numbers(out);
        check(lines(out) == 1 && n.size() == 15, "preset em vários trechos é uma linha só, um keyframe por vez");
        check(n.size() == 15 && n[0] == 0 && n[5] == 1 && n[10] == 2 && near(n[4], 0.45) && near(n[7], 0.45) && near(n[9], 0.45) && near(n[12], 0.45),
              "Quad nos trechos 0-1 e 1-2");
        check(n.size() == 15 && n[1] == -999 && n[13] == -999, "os lados de fora da seleção não mudam");
        g->picked = set({1, 2});
        click(center("easy"));
        out = take(); n = numbers(out);
        check(lines(out) == 1 && n.size() == 10 && n[0] == 1 && n[5] == 2, "Easy ease em todos os escolhidos");
        g->picked = set({0, 1, 2});
        click(center("linear"));
        check(take() == "L 0 1 2\n", "Linear em todos os escolhidos");
        load("", "c");
        g->picked = set({1, 3});
        click(center("hold"));
        check(take() == "H 1\n", "Hold ignora o último keyframe");

        // ---------- teclas no arrasto ----------
        check(!g->join, "Join começa desligado");
        g->join = true;
        load("", "d");
        g->picked = set({1});
        refresh();
        NSPoint h = [g handlePoint:1 out:true speed:false];
        const double third = [g X:1 + 1.0 / 3];
        NSPoint to = NSMakePoint(third + 3, h.y - 40);
        down(h); drag(to); up(to);
        out = take(); n = numbers(out);
        check(n.size() == 5 && near(n[4], 1.0 / 3, 1e-4), "com Snap a alça gruda em 33%");
          check(n.size() == 5 && near(n[1], n[3]) && n[3] > 1, "com Join os dois lados ficam com a mesma velocidade");
        const double vel = n.size() == 5 ? n[3] : 0;
        load("", "e");
        g->picked = set({1});
        g->data.keys[1].ov = g->data.keys[1].iv = vel;
        h = [g handlePoint:1 out:true speed:false];
        to = NSMakePoint([g X:1.7], h.y + 60);
        down(h); drag(to, NSEventModifierFlagShift); up(to, NSEventModifierFlagShift);
        out = take(); n = numbers(out);
        check(n.size() == 5 && near(n[3], vel) && near(n[4], 0.7, 0.01), "Shift trava a velocidade e muda só o comprimento");
        load("", "f");
        g->picked = set({1});
        h = [g handlePoint:1 out:true speed:false];
        to = NSMakePoint(third + 3, h.y - 4);
        down(h); drag(to, NSEventModifierFlagCommand); up(to, NSEventModifierFlagCommand);
        out = take(); n = numbers(out);
        check(n.size() == 5 && n[4] > 1.0 / 3 + 0.005 && std::fabs(n[3]) > 0.5, "⌘ arrasta sem grudar");
        load("", "g");
        g->picked = set({1});
        h = [g handlePoint:1 out:true speed:false];
        to = NSMakePoint([g X:1.5], h.y - 40);
        down(h); drag(to, NSEventModifierFlagOption); up(to, NSEventModifierFlagOption);
        out = take(); n = numbers(out);
        check(n.size() == 5 && n[1] == -999 && n[2] == -999 && n[3] > 1, "Option mexe só neste lado, mesmo com Join");
        load("", "g2");
        g->picked = set({1});
        h = [g handlePoint:1 out:true speed:false];
        down(h); drag(NSMakePoint([g X:1.5], h.y - 40)); drag(NSMakePoint([g X:1.6], h.y - 40), NSEventModifierFlagOption); up(h, NSEventModifierFlagOption);
        n = numbers(take());
        check(n.size() == 5 && n[1] == -999, "apertar Option no meio do arrasto devolve o outro lado");
        load("", "h");
        g->picked = set({1});
        h = [g handlePoint:1 out:true speed:false];
        down(h); up(h);
        check(take().empty(), "clicar numa alça sem arrastar não grava");

        // ---------- valores digitados ----------
        load("", "i");
        check(g->items.size() > 0 && g->picked.empty(), "nada escolhido no começo");
        g->picked = set({1});
        click(center("value", 2));
        check(g->editing == 2, "clicar no número abre a digitação");
        type(@"75,5");
        check(g->typed == "75,5", "digita com vírgula");
        key(36, @"\r");
        out = take(); n = numbers(out);
        check(g->editing < 0 && n.size() == 5 && n[0] == 1 && n[1] == -999 && near(n[4], 0.755), "Enter grava a influência de saída");
        click(center("value", 1));
        type(@"120");
        key(36, @"\r");
        out = take(); n = numbers(out);
          check(n.size() == 5 && near(n[1], 120) && near(n[3], 120), "velocidade com Join vale para os dois lados");
        g->join = false;
        click(center("value", 3));
        type(@"-40");
        key(76, @"\r");
        out = take(); n = numbers(out);
        check(n.size() == 5 && n[1] == -999 && near(n[3], -40), "sem Join só o lado digitado; negativo e Enter do numérico");
        g->join = true;
        g->picked = set({1, 2});
        click(center("value", 0));
        type(@"50x");
        key(51, @"\x7f");
        type(@"0");
        check(g->typed == "50", "letras não entram e apagar funciona");
        key(36, @"\r");
        out = take(); n = numbers(out);
        check(lines(out) == 1 && n.size() == 10 && near(n[2], 0.5) && near(n[7], 0.5), "vários escolhidos recebem o mesmo valor");
        click(center("value", 0));
        type(@"10");
        key(53, @"\x1b");
        check(g->editing < 0 && take().empty(), "Esc cancela");
        click(center("value", 0));
        key(48, @"\t");
        check(g->editing == 1, "Tab vai para o próximo campo");
        key(48, @"\t"); key(48, @"\t"); key(48, @"\t");
        check(g->editing == 0, "Tab dá a volta");
        type(@"..");
        key(36, @"\r");
        check(take().empty() && g->data.note == "Número inválido.", "número inválido não grava");
        click(center("value", 0));
        type(@"500");
        key(36, @"\r");
        n = numbers(take());
        check(n.size() == 10 && near(n[2], 1.0), "influência fica no máximo em 100%");
        click(center("value", 0));
        key(6, @"z", NSEventModifierFlagCommand);
        check(g->editing < 0, "⌘Z encerra a digitação e segue para o Premiere");
        g->picked = set({0});
        refresh();
        bool enabled = true;
        [g fieldText:0 enabled:enabled];
        check(!enabled, "o primeiro keyframe não tem entrada");

        load("b 1\n", "j");                                     // Posição: o progresso não passa do alvo
        g->picked = set({1});
        click(center("value", 3));
        type(@"9999");
        key(36, @"\r");
        n = numbers(take());
        check(n.size() == 5 && near(n[3], 50 / (0.33333 * 1), 0.5), "na Posição a velocidade tem teto");

        // ---------- menu do botão direito ----------
        load("", "k");
        NSPoint saved = NSZeroPoint;
        for (const Item& it : g->items)
            if (it.saved == 0) saved = NSMakePoint(NSMidX(it.rect), NSMidY(it.rect));
        [g rightMouseDown:mouse(NSEventTypeRightMouseDown, saved, 0)];
        check(g->menuOpen && g->menuRows.size() == 3 && g->menuRows[0].action == "del 2", "menu na curva salva: apagar, exportar, importar");
        check(NSMaxX(g->menuRect) <= W && NSMaxY(g->menuRect) <= H, "o menu cabe no gráfico");
        click(NSMakePoint(NSMidX(g->menuRows[1].rect), NSMidY(g->menuRows[1].rect)));
        check(!g->menuOpen && take() == "export\n", "Exportar avisa o painel");
        click(center("save"), NSEventModifierFlagControl);
        check(g->menuOpen && g->menuRows.size() == 2, "Control+clique no + abre importar e exportar");
        click(NSMakePoint(5, H - 5));
        check(!g->menuOpen && take().empty(), "clicar fora fecha o menu");
        [g rightMouseDown:mouse(NSEventTypeRightMouseDown, center("save"), 0)];
        click(NSMakePoint(NSMidX(g->menuRows[1].rect), NSMidY(g->menuRows[1].rect)));
        check(take() == "import\n", "Importar avisa o painel");

        // ---------- topo enxuto ----------
        auto rows = [&]() {                                     // quantas fileiras há acima da régua
            refresh();
            std::set<int> ys;
            for (const Item& it : g->items)
                if (it.field < 0 && NSMaxY(it.rect) <= g->ruler.origin.y && it.action != "close") ys.insert((int)it.rect.origin.y);
            return (int)ys.size();
        };
        auto row = [&](const std::string& label) {
            for (const Item& r : g->menuRows)
                if (r.label.rfind(label, 0) == 0) return NSMakePoint(NSMidX(r.rect), NSMidY(r.rect));
            printf("FALHA linha %s não existe\n", label.c_str());
            failures++;
            return NSZeroPoint;
        };
        load("", "m1");
        check(rows() == 3, "no painel estreito o topo tem três fileiras");
        [g setFrameSize:NSMakeSize(351, H)];
        check(rows() == 3, "três fileiras com 351 de largura");
        [g setFrameSize:NSMakeSize(300, H)];
        auto buttonRows = [&]() {                               // abas e botões, sem as miniaturas
            refresh();
            std::set<int> ys;
            for (const Item& it : g->items)
                if (it.field < 0 && it.preset < 0 && it.saved < 0 && it.action != "save" && it.action != "close" && NSMaxY(it.rect) <= g->ruler.origin.y)
                    ys.insert((int)it.rect.origin.y);
            return (int)ys.size();
        };
        check(buttonRows() == 2, "com 300 de largura os botões seguem numa fileira");
        check(g->presetsInMenu, "muito estreito: Presets vai para o ⋯");
        click(center("more"));
        check(g->menuRows.size() == 6, "⋯ com Presets");
        click(row("Presets"));
        check(!g->showPresets && rows() == 2, "esconder as curvas prontas pelo ⋯");
        g->showPresets = true;
        [g setFrameSize:NSMakeSize(W, H)];
        click(center("more"));
        check(g->menuOpen && g->menuRows.size() == 5, "⋯ abre Join, Snap, Fit, copiar e colar");
        click(row("Snap"));
        check(!g->menuOpen && !g->snap && take().empty(), "Snap pelo ⋯ desliga sem avisar o painel");
        click(center("more")); click(row("Copy ease"));
        check(g->hasCopy, "copiar pelo ⋯");
        take();
        click(center("more")); click(row("Paste ease"));
        check(lines(take()) == 1, "colar pelo ⋯ grava");
        g->snap = true;

        load("g 0 1\n", "m2");                                  // só velocidade
        refresh();
        check(NSIsEmptyRect(g->valueBox) && g->speedBox.size.height > 250, "só velocidade ocupa a área toda");
        click([g speedKey:1 out:false]);
        check(g->picked == set({1}), "sem o de valor, o clique no de velocidade escolhe o keyframe");
        const NSPoint pull = [g handlePoint:1 out:true speed:true];
        down(pull); drag(NSMakePoint(pull.x + 20, pull.y - 30)); up(NSMakePoint(pull.x + 20, pull.y - 30));
        check(lines(take()) == 1, "arrastar a alça no de velocidade grava");
        load("g 1 0\n", "m3");
        refresh();
        check(NSIsEmptyRect(g->speedBox) && g->valueBox.size.height > 250, "só valor ocupa a área toda");
        load("g 0 0\n", "m4");
        refresh();
        check(!NSIsEmptyRect(g->speedBox), "nunca fica sem nenhum gráfico");

        // ---------- alças da velocidade, como no After Effects: metade da influência ----------
        auto pair = [&](const char* id, double oi, double ii) {
            Model m;
            const std::string text = std::string("n Position\na 0\ni ") + id + "\nf 30 0\n"
                "k 0 0 5 0 0.33333 0 " + std::to_string(oi) + "\nk 1 100 5 0 " + std::to_string(ii) + " 0 0.33333\n";
            parse(text.c_str(), m);
            { std::lock_guard<std::mutex> lock(gate); incoming = m; revision++; }
            [g adopt]; refresh(); take();
        };
        auto going = [&] { return [g handlePoint:0 out:true speed:true]; };
        auto coming = [&] { return [g handlePoint:1 out:false speed:true]; };
        auto pull2 = [&](NSPoint from, double x) { down(from); drag(NSMakePoint(x, from.y)); up(NSMakePoint(x, from.y)); return numbers(take()); };
        const bool snapped = g->snap;
        g->snap = false;
        pair("c1", 1.0 / 3, 1);
        check(near(going().x, [g X:1.0 / 6], 0.01) && near(coming().x, [g X:0.5], 0.01), "33% fica a 1/6 do trecho e 100% no meio");
        check(near([g handlePoint:0 out:true speed:false].x, [g X:1.0 / 3], 0.01) && near([g handlePoint:1 out:false speed:false].x, [g X:0], 0.01),
              "no de valor a alça continua com o tamanho inteiro");
        pair("c2", 0.8, 0.8);
        check(going().x < coming().x && std::fabs(going().y - coming().y) < 0.01, "80% dos dois lados não se cruzam");
        std::vector<double> w = pull2(going(), [g X:0.95]);
        check(w.size() == 5 && near(w[4], 1, 1e-6) && near(going().x, [g X:0.5], 0.01), "puxar além do meio para em 100%");
        w = pull2(coming(), [g X:0.05]);
        check(w.size() == 5 && near(w[2], 1, 1e-6) && near(coming().x, [g X:0.5], 0.01), "o outro lado também para no meio");
        w = pull2(going(), [g X:0.9]);
        check(w.size() == 5 && w[0] == 1 && near(w[2], 0.2, 0.01), "as duas no meio: puxar para a direita pega a da direita");
        pair("c3", 1, 1);
        w = pull2(going(), [g X:0.1]);
        check(w.size() == 5 && w[0] == 0 && near(w[4], 0.2, 0.01), "as duas no meio: puxar para a esquerda pega a da esquerda");
        g->snap = true;
        pair("c4", 0.5, 0.5);
        w = pull2(going(), [g X:1.0 / 6] + 3);
        check(w.size() == 5 && near(w[4], 1.0 / 3, 1e-4), "o encaixe em 33% fica no lugar certo");
        g->snap = snapped;
        pair("c5", 0.33333, 1);
        picture("build/speed_ae_1.png");
        pair("c6", 0.828, 0.884);
        picture("build/speed_ae_2.png");

        // ---------- várias propriedades escolhidas no Effect Controls ----------
        load("", "multi");
        check(ovl::also().empty(), "começa valendo só para a propriedade mostrada");
        g->picked = set({0, 1}); g->also = set({1});
        click(center("easy"));
        check(take() == "e easy\n", "Easy ease com mais de uma propriedade vai para todas");
        click(center("preset", -1, 1));
        check(take() == "e curve 0.45 0 0.55 1\n", "curva pronta vai para todas");
        g->hasCopy = true; g->copied = {0.1, 0, 0.2, 1};
        [g toolbar:"paste"];
        check(take() == "e curve 0.1 0 0.2 1\n", "Paste ease vai para todas");
        refresh();
        bool ring = false;
        for (const Item& it : g->items) if (it.action == "tab 1") ring = it.ring && !it.on;
        check(ring, "a aba da outra propriedade fica marcada");
        picture("build/varias.png");
        click([g valueKey:1]);
        check(g->also == set({1}) && g->picked == set({1}), "escolher um keyframe no gráfico não solta a outra propriedade");
        click(NSMakePoint([g X:1.5], g->valueBox.origin.y + 3));
        check(g->also == set({1}) && g->picked == set({1, 2}), "clicar no trecho escolhe as duas pontas dele, com a outra junto");
        const bool grid = g->snap;
        g->snap = g->join = false;
        auto tail = [&] { const std::string line = take(); const size_t at = line.find(" & "); return at == std::string::npos ? "sem as outras: " + line : line.substr(at); };
        auto expect = [&](const std::string& want, const std::string& what) { const std::string got = tail(); check(got == want, what + (got == want ? "" : " — veio " + got)); };
        NSPoint arm = [g handlePoint:1 out:true speed:true];
        down(arm); drag(NSMakePoint([g X:1.4], arm.y)); up(NSMakePoint([g X:1.4], arm.y));
        expect(" & o 0 0.8 0 1\n", "arrastar a alça leva as outras junto: lado, influência e velocidade em proporção");
        arm = [g handlePoint:0 out:true speed:true];
        down(arm); drag(NSMakePoint([g X:0.25], arm.y), NSEventModifierFlagShift); up(NSMakePoint([g X:0.25], arm.y), NSEventModifierFlagShift);
        check(tail() == " & o 0 0.5 - 0\n" && g->also == set({1}), "com Shift só a influência, e vale também para keyframe fora da seleção");
        g->snap = grid;
        load("", "multi2");
        g->picked = set({1}); g->also = set({1});
        click(center("value", 0)); type(@"80"); key(36, @"\r");
        expect(" & i 0 0.8 - 1\n", "influência digitada vai para as outras");
        click(center("value", 3)); type(@"0"); key(36, @"\r");
        expect(" & o 0 - 0 1\n", "velocidade digitada também");
        g->also.clear();
        arm = [g handlePoint:1 out:true speed:true];
        down(arm); drag(NSMakePoint(arm.x + 12, arm.y)); up(NSMakePoint(arm.x + 12, arm.y));
        check(take().find('&') == std::string::npos, "sem outra propriedade escolhida, só ela muda");

        // ---------- desenho ----------
        g->picked = set({1, 2});
        g->boxing = true; g->boxFrom = NSMakePoint(20, 150); g->boxTo = NSMakePoint(200, 300);
        [g openMenu:NSMakePoint(300, 90) saved:0];
        picture("build/overlay_test.png");
        g->boxing = false;

        // ---------- idioma ----------
        lang::file() = [NSTemporaryDirectory() stringByAppendingPathComponent:@"ve_hub_idioma.json"];
        auto choose = [&](NSString* json) { [json writeToFile:lang::file() atomically:YES encoding:NSUTF8StringEncoding error:nil]; return lang::refresh(); };
        load("", "lang");
        auto hint = [&](const std::string& action) {
            refresh();
            for (const Item& it : g->items) if (it.action == action) return it.hint;
            return std::string();
        };
        check(hint("close") == "Fecha o gráfico", "começa em português");
        check(choose(@"{\"tab\": \"curves\", \"lang\": \"en\"}") && hint("close") == "Closes the graph", "o EN do Hub troca o gráfico");
        check(!lang::refresh() && lang::english(), "sem mudança no arquivo não troca de novo");
        check(!choose(@"{\"lang\": \"p") && lang::english(), "arquivo pela metade é ignorado");
        std::string odd;
        for (const Item& it : g->items) for (unsigned char ch : it.hint) if (ch == 0xc3) odd = it.hint;
        check(odd.empty(), "nenhuma dica ficou em português " + odd);
        [g rightMouseDown:mouse(NSEventTypeRightMouseDown, center("save"), 0)];
        check(g->menuRows.size() == 2 && g->menuRows[0].label == "Export saved curves…", "menu em inglês");
        click(NSMakePoint(5, H - 5));
        take();
        picture("build/grafico_en.png");
        check(choose(@"{\"tab\": \"curves\", \"lang\": \"pt\"}") && hint("close") == "Fecha o gráfico", "volta para português");
        picture("build/grafico_pt.png");
        // ---------- o aviso não cobre o gráfico ----------
        choose(@"{\"tab\": \"curves\", \"lang\": \"en\"}");
        const NSRect full = g.frame;
        for (NSSize size : {NSMakeSize(300, 463), NSMakeSize(404, 437), NSMakeSize(640, 300)}) {
            [g setFrame:NSMakeRect(0, 0, size.width, size.height)];
            load("q Applies to the 2 selected properties.\nb 1\n", "aviso");
            g->picked = set({0, 3}); g->also = set({1});
            refresh();
            const NSRect room = [g noteRoom];
            bool clear = room.size.width > 100 && NSMaxX(room) <= size.width && NSMaxY(room) <= size.height;
            clear = clear && !NSIntersectsRect(room, g->valueBox) && !NSIntersectsRect(room, g->speedBox);
            for (const Item& it : g->items) clear = clear && !NSIntersectsRect(room, it.rect);
            check(clear, "aviso fora do gráfico e dos números em " + std::to_string((int)size.width) + "x" + std::to_string((int)size.height));
            picture(("build/aviso_" + std::to_string((int)size.width) + ".png").c_str());
        }
        [g setFrame:full];
        // ---------- Quicar no gráfico: quem grava é o modo nativo ----------
        auto preset = [&](const std::string& name) {
            refresh();
            for (const Item& it : g->items) if (it.preset >= 0 && it.hint == name) return it.preset;
            return -1;
        };
        load("b 1\n", "painel");
        check(preset("Bounce") < 0 && preset("Overshoot") < 0, "sem o modo nativo, a Position não oferece curva com keyframe no meio");
        std::string sent;
        nativeAction = [&](const std::string& e) { sent += e + "\n"; };
        auto press = [&](const std::string& name) {
            sent.clear();
            const int i = preset(name);
            check(i >= 0, name + " está nas curvas prontas");
            click(center("preset", -1, i));
            [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.05]];
            return sent;
        };
        load("b 1\n", "nativo");
        g->manual = 1;
        check(press("Bounce") == "e bounce\n" && g->picked == set({1, 2}), "Quicar vai para o modo nativo com o trecho escolhido");
        check(press("Elastic") == "e elastic\n", "Elástico também");
        check(press("Overshoot").rfind("e curve 0.34 1.56", 0) == 0, "na Position, passar do ponto também");
        check(press("Quad").rfind("w ", 0) == 0, "curva comum segue como antes");
        load("z 1\n", "quicado");
        g->picked = set({0, 3});
        check(press("Quad").rfind("e curve 0.45", 0) == 0, "por cima de um Quicar, a curva comum troca o trecho inteiro");
        nativeAction = nullptr;
        [NSFileManager.defaultManager removeItemAtPath:lang::file() error:nil];
    }
    printf("%d falha(s)\n", failures);
    return failures ? 1 : 0;
}
