// Curvas com vários pontos (Quicar, Elástico): as mesmas da aba CURVAS (client/tabs/curves/curves.js).
// De (0,0) a (1,1); cada ponto do meio vira um keyframe.
#pragma once
#include <algorithm>
#include <cmath>
#include <vector>

namespace shapes {
struct Point { double x, y, ix, iy, ox, oy; };          // o ponto, a alça que chega e a que sai
using Curve = std::vector<Point>;

inline Curve single(const double* c) { return {{0, 0, 0, 0, c[0], c[1]}, {1, 1, c[2], c[3], 1, 1}}; }

template <class F>
Curve sampled(F f, const std::vector<double>& xs) {
    const double e = 1e-5;
    Curve c;
    for (double x : xs) c.push_back({x, f(x), x, f(x), x, f(x)});
    for (size_t i = 0; i + 1 < c.size(); i++) {
        Point &a = c[i], &b = c[i + 1];
        const double h = b.x - a.x;
        // inclinação medida por dentro do trecho: nas pontas exatas a função pode ter um degrau
        const double da = (f(a.x + 2 * e) - f(a.x + e)) / e, db = (f(b.x - e) - f(b.x - 2 * e)) / e;
        a.ox = a.x + h / 3; a.oy = a.y + da * h / 3;
        b.ix = b.x - h / 3; b.iy = b.y - db * h / 3;
    }
    return c;
}
inline const Curve& bounce() {
    static const Curve c = sampled([](double u) {
        const double n = 7.5625, d = 2.75;
        if (u < 1 / d) return n * u * u;
        if (u < 2 / d) { u -= 1.5 / d; return n * u * u + 0.75; }
        if (u < 2.5 / d) { u -= 2.25 / d; return n * u * u + 0.9375; }
        u -= 2.625 / d;
        return n * u * u + 0.984375;
    }, {0, 1 / 2.75, 2 / 2.75, 2.5 / 2.75, 1});
    return c;
}
inline const Curve& elastic() {
    static const Curve c = sampled([](double u) {
        return u <= 0 ? 0 : u >= 1 ? 1 : std::pow(2, -10 * u) * std::sin((u * 10 - 0.75) * (2 * M_PI / 3)) + 1;
    }, {0, 0.075, 0.15, 0.225, 0.3, 0.45, 0.6, 0.75, 1});
    return c;
}

// passa do começo ou do fim? (até 3% é da mão, ao puxar a alça)
inline bool beyond(const double* c) { return std::min(c[1], c[3]) < -0.03 || std::max(c[1], c[3]) > 1.03; }

// divide um trecho bezier (4 valores) no parâmetro t
inline void cut(const double* p, double t, double* left, double* right) {
    auto mix = [t](double u, double v) { return u + (v - u) * t; };
    const double q0 = mix(p[0], p[1]), q1 = mix(p[1], p[2]), q2 = mix(p[2], p[3]), r0 = mix(q0, q1), r1 = mix(q1, q2), m = mix(r0, r1);
    const double a[4] = {p[0], q0, r0, m}, b[4] = {m, r1, q2, p[3]};
    std::copy(a, a + 4, left);
    std::copy(b, b + 4, right);
}

// Posição: entre dois keyframes o Premiere só anda para a frente no caminho. Onde a curva vira, ela é
// cortada ali, sem mudar o desenho, e ganha um keyframe.
inline Curve turns(const Curve& c) {
    Curve out{c.front()};
    for (size_t i = 0; i + 1 < c.size(); i++) {
        const Point a = c[i], b = c[i + 1];
        double x[4] = {a.x, a.ox, b.ix, b.x}, y[4] = {a.y, a.oy, b.iy, b.y}, l[4], r[4], lx[4], rx[4];
        const double d0 = y[1] - y[0], d1 = y[2] - y[1], d2 = y[3] - y[2];
        const double A = d0 - 2 * d1 + d2, B = 2 * (d1 - d0), C = d0;
        std::vector<double> roots;
        if (std::fabs(A) < 1e-9) { if (std::fabs(B) > 1e-9) roots = {-C / B}; }
        else {
            const double q = B * B - 4 * A * C;
            if (q > 0) roots = {(-B - std::sqrt(q)) / (2 * A), (-B + std::sqrt(q)) / (2 * A)};
        }
        roots.erase(std::remove_if(roots.begin(), roots.end(), [](double t) { return !(t > 0.002 && t < 0.998); }), roots.end());
        std::sort(roots.begin(), roots.end());
        double done = 0;
        for (double root : roots) {
            const double t = (root - done) / (1 - done);
            done = root;
            cut(x, t, lx, rx);
            cut(y, t, l, r);
            out.back().ox = lx[1]; out.back().oy = l[1];
            out.push_back({lx[3], l[3], lx[2], l[2], 0, 0});
            std::copy(rx, rx + 4, x);
            std::copy(r, r + 4, y);
        }
        out.back().ox = x[1]; out.back().oy = y[1];
        out.push_back({b.x, b.y, x[2], y[2], b.ox, b.oy});
    }
    return out;
}
}  // namespace shapes
