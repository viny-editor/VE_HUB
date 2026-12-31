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
        // ---------- o gráfico segue os keyframes escolhidos no Effect Controls ----------
        // clip de mentira: Position, Scale, Opacity e dois Gaussian Blur
        static char fake[8];
        pr::Scene s;
        s.owner = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 500, 500) styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
        s.owner.releasedWhenClosed = NO;
        s.area = NSMakeRect(0, 0, 404, 437);
        s.secondsPerPixel = 0.01;
        const char* names[5][2] = {{"Motion", "Position"}, {"Motion", "Scale"}, {"Opacity", "Opacity"}, {"Gaussian Blur", "Blurriness"}, {"Gaussian Blur", "Blurriness"}};
        const int64_t second = static_cast<int64_t>(pr::kTPS);
        for (int i = 0; i < 5; i++) {
            pr::Param p;
            p.item = fake + i;
            p.effect = names[i][0];
            p.name = names[i][1];
            p.point = i == 0;
            for (int k = 0; k < 3; k++) { pr::Key key; key.t = k * second; key.x = k * 0.1 + i; p.keys.push_back(key); }
            s.params.push_back(p);
        }
        auto select = [&](int i, std::vector<int> keys) {
            s.params[i].selected.clear();
            for (int k : keys) s.params[i].selected.push_back(k * second);
        };
        auto now = [&] { return std::to_string(activeOf(s)); };
        using Set = std::set<int>;
        check(model(s).find("n Position\tScale\tOpacity\tGaussian Blur › Blurriness\tGaussian Blur 2 › Blurriness\n") != std::string::npos,
              "dois efeitos iguais têm nomes diferentes nas abas");
        followed.clear(); activeKey.clear(); activeIndex = 0;
        select(3, {0, 1});
        draw(s);
        check(now() == "3" && ovl::picked() == Set({0, 1}) && ovl::also().empty(), "abre direto nos keyframes escolhidos do Gaussian Blur");
        select(3, {}); select(2, {1, 2});
        draw(s);
        check(now() == "2" && ovl::picked() == Set({1, 2}), "escolheu na Opacidade: o gráfico vai para ela");
        ovl::pick({0});
        draw(s);
        check(now() == "2" && ovl::picked() == Set({0}), "o que ele escolhe no gráfico fica, sem voltar para a seleção de antes");
        select(4, {0, 1, 2});
        draw(s);
        check(now() == "4" && ovl::picked() == Set({0, 1, 2}) && ovl::also() == Set({2}), "o segundo Gaussian Blur é outro, e a Opacidade continua junto");
        check(note == "Vale para as 2 propriedades selecionadas.", "avisa que vale para as duas: " + note);
        activeIndex = 2; activeKey = keyOf(s, 2); tabClicked = true;        // o que o clique na aba faz
        draw(s);
        check(now() == "2" && ovl::picked() == Set({1, 2}) && ovl::also() == Set({4}), "a aba troca a que aparece e as duas continuam escolhidas");
        activeIndex = 0; activeKey = keyOf(s, 0); tabClicked = true;
        draw(s);
        check(now() == "0" && ovl::also().empty(), "aba de uma propriedade fora da seleção: vale só para ela");
        draw(s);
        check(now() == "0", "e ela não volta sozinha");
        select(2, {}); select(4, {});
        draw(s);
        check(now() == "0", "tirar a seleção não troca a propriedade");
        // ---------- a alça puxada numa propriedade muda a correspondente nas outras ----------
        // Position com 4 keyframes (dois colados nas pontas) e Scale com 2, como o Viny tinha
        pr::Scene two = s;
        two.params.resize(3);
        auto keys = [&](int i, std::vector<std::pair<double, double>> list) {
            two.params[i].keys.clear();
            for (auto& at : list) { pr::Key k; k.t = llround(at.first * second); k.x = at.second; k.mode = 5; k.ii = k.oi = 1.0 / 3; two.params[i].keys.push_back(k); }
        };
        auto choose2 = [&](int i, std::vector<int> list) {
            two.params[i].selected.clear();
            for (int k : list) two.params[i].selected.push_back(two.params[i].keys[k].t);
        };
        keys(0, {{0.4, 0.25}, {0.419, 0.2498}, {1.29, 0.75}, {1.3, 0.7501}});
        keys(1, {{0.3667, 100}, {1.3, 211}});
        keys(2, {{0.6, 100}, {1.3, 56}});
        choose2(0, {0, 1, 2, 3}); choose2(1, {0, 1}); choose2(2, {0, 1});
        const pr::Param &pos = two.params[0], &sca = two.params[1], &opa = two.params[2];
        check(partner(pos, sca, 2, false) == 1 && partner(pos, sca, 1, true) == 0, "chegada com chegada e saída com saída, mesmo com quantidades diferentes");
        check(partner(sca, pos, 1, false) == 2 && partner(sca, pos, 0, true) == 1, "pela Scale, o par é o trecho principal da Position, não o pedacinho da ponta");
        check(partner(sca, opa, 0, true) == 0 && partner(sca, opa, 1, false) == 1, "mesma quantidade: a mesma vez de cada um");
        choose2(0, {3}); choose2(1, {1});
        check(partner(pos, sca, 0, true) == 0, "alça de um keyframe fora da seleção também acha o par");
        auto numbers = [](const std::string& plan) { std::istringstream in(plan); std::vector<std::string> r; std::string w; while (in >> w) r.push_back(w); return r; };
        std::vector<std::string> w = numbers(pullPlan(sca, {1}, Pull{false, false, 1, 0}, 1280, 720));
        check(w.size() == 8 && w[0] == "U" && w[4] == "1" && atof(w[5].c_str()) == 0 && w[6] == "-" && w[7] == "-", "Scale: chegada em 100% e velocidade 0, saída como estava");
        w = numbers(pullPlan(opa, {0}, Pull{true, false, 0.5, 2}, 1280, 720));
        check(w.size() == 8 && w[4] == "-" && w[6] == "0.5" && std::fabs(atof(w[7].c_str()) - 2 * (56 - 100) / 0.7) < 1e-3, "Opacidade descendo: a velocidade segue a proporção e o sinal dela");
        w = numbers(pullPlan(sca, {0}, Pull{true, false, 0.8, NAN}, 1280, 720));
        check(w.size() == 8 && w[6] == "0.8" && atof(w[7].c_str()) == 0, "só a influência: a velocidade fica");
        two.params[1].keys[0].mode = 4;
        check(pullPlan(sca, {0}, Pull{true, false, 0.8, 0}, 1280, 720).empty(), "saída de um Hold não tem alça");

        // ---------- Quicar e Elástico ----------
        // aplica o plano nos keyframes de mentira, como o Premiere faria
        auto play = [&](pr::Param& p, const std::string& plan) {
            std::istringstream in(plan);
            std::string row;
            std::vector<std::vector<std::string>> rows;
            while (std::getline(in, row)) rows.push_back(numbers(row));
            auto find = [&](int64_t t) { return std::find_if(p.keys.begin(), p.keys.end(), [t](const pr::Key& k) { return k.t == t; }); };
            for (auto& r : rows) if (r[0] == "R") p.keys.erase(find(atoll(r[1].c_str())));
            for (auto& r : rows) {
                if (r[0] == "R") continue;
                const int64_t t = atoll(r[1].c_str());
                size_t f = 2;
                if (r[0] == "A") { pr::Key k = *find(atoll(r[2].c_str())); k.t = t; p.keys.push_back(k); f = 3; }
                pr::Key& k = *find(t);
                k.mode = 5;
                double* to[6] = {&k.x, &k.y, &k.ii, &k.iv, &k.oi, &k.ov};
                for (int i = 0; i < 6; i++) if (r[f + i] != "-") *to[i] = atof(r[f + i].c_str());
            }
            std::sort(p.keys.begin(), p.keys.end(), [](const pr::Key& a, const pr::Key& b) { return a.t < b.t; });
        };
        // valor em t segundos, pelas alças
        auto value = [&](const pr::Param& p, double t) {
            size_t i = 0;
            while (i + 2 < p.keys.size() && p.keys[i + 1].t / pr::kTPS <= t) i++;
            const pr::Key &a = p.keys[i], &b = p.keys[i + 1];
            const double t0 = a.t / pr::kTPS, D = b.t / pr::kTPS - t0, whole = p.point ? std::hypot(b.x - a.x, b.y - a.y) : 1;
            const double v0 = p.point ? 0 : a.x, v3 = p.point ? whole : b.x, v1 = v0 + a.ov * a.oi * D, v2 = v3 - b.iv * b.ii * D;
            double lo = 0, hi = 1;
            auto bez = [](double q0, double q1, double q2, double q3, double s) { const double m = 1 - s; return m * m * m * q0 + 3 * m * m * s * q1 + 3 * m * s * s * q2 + s * s * s * q3; };
            for (int n = 0; n < 60; n++) { const double m = (lo + hi) / 2; (bez(0, a.oi, 1 - b.ii, 1, m) < (t - t0) / D ? lo : hi) = m; }
            const double v = bez(v0, v1, v2, v3, lo);
            return p.point ? a.x + (whole > 0 ? (b.x - a.x) * v / whole : 0) : v;
        };
        auto bounceAt = [](double u) {
            const double n = 7.5625, d = 2.75;
            if (u < 1 / d) return n * u * u;
            if (u < 2 / d) return n * (u - 1.5 / d) * (u - 1.5 / d) + 0.75;
            if (u < 2.5 / d) return n * (u - 2.25 / d) * (u - 2.25 / d) + 0.9375;
            return n * (u - 2.625 / d) * (u - 2.625 / d) + 0.984375;
        };
        auto worst = [&](const pr::Param& p, double t0, double t1, double v0, double v1) {
            double w = 0;
            for (int i = 1; i < 400; i++) w = std::max(w, std::fabs((value(p, t0 + (t1 - t0) * i / 400) - v0) / (v1 - v0) - bounceAt(i / 400.0)));
            return w;
        };
        pr::Param scale = two.params[1], place = two.params[0], fade = two.params[2];
        for (pr::Key& k : scale.keys) k.mode = 5;
        play(scale, planFor(scale, {0, 1}, "bounce", nullptr, 1280, 720));
        check(scale.keys.size() == 5 && worst(scale, 0.3667, 1.3, 100, 211) < 1e-4, "Quicar na Scale: 3 keyframes no meio e o desenho certo");
        const pr::Param once = scale;
        check(sectionsOf(scale) == std::vector<std::pair<int, int>>{{0, 4}}, "o trecho quicado é reconhecido como um só");
        play(scale, planFor(scale, {0, 4}, "bounce", nullptr, 1280, 720));
        play(scale, planFor(scale, {0, 1, 2, 3, 4}, "bounce", nullptr, 1280, 720));
        check(scale.keys.size() == 5 && worst(scale, 0.3667, 1.3, 100, 211) < 1e-4, "clicar de novo não quica dentro do quique");
        const double expo[4] = {0.87, 0, 0.13, 1};
        play(scale, planFor(scale, {0, 4}, "curve", expo, 1280, 720));
        check(scale.keys.size() == 2 && std::fabs(scale.keys[0].oi - 0.87) < 1e-9 && std::fabs(scale.keys[1].ii - 0.87) < 1e-9, "outra curva por cima tira os keyframes do quique");
        play(scale, planFor(scale, {0}, "elastic", nullptr, 1280, 720));
        check(scale.keys.size() == 9 && sectionsOf(scale).size() == 1, "Elástico: 7 keyframes no meio, com só uma ponta escolhida");
        play(fade, planFor(fade, {0, 1}, "bounce", nullptr, 1280, 720));
        check(fade.keys.size() == 5 && worst(fade, 0.6, 1.3, 100, 56) < 1e-4, "Quicar na Opacidade descendo");
        // a Position dele, com um keyframe colado em cada ponta: só o trecho de verdade quica
        const std::string hop = planFor(place, {0, 1, 2, 3}, "bounce", nullptr, 1280, 720);
        play(place, hop);
        check(place.keys.size() == 10 && worst(place, 0.419, 1.29, 0.2498, 0.75) < 1e-4, "Quicar na Position: ida e volta com keyframe em cada virada, sem mexer nos pedacinhos das pontas");
        check(hop.find(" out\n") != std::string::npos && hop.find(" in\n") != std::string::npos, "e o caminho dela fica reto");
        check(std::all_of(place.keys.begin(), place.keys.end(), [](const pr::Key& k) { return k.iv >= -1e-9 && k.ov >= -1e-9; }), "na Position a velocidade nunca é negativa");
        check(sectionsOf(place).size() == 3, "e também é reconhecido depois");
        pr::Param over = two.params[0];
        over.keys.erase(over.keys.begin() + 3); over.keys.erase(over.keys.begin());
        play(over, planFor(over, {0, 1}, "curve", kBeyond[0], 1280, 720));
        check(over.keys.size() == 3 && over.keys[1].x > over.keys[2].x + 0.03 && sectionsOf(over).size() == 1, "Passa no fim agora passa do ponto também na Position");
        play(over, planFor(over, {0, 2}, "curve", expo, 1280, 720));
        check(over.keys.size() == 2, "e uma curva comum volta aos dois keyframes");
        play(over, planFor(over, {0, 1}, "bounce", nullptr, 1280, 720));
        check(over.keys.size() == 8, "Quicar na Position com dois keyframes");
        pr::Param tiny = two.params[1];
        tiny.keys[1].t = tiny.keys[0].t + second / 30;
        check(planFor(tiny, {0, 1}, "bounce", nullptr, 1280, 720).empty(), "num trecho de um quadro não há o que quicar");
        pr::Param mine = two.params[1];
        mine.keys.insert(mine.keys.begin() + 1, mine.keys[0]);
        mine.keys[1].t = llround(0.7 * second); mine.keys[1].x = 211;
        check(sectionsOf(mine).size() == 2, "keyframe dele no meio não é confundido com um do quique");

        s.flat = true; followed.assign(1, "x"); note.clear();
        draw(s);
        check(note == "Esse keyframe não tem curva para suavizar.", "avisa quando o tipo não tem curva");
        ovl::hide();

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
