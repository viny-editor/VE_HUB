// Teste do rastreador com quadros gerados aqui: a posição certa de cada ponto é conhecida.
#define VE_TRACK_TEST
#include "track.cpp"
using namespace vetrack;

static int failures = 0;
static void check(bool ok, const std::string& what) {
    printf("%s %s\n", ok ? "ok   " : "FALHA", what.c_str());
    if (!ok) failures++;
}
static double noise(int x, int y) {                     // textura fixa, suave
    auto hash = [](int a, int b) { uint32_t h = (uint32_t)(a * 374761393 + b * 668265263); h = (h ^ (h >> 13)) * 1274126177u; return (double)((h ^ (h >> 16)) & 255); };
    return hash(x, y);
}
static double texture(double x, double y, double cell) {
    x /= cell; y /= cell;
    const int x0 = (int)std::floor(x), y0 = (int)std::floor(y);
    const double fx = x - x0, fy = y - y0;
    return noise(x0, y0) * (1 - fx) * (1 - fy) + noise(x0 + 1, y0) * fx * (1 - fy) + noise(x0, y0 + 1) * (1 - fx) * fy + noise(x0 + 1, y0 + 1) * fx * fy;
}
struct Pose3 { double x, y, angle, scale; };
// cena: um objeto quadrado texturizado sobre um fundo parado
static Image render(const Pose3& p, double light) {
    Image f;
    f.w = 480; f.h = 270; f.px.resize((size_t)f.w * f.h);
    for (int y = 0; y < f.h; y++)
        for (int x = 0; x < f.w; x++) {
            const double dx = x - p.x, dy = y - p.y, c = std::cos(-p.angle), s = std::sin(-p.angle);
            const double u = (c * dx - s * dy) / p.scale, v = (s * dx + c * dy) / p.scale;
            const bool object = std::fabs(u) < 60 && std::fabs(v) < 60;
            const double value = (object ? texture(u + 500, v + 500, 5) : texture(x, y, 9) * 0.6 + 50) * light;
            f.px[(size_t)y * f.w + x] = (uint8_t)std::min(255.0, std::max(0.0, value));
        }
    return f;
}
static Point place(const Pose3& p, Point local) {
    return {p.x + p.scale * (std::cos(p.angle) * local.x - std::sin(p.angle) * local.y),
            p.y + p.scale * (std::sin(p.angle) * local.x + std::cos(p.angle) * local.y)};
}

// os dois pontos a e b, marcados como na aba; a resposta é o meio deles, o giro e o tamanho
static void run(const char* name, int n, int ref, Pose3 (*pose)(int), double tolerance, bool dim = false, bool area = false, bool hide = false) {
    std::vector<Image> frames;
    for (int i = 0; i < n; i++) {
        frames.push_back(render(pose(i), dim ? 1.0 - 0.3 * i / n : 1.0));
        if (hide && i > 10)                             // uma tarja passa na frente de um pedaço do objeto
            for (int y = 0; y < 270; y++)
                for (int x = 0; x < 480; x++)
                    if (std::fabs(x - (pose(i).x + 45)) < 12) frames.back().px[(size_t)y * 480 + x] = 128;
    }
    const Point a{-30, -20}, b{35, 25};
    std::vector<Point> start{place(pose(ref), a), place(pose(ref), b)};
    Point center{(start[0].x + start[1].x) / 2, (start[0].y + start[1].y) / 2};
    if (area) {
        center = place(pose(ref), {0, 0});
        start = choose(frames[ref], center.x - 48, center.y - 48, center.x + 48, center.y + 48);
    }
    const Whole whole = area ? Whole(frames[ref], center, 96, 96) : Whole();
    const Result r = track(frames, ref, true, true, start, center, area, whole);
    const Point local = area ? Point{0, 0} : Point{(a.x + b.x) / 2, (a.y + b.y) / 2};
    double worst = 0, turn = 0, size = 0;
    int got = 0;
    for (int i = 0; i < n; i++) {
        if (!r.at[i].has) continue;
        got++;
        const Point t = place(pose(i), local);
        worst = std::max(worst, std::hypot(r.at[i].center.x - t.x, r.at[i].center.y - t.y));
        turn = std::max(turn, std::fabs(r.at[i].angle - (pose(i).angle - pose(ref).angle)));
        size = std::max(size, std::fabs(r.at[i].scale - pose(i).scale / pose(ref).scale));
    }
    char line[260];
    snprintf(line, sizeof line, "%s: %d/%d quadros, %zu pontos, erro %.2f px (limite %.1f), giro %.3f rad, tamanho %.3f", name, got, n,
             start.size(), worst, tolerance, turn, size);
    check(got == n && worst <= tolerance && turn < 0.03 && size < 0.03, line);
}

// uma faixa larga e quase lisa, com ruído de sensor (como a capota de um trator): o tamanho e o giro
// não podem tremer só porque há pouco desenho dentro da área
static void flatish() {
    const int n = 60;
    auto pose = [](int i) { return Pose3{240 + 3 * std::sin(i * 1.7), 135 + 2 * std::sin(i * 2.3), 0.006 * std::sin(i * 0.7), 1 + 0.004 * std::sin(i * 0.9)}; };
    std::vector<Image> frames;
    for (int i = 0; i < n; i++) {
        const Pose3 p = pose(i);
        Image f;
        f.w = 480; f.h = 270; f.px.resize((size_t)f.w * f.h);
        for (int y = 0; y < f.h; y++)
            for (int x = 0; x < f.w; x++) {
                const double dx = x - p.x, dy = y - p.y, c = std::cos(-p.angle), s = std::sin(-p.angle);
                const double u = (c * dx - s * dy) / p.scale, v = (s * dx + c * dy) / p.scale;
                const double inside = std::min(1.0, std::max(0.0, 100.5 - std::fabs(u))) * std::min(1.0, std::max(0.0, 20.5 - std::fabs(v)));
                const double value = inside * (90 + 0.14 * texture(u + 500, v + 500, 6)) + (1 - inside) * (170 + 0.12 * texture(x, y, 11)) +
                                     (noise(x + i * 977, y + i * 131) - 128) * 0.06;
                f.px[(size_t)y * f.w + x] = (uint8_t)std::min(255.0, std::max(0.0, value));
            }
        frames.push_back(f);
    }
    const Point center{pose(0).x, pose(0).y};
    const double x0 = center.x - 108, y0 = center.y - 28, x1 = center.x + 108, y1 = center.y + 28;
    const std::vector<Point> start = choose(frames[0], x0, y0, x1, y1);
    const Result r = track(frames, 0, true, false, start, center, true, Whole(frames[0], center, x1 - x0, y1 - y0));
    double at = 0, turn = 0, size = 0;
    int got = 0;
    for (int i = 0; i < n; i++) {
        if (!r.at[i].has) continue;
        got++;
        const Pose3 p = pose(i), a = pose(0);
        at += std::pow(r.at[i].center.x - p.x, 2) + std::pow(r.at[i].center.y - p.y, 2);
        turn += std::pow(r.at[i].angle - (p.angle - a.angle), 2);
        size += std::pow(r.at[i].scale - p.scale / a.scale, 2);
    }
    at = std::sqrt(at / got); turn = std::sqrt(turn / got); size = std::sqrt(size / got);
    char line[260];
    snprintf(line, sizeof line, "área quase lisa: %d/%d quadros, %zu pontos, erro médio %.3f px, giro %.5f rad, tamanho %.5f", got, n, start.size(), at, turn, size);
    check(got == n && at < 0.15 && turn < 0.001 && size < 0.001, line);
}

int main() {
    flatish();
    run("anda em linha", 60, 0, [](int i) { return Pose3{100 + 3.7 * i, 100 + 1.3 * i, 0, 1}; }, 0.6);
    run("anda rápido e volta", 45, 20, [](int i) { return Pose3{240 + 150 * std::sin(i * 0.2), 135 + 40 * std::cos(i * 0.3), 0, 1}; }, 1.0);
    run("gira", 60, 0, [](int i) { return Pose3{240, 135, i * 0.02, 1}; }, 1.5);
    run("dá mais de meia volta", 180, 0, [](int i) { return Pose3{240, 135, i * 0.02, 1}; }, 1.5);
    run("aproxima", 60, 30, [](int i) { return Pose3{240, 135, 0, 0.8 + i * 0.008}; }, 1.5);
    run("escurece andando", 60, 59, [](int i) { return Pose3{140 + 2.5 * i, 140, 0, 1}; }, 0.8, true);
    run("área: anda e gira", 60, 0, [](int i) { return Pose3{120 + 3.0 * i, 135, i * 0.01, 1}; }, 1.0, false, true);
    run("área: aproxima", 60, 0, [](int i) { return Pose3{240, 135, 0, 1 + i * 0.008}; }, 1.5, false, true);
    run("área: tarja na frente", 50, 0, [](int i) { return Pose3{200 + 1.0 * i, 135, 0, 1}; }, 1.5, false, true, true);
    // some de cena: tem de avisar onde perdeu, sem inventar posição
    std::vector<Image> frames;
    for (int i = 0; i < 30; i++) frames.push_back(render(Pose3{i < 15 ? 200.0 + i : 2000.0, 135, 0, 1}, 1));
    const Result r = track(frames, 0, true, false, {{190, 125}}, {190, 125}, false);
    check(r.lostForward == 15 && !r.at[20].has, "objeto some: para no quadro 15 (parou em " + std::to_string(r.lostForward) + ")");
    const std::vector<Point> in = choose(frames[0], 150, 85, 250, 185);
    const Result a = track(frames, 0, true, false, in, {200, 135}, true, Whole(frames[0], {200, 135}, 100, 100));
    check(a.lostForward == 15, "área some: para no quadro 15 (parou em " + std::to_string(a.lostForward) + ")");
    // sai pela direita: não pode inventar posição depois da borda
    std::vector<Image> leaving;
    for (int i = 0; i < 60; i++) leaving.push_back(render(Pose3{360.0 + 4 * i, 135, 0, 1}, 1));
    const Result l = track(leaving, 0, true, false, {{390, 125}}, {390, 125}, false);
    check(l.lostForward >= 20 && l.lostForward <= 24, "sai do quadro: para perto do quadro 22 (parou em " + std::to_string(l.lostForward) + ")");
    Image flat;
    flat.w = 100; flat.h = 100; flat.px.assign(10000, 128);
    std::vector<float> probe;
    check(!patch(flat, {50, 50}, kHalf, probe) && choose(flat, 10, 10, 90, 90).empty(), "área lisa é recusada");
    printf("%d falha(s)\n", failures);
    return failures ? 1 : 0;
}
