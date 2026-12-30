// Dirige a marcação do monitor fora do Premiere: manda eventos de mouse para a view e confere as
// linhas que ela devolveria ao painel. Uso: sh test/monitor.sh
#import "../src/monitor.mm"

static int failures = 0;
static void check(bool ok, const std::string& what) {
    printf("%s %s\n", ok ? "ok   " : "FALHA", what.c_str());
    if (!ok) failures++;
}
static VEMonitorView* g;
static NSWindow* win;
static double W = 679, H = 386;

static std::string take() {
    std::lock_guard<std::mutex> lock(gate);
    std::string r = events;
    events.clear();
    return r;
}
static void load(const std::string& text) {
    Scene s;
    check(parse(text.c_str(), s), "modelo lido");
    {
        std::lock_guard<std::mutex> lock(gate);
        incoming = s;
        revision++;
    }
    [g adopt];
    [g layoutBar];
}
static NSEvent* mouse(NSEventType type, NSPoint p) {
    return [NSEvent mouseEventWithType:type location:NSMakePoint(p.x, H - p.y) modifierFlags:0 timestamp:0 windowNumber:win.windowNumber
                               context:nil eventNumber:0 clickCount:1 pressure:1];
}
static void down(NSPoint p) { [g mouseDown:mouse(NSEventTypeLeftMouseDown, p)]; }
static void drag(NSPoint p) { [g mouseDragged:mouse(NSEventTypeLeftMouseDragged, p)]; }
static void up(NSPoint p) { [g mouseUp:mouse(NSEventTypeLeftMouseUp, p)]; [g layoutBar]; }
static void click(NSPoint p) { down(p); up(p); }
static const Button* button(const std::string& action) {
    [g layoutBar];
    for (const Button& b : g->buttons)
        if (b.action == action) return &b;
    printf("FALHA botão %s não existe\n", action.c_str());
    failures++;
    return &g->buttons[0];
}
static void press(const std::string& action) { const NSRect r = button(action)->rect; click(NSMakePoint(NSMidX(r), NSMidY(r))); }
static std::vector<double> numbers(const std::string& line) {
    std::istringstream in(line.substr(line.find(' ') + 1));
    std::vector<double> r;
    double x;
    while (in >> x) r.push_back(x);
    return r;
}
static bool near(double a, double b, double tol = 0.002) { return std::fabs(a - b) <= tol; }
static void picture(const char* file) {
    NSBitmapImageRep* rep = [g bitmapImageRepForCachingDisplayInRect:g.bounds];
    // um fundo que imita o vídeo, para ver o contraste
    NSImage* all = [[NSImage alloc] initWithSize:g.bounds.size];
    [g cacheDisplayInRect:g.bounds toBitmapImageRep:rep];
    [all lockFocus];
    [[NSGradient.alloc initWithStartingColor:[NSColor colorWithWhite:0.85 alpha:1] endingColor:[NSColor colorWithWhite:0.15 alpha:1]] drawInRect:g.bounds angle:-90];
    [rep drawInRect:g.bounds fromRect:NSZeroRect operation:NSCompositingOperationSourceOver fraction:1 respectFlipped:YES hints:nil];
    [all unlockFocus];
    NSBitmapImageRep* flat = [NSBitmapImageRep imageRepWithData:all.TIFFRepresentation];
    [[flat representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:@(file) atomically:YES];
}

int main() {
    @autoreleasepool {
        [NSApplication sharedApplication];
        NSApp.activationPolicy = NSApplicationActivationPolicyProhibited;
        win = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, W, H) styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
        g = [[VEMonitorView alloc] initWithFrame:NSMakeRect(0, 0, W, H)];
        win.contentView = g;
        g->image = NSMakeRect(0, 2, 679, 382);
        g->shown = g->image;

        // ---------- pontos ----------
        load("s 1920 1080\np p\n");
        check(!button("t f")->enabled && !button("clear")->enabled, "sem marca não rastreia nem limpa");
        click(NSMakePoint(169.75, 193));
        std::vector<std::string> out;
        std::string e = take();
        std::vector<double> n = numbers(e);
        check(e.rfind("m 1 ", 0) == 0 && n.size() == 3 && near(n[1], 0.25) && near(n[2], 0.5), "clique vira um ponto em fração do quadro: " + e);
        check(button("t f")->enabled && button("clear")->enabled, "com um ponto, rastreia");
        click(NSMakePoint(509.25, 193));
        n = numbers(take());
        check(n.size() == 5 && near(n[3], 0.75), "segundo ponto");
        down(NSMakePoint(509.25, 193)); drag(NSMakePoint(509.25, 97.5)); up(NSMakePoint(509.25, 97.5));
        n = numbers(take());
        check(n.size() == 5 && near(n[4], 0.25) && near(n[1], 0.25), "arrastar move só aquele ponto");
        click(NSMakePoint(400, 300));
        n = numbers(take());
        check(n.size() == 5 && near(n[1], 0.75) && near(n[3], 400 / 679.0), "um terceiro tira o mais antigo");
        click(NSMakePoint(400, 300));
        n = numbers(take());
        check(n.size() == 3 && near(n[1], 0.75), "clique em cima de um ponto tira");

        // ---------- um modelo atrasado não desfaz a marcação ----------
        load("s 1920 1080\np p\ng 2\nm 0.1 0.1\n");
        check(g->data.marks.size() == 1 && near(g->data.marks[0].x, 0.75), "modelo antigo mantém a marcação nova");
        load("s 1920 1080\np p\ng 99\nm 0.1 0.1\n");
        check(near(g->data.marks[0].x, 0.1), "modelo em dia substitui");

        // ---------- área ----------
        g->gen = 0;
        load("s 1920 1080\np p\n");
        press("mode a");
        e = take();
        check(e == "mode 1 a\n" && g->data.area && g->data.marks.empty(), "trocar para área: " + e);
        down(NSMakePoint(339.5, 193)); drag(NSMakePoint(169.75, 97.5)); up(NSMakePoint(169.75, 97.5));
        n = numbers(take());
        check(n.size() == 5 && near(n[1], 0.25) && near(n[2], 0.25) && near(n[3], 0.5) && near(n[4], 0.5), "retângulo em qualquer direção sai em ordem");
        check(g->data.marks.size() == 4 && button("t fb")->enabled, "área marcada rastreia");
        press("t fb");
        check(take() == "t fb\n", "botão de rastrear");
        click(NSMakePoint(400, 300));
        check(numbers(take()).size() == 1 && g->data.marks.empty(), "clique sem arrastar limpa o retângulo");
        down(NSMakePoint(10, 100)); drag(NSMakePoint(5000, -50)); up(NSMakePoint(5000, -50));
        n = numbers(take());
        check(n.size() == 5 && near(n[3], 1) && near(n[2], 0), "arrasto para fora fica na borda da imagem");

        // ---------- rastreado ----------
        load("s 1920 1080\np a\ng 9\nf 0 1\nm 0.2 0.2 0.4 0.22 0.39 0.5 0.19 0.48\nt 0.3 0.35 0.4 0.36 0.5 0.4\nk 1\nq Rastreados 150 de 150.\n");
        const std::vector<NSPoint> tracked = g->data.marks;
        click(NSMakePoint(400, 300));
        check(take().empty() && g->data.marks.size() == 4 && !g->data.pending, "depois de rastrear, um clique fora não muda nada");

        // ---------- corrigir a área ----------
        down(NSMakePoint(200, 133)); drag(NSMakePoint(240, 153)); up(NSMakePoint(240, 153));
        e = take();
        n = numbers(e);
        check(e.rfind("m ", 0) == 0 && n.size() == 9 && near(n[1], tracked[0].x + 40 / 679.0) && near(n[2], tracked[0].y + 20 / 382.0) && near(n[5], tracked[2].x + 40 / 679.0),
              "arrastar dentro leva a área inteira: " + e);
        check(g->data.pending && button("clear")->label == "Cancelar" && button("t f")->enabled, "o ajuste fica pendente e o Limpar vira Cancelar");
        picture("build/monitor_ajuste.png");
        press("clear");
        check(take().rfind("cancel ", 0) == 0 && !g->data.pending && g->data.tracked, "Cancelar desfaz só o ajuste");
        down(NSMakePoint(400, 250)); drag(NSMakePoint(500, 350)); up(NSMakePoint(500, 350));
        n = numbers(take());
        check(n.size() == 9 && near(n[1], 400 / 679.0) && near(n[5], 500 / 679.0) && near(n[2], 248 / 382.0), "arrastar fora desenha outra área");
        load("s 1920 1080\np a\ng 0\nf 0 1\nm 0.2 0.2 0.4 0.22 0.39 0.5 0.19 0.48\n");
        check(g->data.pending && near(g->data.marks[0].x, 400 / 679.0), "um modelo atrasado não desfaz o ajuste");

        // ---------- corrigir pontos ----------
        g->gen = 0;
        load("s 1920 1080\np p\ng 1\nf 0 1\nm 0.25 0.5 0.75 0.5\n");
        click(NSMakePoint(560, 100));
        n = numbers(take());
        check(n.size() == 5 && near(n[1], 0.25) && near(n[3], 560 / 679.0) && near(n[4], 98 / 382.0), "um clique leva o ponto mais perto para lá");
        down(NSMakePoint(169.75, 193)); drag(NSMakePoint(200, 193)); up(NSMakePoint(200, 193));
        n = numbers(take());
        check(n.size() == 5 && near(n[1], 200 / 679.0) && g->data.marks.size() == 2, "arrastar move só aquele, sem criar nem tirar ponto");
        load("s 1920 1080\np p\ng 99\nf 0 1\n");
        g->gen = 99;
        click(NSMakePoint(200, 200));
        check(take().empty(), "fora dos quadros rastreados não há o que corrigir");
        g->gen = 0;
        load("s 1920 1080\np a\ng 9\nf 0 1\nm 0.2 0.2 0.4 0.22 0.39 0.5 0.19 0.48\nt 0.3 0.35 0.4 0.36 0.5 0.4\nk 1\nq Rastreados 150 de 150.\n");
        check(button("t b")->enabled, "pode rastrear de novo");
        check(near(g->bar.size.height, 50, 0.5), "rastreado, a barra ganha a linha de usar");
        press("u follow");
        check(take() == "u follow\n", "Seguir");
        press("u lock");
        check(take() == "u lock\n", "Travar");
        press("u smooth");
        check(take() == "u smooth\n", "Suavizar");
        check(NSMaxX(button("u smooth")->rect) <= NSMaxX(g->bar) && NSMinX(button("u follow")->rect) >= NSMinX(g->bar), "a segunda linha cabe na barra");
        picture("build/monitor_area.png");
        press("clear");
        check(take().rfind("clear ", 0) == 0 && g->data.marks.empty() && !g->data.tracked, "Limpar");

        // ---------- gravando ----------
        load("s 1920 1080\np p\ng 99\nf 1 1\nm 0.5 0.5\nq Gravando\n");
        press("u lock");
        check(take().empty() && !button("u follow")->enabled, "enquanto grava, não repete");

        // ---------- ocupado e aviso ----------
        load("s 1920 1080\np p\ng 99\nf 1 0\nm 0.5 0.5\nq Rastreando 250 quadros\n");
        click(NSMakePoint(100, 100));
        check(take().empty() && !button("t f")->enabled && !button("mode a")->enabled, "durante o rastreio nada muda");
        [g layoutBar];
        check(near(g->bar.size.height, 26, 0.5) && g->buttons.size() == 7, "sem rastreio, só a primeira linha");
        load("s 1920 1080\np p\ng 99\nm 0.3 0.6 0.6 0.4\n");
        picture("build/monitor_pontos.png");
        g->warn = "aviso";
        click(NSMakePoint(100, 100));
        check(take().empty() && !button("t f")->enabled, "com aviso não marca");
        g->warn.clear();

        // ---------- zoom, barra ----------
        g->image = NSMakeRect(-141, -77, 961, 540);
        g->shown = NSMakeRect(0, 0, 679, 386);
        load("s 1920 1080\np p\ng 99\n");
        g->gen = 99;
        click(NSMakePoint(339.5, 193));
        n = numbers(take());
        check(n.size() == 3 && near(n[1], 0.5) && near(n[2], 0.5), "com zoom, o meio da tela é o meio do quadro");
        const NSRect before = (button("x"), g->bar);
        down(NSMakePoint(before.origin.x + 6, before.origin.y + 8)); drag(NSMakePoint(before.origin.x + 6, before.origin.y + 2008)); up(NSMakePoint(before.origin.x + 6, before.origin.y + 2008));
        button("x");
        check(take().empty() && near(NSMaxY(g->bar), H - 2, 0.5), "a barra arrasta e não sai da imagem");
        press("x");
        check(take() == "x\n", "fechar");
        [g setFrame:NSMakeRect(0, 0, 360, 220)];
        [win setContentSize:NSMakeSize(360, 220)];
        button("x");
        check(g->bar.size.width <= 356, "monitor estreito: barra compacta");
        load("s 1920 1080\np p\ng 999\nf 0 1\nh 1\nm 0.5 0.5\n");
        check(NSMaxX(button("x")->rect) <= NSMaxX(g->bar) && g->bar.size.width <= 356, "monitor estreito: a barra cabe com Cancelar");
        load("s 1920 1080\np p\ng 999\nf 0 1\nm 0.5 0.5\nk 2\nq Rastreados 130 de 150 quadros. Perdeu o alvo para tras no quadro 20. Voltei ao ultimo quadro bom: ajuste a marca e clique em Tras.\n");
        picture("build/monitor_aviso.png");
        check(NSMinX(button("u follow")->rect) >= NSMinX(g->bar) && NSMaxX(button("u smooth")->rect) <= NSMaxX(g->bar), "monitor estreito: a segunda linha cabe");

        // ---------- idioma ----------
        lang::file() = [NSTemporaryDirectory() stringByAppendingPathComponent:@"ve_hub_idioma.json"];
        auto choose = [&](NSString* json) { [json writeToFile:lang::file() atomically:YES encoding:NSUTF8StringEncoding error:nil]; return lang::refresh(); };
        load("s 1920 1080\np p\ng 999\nf 0 0\n");
        [g setFrame:NSMakeRect(0, 0, 679, 386)];
        [win setContentSize:NSMakeSize(679, 386)];
        check(button("t b")->label == "◀ Trás", "marcação começa em português");
        check(choose(@"{\"lang\": \"en\"}") && button("t b")->label == "◀ Backward" && button("clear")->label == "Clear", "marcação em inglês");
        check([g status].rfind("Click what", 0) == 0, "aviso em inglês");
        picture("build/monitor_en.png");
        check(choose(@"{\"lang\": \"pt\"}") && button("clear")->label == "Limpar", "marcação volta para português");
        [NSFileManager.defaultManager removeItemAtPath:lang::file() error:nil];
    }
    printf("%d falha(s)\n", failures);
    return failures ? 1 : 0;
}
