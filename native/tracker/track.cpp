// ve-track: segue pontos em quadros de vídeo em tons de cinza.
//
//   ve-track <largura> <altura> <quadro_ref> <f|b|fb> p <x> <y> [<x2> <y2>]
//   ve-track <largura> <altura> <quadro_ref> <f|b|fb> a <x0> <y0> <x1> <y1>
//
// Lê da entrada os quadros crus (1 byte por pixel), em ordem. Parte do quadro de referência e
// segue para frente (f), para trás (b) ou os dois (fb): um ou dois pontos marcados (p), ou os
// pontos com mais desenho dentro de uma área (a). Devolve em JSON, por quadro, o centro, o giro
// (radianos) e o tamanho em relação à referência; quadro não alcançado vem como null.
//
// Cada ponto é um recorte comparado por correlação normalizada (aguenta mudança de luz), primeiro
// na imagem reduzida (movimento grande) e depois na inteira, com precisão abaixo de um pixel.
// Quando o recorte do quadro de referência ainda bate bem, vale ele: assim o ponto não escorrega.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

namespace vetrack {

struct Image {
    int w = 0, h = 0;
    std::vector<uint8_t> px;
    float at(double x, double y) const {                // bilinear; fora da imagem repete a borda
        x = std::min(std::max(x, 0.0), w - 1.0);
        y = std::min(std::max(y, 0.0), h - 1.0);
        const int x0 = (int)x, y0 = (int)y, x1 = std::min(x0 + 1, w - 1), y1 = std::min(y0 + 1, h - 1);
        const double fx = x - x0, fy = y - y0;
        const double top = px[y0 * w + x0] * (1 - fx) + px[y0 * w + x1] * fx;
        const double low = px[y1 * w + x0] * (1 - fx) + px[y1 * w + x1] * fx;
        return (float)(top * (1 - fy) + low * fy);
    }
};

Image half(const Image& a) {
    Image b;
    b.w = std::max(1, a.w / 2);
    b.h = std::max(1, a.h / 2);
    b.px.resize((size_t)b.w * b.h);
    for (int y = 0; y < b.h; y++)
        for (int x = 0; x < b.w; x++) {
            const int i = 2 * y * a.w + 2 * x, j = std::min(2 * y + 1, a.h - 1) * a.w + 2 * x, d = 2 * x + 1 < a.w ? 1 : 0;
            b.px[(size_t)y * b.w + x] = (uint8_t)((a.px[i] + a.px[i + d] + a.px[j] + a.px[j + d] + 2) / 4);
        }
    return b;
}

struct Point { double x = 0, y = 0; };
struct Match { Point p; double score = -1; };

// recorte de lado 2r+1 em volta de c (girado e ampliado, se pedido), sem a média e com norma 1;
// false se não tem textura
bool patch(const Image& img, Point c, int r, std::vector<float>& out, double angle = 0, double scale = 1) {
    out.clear();
    double sum = 0;
    const double cs = std::cos(angle) * scale, sn = std::sin(angle) * scale;
    for (int y = -r; y <= r; y++)
        for (int x = -r; x <= r; x++) {
            const float v = img.at(c.x + cs * x - sn * y, c.y + sn * x + cs * y);
            out.push_back(v);
            sum += v;
        }
    const float mean = (float)(sum / out.size());
    double norm = 0;
    for (float& v : out) {
        v -= mean;
        norm += (double)v * v;
    }
    if (norm < 4.0 * out.size()) return false;          // liso demais (desvio < 2 níveis)
    const float k = (float)(1 / std::sqrt(norm));
    for (float& v : out) v *= k;
    return true;
}

// procura o recorte `what` em volta de `guess`, até `radius` pixels
Match search(const Image& img, const std::vector<float>& what, int r, Point guess, int radius) {
    const int side = 2 * radius + 1;
    std::vector<double> score((size_t)side * side, -1);
    std::vector<float> here;
    // passo inteiro a partir do palpite: o recorte mantém a fração do palpite
    Match best;
    int bx = 0, by = 0;
    for (int dy = -radius; dy <= radius; dy++)
        for (int dx = -radius; dx <= radius; dx++) {
            const Point c{guess.x + dx, guess.y + dy};
            if (c.x < 0 || c.y < 0 || c.x > img.w - 1 || c.y > img.h - 1) continue;
            if (!patch(img, c, r, here)) continue;
            double s = 0;
            for (size_t i = 0; i < here.size(); i++) s += (double)here[i] * what[i];
            score[(size_t)(dy + radius) * side + dx + radius] = s;
            if (s > best.score) {
                best.score = s;
                best.p = c;
                bx = dx;
                by = dy;
            }
        }
    // parábola pelos vizinhos do pico
    auto get = [&](int dx, int dy) { return std::abs(dx) > radius || std::abs(dy) > radius ? -1.0 : score[(size_t)(dy + radius) * side + dx + radius]; };
    auto peak = [](double a, double b, double c) {
        const double d = a - 2 * b + c;
        return a < -0.99 || c < -0.99 || d > -1e-12 ? 0.0 : std::max(-0.5, std::min(0.5, 0.5 * (a - c) / d));
    };
    if (best.score > -1) {
        best.p.x += peak(get(bx - 1, by), best.score, get(bx + 1, by));
        best.p.y += peak(get(bx, by - 1), best.score, get(bx, by + 1));
    }
    return best;
}

const int kHalf = 15;           // recorte de 31 x 31
const double kLost = 0.68;      // abaixo disso o quadro é fraco (borrado, misturado, algo na frente)
const double kWeak = 0.45;      // abaixo disso o ponto foi perdido
const int kPatience = 2;        // quadros fracos seguidos que passam
const double kAnchor = 0.82;    // acima disso o recorte da referência manda

// quanto o desenho do ponto girou e cresceu desde a referência
struct Shape { double angle = 0, scale = 1; };

// de `prev` (onde o ponto está em `from`) para `next`
Match step(const Image& prev, const Image& prevSmall, const Image& next, const Image& nextSmall, const Image& ref,
           Point from, Point velocity, Point origin, Shape& shape) {
    std::vector<float> what;
    Point guess{from.x + velocity.x, from.y + velocity.y};
    // 1. imagem reduzida: alcança saltos de até ±48 px
    if (patch(prevSmall, {from.x / 2, from.y / 2}, 10, what)) {
        const Match m = search(nextSmall, what, 10, {guess.x / 2, guess.y / 2}, 24);
        if (m.score > 0.4) guess = {m.p.x * 2, m.p.y * 2};
    }
    // 2. imagem inteira, contra o quadro anterior. O movimento de um vídeo nem sempre é regular
    // (quadro repetido, câmera que para): tenta também pela velocidade e sem andar, e vale o melhor
    if (!patch(prev, from, kHalf, what)) return {};
    Match m = search(next, what, kHalf, guess, 4);
    for (const Point other : {Point{from.x + velocity.x, from.y + velocity.y}, from}) {
        if (m.score > 0.9) break;
        const Match o = search(next, what, kHalf, other, 6);
        if (o.score > m.score) m = o;
    }
    if (m.score < kWeak) return m;
    // 3. contra a referência, deformada até parecer com o quadro atual (giro e tamanho): se ainda é
    // o mesmo desenho, corrige o acúmulo de erro
    Match anchor;
    Shape fit = shape;
    for (int turn = -2; turn <= 2; turn++)
        for (int grow = -1; grow <= 1; grow++) {
            const Shape s{shape.angle + turn * 0.0125, shape.scale * (1 + grow * 0.0125)};
            if (!patch(ref, origin, kHalf, what, -s.angle, 1 / s.scale)) continue;
            const Match a = search(next, what, kHalf, m.p, 2);
            if (a.score > anchor.score) {
                anchor = a;
                fit = s;
            }
        }
    if (anchor.score > kAnchor) {
        m.p = anchor.p;
        m.score = std::max(m.score, anchor.score);
        shape = fit;
    }
    return m;
}

// giro, tamanho e deslocamento que levam os pontos da referência aos do quadro
struct Fit {
    Point from, to;
    double angle = 0, scale = 1;
    Point apply(Point p) const {
        const double x = p.x - from.x, y = p.y - from.y, c = std::cos(angle) * scale, s = std::sin(angle) * scale;
        return {to.x + c * x - s * y, to.y + s * x + c * y};
    }
};

Fit fit(const std::vector<Point>& a, const std::vector<Point>& b, const std::vector<int>& use) {
    Fit f;
    for (int i : use) {
        f.from.x += a[i].x; f.from.y += a[i].y;
        f.to.x += b[i].x; f.to.y += b[i].y;
    }
    const double n = (double)use.size();
    f.from = {f.from.x / n, f.from.y / n};
    f.to = {f.to.x / n, f.to.y / n};
    if (use.size() < 2) return f;
    double dot = 0, cross = 0, size = 0;
    for (int i : use) {
        const double px = a[i].x - f.from.x, py = a[i].y - f.from.y, qx = b[i].x - f.to.x, qy = b[i].y - f.to.y;
        dot += px * qx + py * qy;
        cross += px * qy - py * qx;
        size += px * px + py * py;
    }
    if (size > 1e-9) {
        f.angle = std::atan2(cross, dot);
        f.scale = std::sqrt(dot * dot + cross * cross) / size;
    }
    return f;
}

// tira um a um os pontos que não acompanham os outros (foram parar no fundo ou atrás de algo)
Fit agree(const std::vector<Point>& a, const std::vector<Point>& b, std::vector<int>& use) {
    while (true) {
        const Fit f = fit(a, b, use);
        if (use.size() <= 2) return f;
        double worst = 2.5;
        int drop = -1;
        for (size_t k = 0; k < use.size(); k++) {
            const Point p = f.apply(a[use[k]]);
            const double d = std::hypot(p.x - b[use[k]].x, p.y - b[use[k]].y);
            if (d > worst) {
                worst = d;
                drop = (int)k;
            }
        }
        if (drop < 0) return f;
        use.erase(use.begin() + drop);
    }
}

// os pontos da área que dá para seguir: cantos (desenho nas duas direções), espalhados
std::vector<Point> choose(const Image& img, double x0, double y0, double x1, double y1) {
    struct Candidate { Point p; double score; };
    std::vector<Candidate> all;
    const double w = x1 - x0, h = y1 - y0, pace = std::max(4.0, std::min(w, h) / 12);
    for (double y = y0; y <= y1; y += pace)
        for (double x = x0; x <= x1; x += pace) {
            double xx = 0, yy = 0, xy = 0;
            for (int v = -7; v <= 7; v++)
                for (int u = -7; u <= 7; u++) {
                    const double gx = img.at(x + u + 1, y + v) - img.at(x + u - 1, y + v);
                    const double gy = img.at(x + u, y + v + 1) - img.at(x + u, y + v - 1);
                    xx += gx * gx; yy += gy * gy; xy += gx * gy;
                }
            const double weak = ((xx + yy) - std::sqrt((xx - yy) * (xx - yy) + 4 * xy * xy)) / 2 / 225;
            if (weak > 20) all.push_back({{x, y}, weak});
        }
    std::sort(all.begin(), all.end(), [](const Candidate& a, const Candidate& b) { return a.score > b.score; });
    const double apart = std::max(8.0, std::sqrt(w * h / 24));
    std::vector<Point> out;
    std::vector<float> probe;
    for (const Candidate& c : all) {
        bool near = false;
        for (const Point& p : out) near = near || std::hypot(p.x - c.p.x, p.y - c.p.y) < apart;
        if (!near && patch(img, c.p, kHalf, probe)) out.push_back(c.p);
        if (out.size() >= 20) break;
    }
    return out;
}

// área: alinha o retângulo inteiro com o do quadro de referência (Gauss-Newton sobre posição, giro,
// tamanho, contraste e brilho), partindo do encaixe pelos pontos. Poucos cantos numa área lisa dão um
// giro e um tamanho que tremem; o retângulo todo junto, muito menos
struct Whole {
    std::vector<Point> at;          // amostras no quadro de referência, em relação ao centro
    std::vector<double> value;
    double reach = 0;               // meia diagonal
    Whole() {}
    Whole(const Image& ref, Point center, double w, double h) {
        const double pace = std::max(1.0, std::sqrt(w * h / 20000));
        reach = std::hypot(w, h) / 2;
        for (double dy = -h / 2; dy <= h / 2; dy += pace)
            for (double dx = -w / 2; dx <= w / 2; dx += pace) {
                const double x = center.x + dx, y = center.y + dy;
                if (x < 0 || y < 0 || x > ref.w - 1 || y > ref.h - 1) continue;
                at.push_back({dx, dy});
                value.push_back(ref.at(x, y));
            }
    }
    bool ready() const { return at.size() >= 100; }
    // melhora (centro, giro, tamanho) neste quadro partindo do que veio; devolve a correlação do
    // retângulo, ou -1 se não achou encaixe perto (e deixa como estava)
    double refine(const Image& img, Point& center, double& angle, double& scale) const {
        const size_t n = at.size();
        if (!ready()) return -1;
        double v[6] = {center.x, center.y, angle, scale, 1, 0};           // x, y, giro, tamanho, contraste, brilho
        std::vector<double> diff, sorted;
        std::vector<size_t> used;
        std::vector<double> jac;
        double ncc = 0;
        for (int round = 0; round < 60; round++) {
            const double c = std::cos(v[2]), s = std::sin(v[2]);
            diff.clear(); used.clear(); jac.clear();
            double sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
            for (size_t i = 0; i < n; i++) {
                const double rx = c * at[i].x - s * at[i].y, ry = s * at[i].x + c * at[i].y;
                const double x = v[0] + v[3] * rx, y = v[1] + v[3] * ry;
                if (x < 1 || y < 1 || x > img.w - 2 || y > img.h - 2) continue;
                const double seen = img.at(x, y), gx = (img.at(x + 1, y) - img.at(x - 1, y)) / 2, gy = (img.at(x, y + 1) - img.at(x, y - 1)) / 2;
                const double t = value[i];
                diff.push_back(seen - (v[4] * t + v[5]));
                used.push_back(i);
                const double j[6] = {gx, gy, v[3] * (-gx * ry + gy * rx), gx * rx + gy * ry, -t, -1};
                jac.insert(jac.end(), j, j + 6);
                sa += seen; sb += t; saa += seen * seen; sbb += t * t; sab += seen * t;
            }
            const double m = (double)used.size();
            if (m < n / 2.0) return -1;
            const double spread = (saa - sa * sa / m) * (sbb - sb * sb / m);
            ncc = spread > 1e-9 ? (sab - sa * sb / m) / std::sqrt(spread) : 0;
            // o que destoa (algo na frente, fundo que passou atrás) pesa menos
            sorted.clear();
            for (double d : diff) sorted.push_back(std::fabs(d));
            std::nth_element(sorted.begin(), sorted.begin() + sorted.size() / 2, sorted.end());
            const double limit = std::max(3.0, 2.0 * sorted[sorted.size() / 2]);
            double a[6][7] = {};
            for (size_t k = 0; k < diff.size(); k++) {
                const double weight = std::fabs(diff[k]) <= limit ? 1 : limit / std::fabs(diff[k]);
                const double* j = &jac[k * 6];
                for (int p = 0; p < 6; p++) {
                    for (int q = 0; q < 6; q++) a[p][q] += weight * j[p] * j[q];
                    a[p][6] -= weight * j[p] * diff[k];
                }
            }
            for (int p = 0; p < 6; p++) a[p][p] *= 1.001;
            for (int p = 0; p < 6; p++) {                                 // eliminação com troca de linha
                int top = p;
                for (int q = p + 1; q < 6; q++)
                    if (std::fabs(a[q][p]) > std::fabs(a[top][p])) top = q;
                if (std::fabs(a[top][p]) < 1e-9) return -1;
                for (int k = 0; k < 7; k++) std::swap(a[p][k], a[top][k]);
                for (int q = 0; q < 6; q++) {
                    if (q == p) continue;
                    const double f = a[q][p] / a[p][p];
                    for (int k = p; k < 7; k++) a[q][k] -= f * a[p][k];
                }
            }
            double step[6];
            for (int p = 0; p < 6; p++) step[p] = a[p][6] / a[p][p];
            for (int p = 0; p < 6; p++) v[p] += step[p];
            if (std::hypot(v[0] - center.x, v[1] - center.y) > 16 || std::fabs(v[2] - angle) > 0.12 || std::fabs(v[3] / scale - 1) > 0.12) return -1;
            if (std::fabs(step[0]) < 0.005 && std::fabs(step[1]) < 0.005 && std::fabs(step[2]) * reach < 0.01 && std::fabs(step[3]) * reach < 0.01) break;
        }
        center = {v[0], v[1]};
        angle = v[2];
        scale = v[3];
        return ncc;
    }
};

struct Pose { bool has = false; Point center; double angle = 0, scale = 1; };

const double kSure = 0.9;       // o retângulo bateu tão bem que manda, mesmo longe do que os pontos disseram

// troca o encaixe dos pontos pelo do retângulo inteiro, quando ele é melhor. Parte de dois lugares (o
// quadro anterior andando no mesmo passo, e o que os pontos dizem) e fica com o que bater mais
bool settle(const Whole& whole, const Image& img, const Pose& last, const Pose* older, Point center, Fit& f) {
    if (!whole.ready()) return false;
    Point a = last.center, b = f.apply(center);
    if (older) a = {2 * last.center.x - older->center.x, 2 * last.center.y - older->center.y};
    double angleA = last.angle, scaleA = last.scale, angleB = f.angle, scaleB = f.scale;
    const Point fromPoints = b;
    const double first = whole.refine(img, a, angleA, scaleA), second = whole.refine(img, b, angleB, scaleB);
    const bool one = first >= second;
    const double ncc = one ? first : second;
    const Point c = one ? a : b;
    const double angle = one ? angleA : angleB, scale = one ? scaleA : scaleB;
    double off = angle - f.angle;
    off -= 6.283185307179586 * std::floor(off / 6.283185307179586 + 0.5);
    const bool near = std::hypot(c.x - fromPoints.x, c.y - fromPoints.y) <= 3 && std::fabs(off) <= 0.03 && std::fabs(scale / f.scale - 1) <= 0.02;
    if (ncc < (near ? 0.75 : kSure)) return false;
    f.from = center;
    f.to = c;
    f.angle += off;
    f.scale = scale;
    return ncc >= kSure;
}
struct Result {
    std::vector<Pose> at;
    int lostForward = -1, lostBackward = -1;
};

// loose: área — alguns pontos podem se perder, vale o que a maioria diz
Result track(const std::vector<Image>& frames, int ref, bool forward, bool backward, const std::vector<Point>& start,
             Point center, bool loose, const Whole& whole = Whole()) {
    const int n = (int)frames.size(), count = (int)start.size();
    Result res;
    res.at.assign(n, {});
    res.at[ref] = {true, center, 0, 1};
    std::vector<Image> small;
    for (const Image& f : frames) small.push_back(half(f));
    for (int dir : {1, -1}) {
        if (dir > 0 ? !forward : !backward) continue;
        std::vector<Point> here = start, velocity(count);
        std::vector<Shape> shape(count);
        double turned = 0, before = 0;
        int weak = 0;                                   // quadros fracos seguidos até aqui
        int known = ref;                                // último quadro confiável: é com ele que se compara
        for (int i = ref + dir; i >= 0 && i < n; i += dir) {
            std::vector<Point> now(count);
            std::vector<double> score(count);
            std::vector<int> good;
            for (int k = 0; k < count; k++) {
                const double gap = std::abs(i - known);
                Shape as = shape[k];
                const Match m = step(frames[known], small[known], frames[i], small[i], frames[ref], here[k],
                                     {velocity[k].x * gap, velocity[k].y * gap}, start[k], as);
                now[k] = m.p;
                // o que saiu do quadro não conta: ali a comparação é com a borda repetida
                const bool out = m.p.x < 1 || m.p.y < 1 || m.p.x > frames[i].w - 2 || m.p.y > frames[i].h - 2;
                score[k] = out ? -1 : m.score;
                if (score[k] >= kLost) {
                    shape[k] = as;
                    good.push_back(k);
                }
            }
            const size_t need = loose ? (size_t)std::max(std::min(count, 3), count / 3) : (size_t)count;
            const bool doubtful = good.size() < need;
            if (doubtful) {                             // aceita por pouco tempo os que ainda parecem
                good.clear();
                for (int k = 0; k < count; k++)
                    if (score[k] >= kWeak) good.push_back(k);
            }
            if (good.size() < need || (doubtful && weak >= kPatience)) {
                const int first = i - dir * weak;       // perdeu onde a dúvida começou
                for (int j = first; j != i; j += dir) res.at[j] = {};
                (dir > 0 ? res.lostForward : res.lostBackward) = first;
                break;
            }
            Fit f = loose ? agree(start, now, good) : fit(start, now, good);
            const int two = i - 2 * dir;
            const bool sure = loose && settle(whole, frames[i], res.at[i - dir], two >= 0 && two < n && res.at[two].has ? &res.at[two] : nullptr, center, f);
            weak = doubtful && !sure ? weak + 1 : 0;
            // área: poucos pontos na beirada dão um encaixe torto. Centro fora do quadro, ou um salto de
            // giro ou tamanho de um quadro para o outro, é alvo perdido
            if (loose) {
                const Point c = f.apply(center);
                const Pose& last = res.at[i - dir];
                double swing = f.angle - before;
                swing -= 6.283185307179586 * std::floor(swing / 6.283185307179586 + 0.5);
                if (c.x < 0 || c.y < 0 || c.x > frames[i].w - 1 || c.y > frames[i].h - 1 || std::fabs(f.scale / last.scale - 1) > 0.12 ||
                    std::fabs(swing) > 0.25) {
                    (dir > 0 ? res.lostForward : res.lostBackward) = i;
                    break;
                }
            }
            for (int k = 0; k < count; k++) {
                if (std::find(good.begin(), good.end(), k) == good.end()) {      // volta para onde a maioria diz
                    now[k] = f.apply(start[k]);
                    shape[k] = {f.angle, f.scale};
                }
            }
            if (!doubtful || sure) {
                const double gap = std::abs(i - known);
                for (int k = 0; k < count; k++) velocity[k] = {(now[k].x - here[k].x) / gap, (now[k].y - here[k].y) / gap};
                here = now;
                known = i;
            }
            // o ângulo não pula de +180 para -180 no meio do caminho
            double step_angle = f.angle - before;
            step_angle -= 6.283185307179586 * std::floor(step_angle / 6.283185307179586 + 0.5);
            turned += step_angle;
            before = f.angle;
            res.at[i] = {true, f.apply(center), turned, f.scale};
        }
    }
    return res;
}

}  // namespace vetrack

#ifndef VE_TRACK_TEST
int main(int argc, char** argv) {
    using namespace vetrack;
    const std::string mode = argc > 5 ? argv[5] : "";
    if (!((mode == "p" && (argc == 8 || argc == 10)) || (mode == "a" && argc == 10))) {
        fprintf(stderr, "uso: ve-track largura altura quadro_ref f|b|fb p x y [x2 y2] | a x0 y0 x1 y1\n");
        return 2;
    }
    const int w = atoi(argv[1]), h = atoi(argv[2]), ref = atoi(argv[3]);
    const std::string way = argv[4];
    if (w < 16 || h < 16 || w > 4096 || h > 4096) return 2;
    std::vector<Image> frames;
    size_t bytes = 0;
    while (true) {
        Image f;
        f.w = w;
        f.h = h;
        f.px.resize((size_t)w * h);
        if (fread(f.px.data(), 1, f.px.size(), stdin) != f.px.size()) break;
        bytes += f.px.size();
        if (bytes > 1600u * 1024 * 1024) {
            fprintf(stderr, "trecho longo demais\n");
            return 3;
        }
        frames.push_back(std::move(f));
        if (frames.size() % 30 == 0) fprintf(stderr, "lidos %zu\n", frames.size());
    }
    if (ref < 0 || ref >= (int)frames.size()) {
        fprintf(stderr, "quadro de referência fora do trecho (%zu quadros)\n", frames.size());
        return 4;
    }
    std::vector<Point> start;
    Point center;
    Whole whole;
    if (mode == "p") {
        for (int i = 6; i + 1 < argc; i += 2) start.push_back({atof(argv[i]), atof(argv[i + 1])});
        std::vector<float> probe;
        for (size_t k = 0; k < start.size(); k++) {
            center.x += start[k].x / start.size();
            center.y += start[k].y / start.size();
            if (!patch(frames[ref], start[k], kHalf, probe)) {
                printf("{\"error\":\"flat\",\"point\":%zu}\n", k);
                return 0;
            }
        }
    } else {
        const double x0 = atof(argv[6]), y0 = atof(argv[7]), x1 = atof(argv[8]), y1 = atof(argv[9]);
        start = choose(frames[ref], std::min(x0, x1), std::min(y0, y1), std::max(x0, x1), std::max(y0, y1));
        center = {(x0 + x1) / 2, (y0 + y1) / 2};
        whole = Whole(frames[ref], center, std::fabs(x1 - x0), std::fabs(y1 - y0));
        if (start.size() < 3) {
            printf("{\"error\":\"flat\",\"point\":0}\n");
            return 0;
        }
    }
    const Result r = track(frames, ref, way.find('f') != std::string::npos, way.find('b') != std::string::npos, start, center, mode == "a", whole);
    printf("{\"ref\":%d,\"lostForward\":%d,\"lostBackward\":%d,\"points\":[", ref, r.lostForward, r.lostBackward);
    for (size_t k = 0; k < start.size(); k++) printf("%s[%.2f,%.2f]", k ? "," : "", start[k].x, start[k].y);
    printf("],\"frames\":[");
    for (size_t i = 0; i < frames.size(); i++) {
        if (i) putchar(',');
        const Pose& p = r.at[i];
        if (!p.has) printf("null");
        else printf("[%.3f,%.3f,%.6f,%.6f]", p.center.x, p.center.y, p.angle, p.scale);
    }
    printf("]}\n");
    return 0;
}
#endif
