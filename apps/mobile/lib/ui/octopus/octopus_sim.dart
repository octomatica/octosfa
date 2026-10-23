import 'dart:math';
import 'dart:ui' show Size;

/// The digital octopus of octomatica.io, ported from `assets/brand/octomatica-octopus.html` (#143).
///
/// Particles (digits 0/1 and dots) are pulled to the body by springs; tentacles are chains of
/// [armSegments] links that reach for the finger with FABRIK. No Flutter here: [OctopusPainter]
/// draws it, [OctopusView] drives it. Local units: side view, «forward» is +x.

const double _tau = pi * 2;

double _clamp(double v, double a, double b) => v < a ? a : (v > b ? b : v);
double _lerp(double a, double b, double t) => a + (b - a) * t;
double _smooth(double e0, double e1, double x) {
  final t = _clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

double _angDiff(double a, double b) {
  var d = (b - a) % _tau;
  if (d > pi) d -= _tau;
  if (d < -pi) d += _tau;
  return d;
}

/// What is handy to tune.
class OctopusConfig {
  const OctopusConfig({
    this.swimSpeed = 90,
    this.jetPeriod = 1.7,
    this.hoverJetPeriod = 2.8,
    this.introHold = 3.6,
    this.noticeRadius = 520,
    this.idleForget = 2.6,
    this.thinkEvery = (5, 8),
    this.randomFlipsPerSec = 8,
    this.scatterRadius = 70,
    this.drones = 32,
    this.flowMantle = 12,
    this.flowArms = 1.1,
    this.autoClickEvery = (9, 22),
  });

  /// Average swimming speed, px/s at scale 1.
  final double swimSpeed;

  /// Jet period while swimming, s.
  final double jetPeriod;

  /// «Breathing» period while hovering, s.
  final double hoverJetPeriod;

  /// How long it hangs after the assembly, s.
  final double introHold;

  /// A finger closer than this: the octopus is interested, px.
  final double noticeRadius;

  /// Seconds without a touch before it swims on.
  final double idleForget;

  /// Interval of the «thinking» wave of bits, s.
  final (double, double) thinkEvery;

  /// Random 0↔1 flips per second.
  final double randomFlipsPerSec;

  /// Radius of the push by a fast finger, px.
  final double scatterRadius;

  /// Digits flying out on a tap.
  final int drones;

  /// Flow of digits along the mantle, units/s.
  final double flowMantle;

  /// Flow along tentacles, cells/s.
  final double flowArms;

  /// Interval of the tap it makes on its own, s.
  final (double, double) autoClickEvery;
}

const int glyphMin = 3;
const int glyphMax = 12;

const int kindMantle = 0;
const int kindArm = 1;
const int kindPupil = 2;

const int armSegments = 22;
const double _armLen = 205;

class _Ellipse {
  const _Ellipse(this.cx, this.cy, this.rx, this.ry, this.rot);
  final double cx, cy, rx, ry, rot;
}

class _Eye {
  const _Eye(this.x, this.y, this.r, {required this.main});
  final double x, y, r;
  final bool main;
}

const _mantle = [
  _Ellipse(60, -20, 74, 48, -0.12),
  _Ellipse(22, -10, 52, 40, -0.12),
  _Ellipse(-2, 0, 40, 37, 0),
];
const _eyes = [_Eye(-6, -12, 12, main: true), _Eye(17, -23, 8, main: false)];

double _shapeF(double x, double y) {
  var m = double.infinity;
  for (final e in _mantle) {
    final c = cos(-e.rot), s = sin(-e.rot);
    final dx = x - e.cx, dy = y - e.cy;
    final u = dx * c - dy * s, v = dx * s + dy * c;
    final f = (u * u) / (e.rx * e.rx) + (v * v) / (e.ry * e.ry);
    if (f < m) m = f;
  }
  return m;
}

bool _nearEye(double x, double y, double pad) => _eyes.any(
  (e) => sqrt((x - e.x) * (x - e.x) + (y - e.y) * (y - e.y)) < e.r + pad,
);

/// Digit size by depth in the body (0 centre of the mantle … 1 tip of a tentacle); 0 = a dot.
double _sizeForDepth(double d) {
  if (d < 0.3) return _lerp(10, 9, d / 0.3);
  if (d < 0.6) return _lerp(9, 5, (d - 0.3) / 0.3);
  if (d < 0.8) return _lerp(5, 3, (d - 0.6) / 0.2);
  return 0;
}

class _Pt {
  double x = 0, y = 0;
}

class _Arm {
  _Arm({
    required this.i,
    required this.far,
    required this.rx,
    required this.ry,
    required this.fan,
    required this.len,
    required this.w0,
    required this.ph,
    required this.curl,
  });
  final int i;
  final bool far;
  final double rx, ry, fan, len, w0, ph, curl;
  final List<_Pt> c = List.generate(armSegments + 1, (_) => _Pt());
  final List<_Pt> t = List.generate(armSegments + 1, (_) => _Pt());
  final List<_Pt> f = List.generate(armSegments + 1, (_) => _Pt());
  double reach = 0;
  double width(double s) => w0 * pow(1 - s, 0.85) + 1.4;
}

/// A digit sent circling around a tap.
class OctopusMission {
  OctopusMission(this.t0, this.dur, this.cx, this.cy, this.a0, this.r);
  final double t0, dur, cx, cy, a0, r;
}

class _Wave {
  _Wave(this.id, this.x, this.y, this.t0, this.speed, this.strength);
  final int id;
  final double x, y, t0, speed, strength;
}

/// One dot or digit.
class OctopusParticle {
  OctopusParticle(this.kind, this.bit, this.ph);
  final int kind;
  int bit;
  final double ph;
  double x = 0, y = 0, vx = 0, vy = 0, tx = 0, ty = 0;
  double flash = 0;
  int lastWave = -1;
  OctopusMission? mission;
  double delay = 0;

  /// Alpha and size of the last frame, set by [OctopusSim.prepareFrame].
  double da = 0, ds = 0;
  double fade = 1;
  bool flow = false, jumped = false, glyph = false;
  double lx = 0, ly = 0, xmin = 0, xmax = 0;
  double size = 1.5, alpha = 1, k = 0.12;
  int layer = 1;
  int arm = 0;
  double s = 0, v = 0, fa = 1;
  int eye = 0;
  double u = 0, w = 0;
}

class _Body {
  double x = 0,
      y = 0,
      vx = 0,
      vy = 0,
      ang = 0,
      flip = 1,
      fv = 1,
      cos = 1,
      sin = 0;
  double phase = 0, c = 0, open = 0, hover = 1, face = 1;
}

class _Pointer {
  double x = -1e4, y = -1e4, speed = 0, dx = 0, dy = 0;
  bool inside = false;
  double lastMove = -1e9;
  double pt = 0;
}

class OctopusSim {
  OctopusSim({
    Size size = const Size(1, 1),
    this.maxParticles = 2600,
    this.minScale = 0.5,
    this.config = const OctopusConfig(),
    this.reducedMotion = false,
    this.autoTap = true,
    Random? random,
    this.seed = 73311,
  }) : _live = random ?? Random() {
    _nextAuto = _autoDelay(first: true);
    resize(size);
  }

  final int maxParticles;
  final double minScale;
  final OctopusConfig config;

  /// «Reduce motion»: one calm pose, nothing moves ([drawStatic]).
  final bool reducedMotion;

  /// The octopus taps on its own now and then, like a visitor (a swarm of digits).
  final bool autoTap;
  final Random _live;
  final int seed;

  late Random _rnd;
  double width = 1, height = 1;
  double _s = 1, _gs = 1;
  double time = 0, startT = 0;
  bool _built = false;
  double _density = 1;

  final List<_Arm> _arms = [];
  List<OctopusParticle> particles = [];
  List<OctopusParticle> glyphs = [];
  List<OctopusParticle> _pupils = [];

  final _body = _Body();
  final _home = _Pt();
  final _mouse = _Pointer();
  final _gaze = _Pt();
  final _eyeW = [_Pt(), _Pt()];
  bool _curious = false;
  int _reachIdx = -1;
  double _tapT0 = -1e9, _lastClick = -1e9;
  final List<_Wave> _waves = [];
  int _waveId = 0;
  double _nextThink = 4, _nextBlink = 2, _blinkT0 = -1e9, _flipAcc = 0;
  double _nextAuto = 0;
  double _blinkScale = 1;
  double _tx = 0, _ty = 0;

  /// Scale of the picture; digit sizes follow it slowly.
  double get scale => _s;
  double get bodyX => _body.x;
  double get bodyY => _body.y;
  bool get curious => _curious;
  int get reachingArm => _reachIdx;
  double get blinkScale => _blinkScale;
  double get gazeX => _gaze.x;
  double get gazeY => _gaze.y;
  double get eyeX => _eyeW[0].x;
  double get eyeY => _eyeW[0].y;
  int get particleCount => particles.length;
  int get glyphCount => glyphs.length;
  double get density => _density;

  /// Particles flying out on a tap.
  int get droneCount => particles.where((p) => p.mission != null).length;
  int get waveCount => _waves.length;

  double _autoDelay({bool first = false}) {
    final (a, b) = config.autoClickEvery;
    if (first) return time + 6 + _live.nextDouble() * 6;
    return time + a + _live.nextDouble() * (b - a);
  }

  // --- size and build -------------------------------------------------------------------------

  /// Sets the area of the picture; builds on the first call and when the size really changes.
  void resize(Size size) {
    final w = max(1.0, size.width), h = max(1.0, size.height);
    if (_built && (w - width).abs() < 1 && (h - height).abs() < 1) return;
    final relX = _built ? _body.x / width : 0.5;
    final relY = _built ? _body.y / height : 0.36;
    final first = !_built;
    width = w;
    height = h;
    _s = _clamp(min(w / 1050, h / 640), minScale, 1.6);
    _gs = _clamp(sqrt(_s), 0.85, 1.12);
    _home.x = w * 0.32;
    _home.y = h * 0.38;
    _buildWithin();
    _body.x = relX * w;
    _body.y = relY * h;
    _body.cos = cos(_body.ang);
    _body.sin = sin(_body.ang);
    _snapAll();
    if (first && !reducedMotion) {
      // Assembly from scattered dots.
      for (final p in particles) {
        p.x = _live.nextDouble() * w;
        p.y = _live.nextDouble() * h;
      }
      startT = time;
    } else {
      startT = time - 10;
    }
    _built = true;
    if (reducedMotion) drawStatic();
  }

  /// Builds with the lowest density that fits [maxParticles] (cheap phones). Digits and pupils stay;
  /// only the fill and the outline thin out.
  void _buildWithin() {
    var d = 1.0;
    for (var attempt = 0; attempt < 6; attempt++) {
      _build(d);
      if (particles.length <= maxParticles || d < 0.05) break;
      final fixed = particles
          .where((p) => p.glyph || p.kind == kindPupil)
          .length;
      final thin = particles.length - fixed;
      if (thin <= 0) break;
      d = max(0.05, d * 0.97 * (maxParticles - fixed) / thin);
    }
    _density = d;
    final excess = particles.length - maxParticles;
    if (excess > 0) {
      // Spacing only gets near the limit: drop the rest of the dots at random.
      final dots =
          particles.where((p) => !p.glyph && p.kind != kindPupil).toList()
            ..shuffle(_rnd);
      final dropped = dots.take(min(excess, dots.length)).toSet();
      particles = particles.where((p) => !dropped.contains(p)).toList();
      glyphs = particles.where((p) => p.glyph).toList();
      _pupils = particles.where((p) => p.kind == kindPupil).toList();
    }
  }

  OctopusParticle _mk(
    int kind, {
    required int layer,
    required double k,
    bool glyph = false,
    double size = 1.5,
    double alpha = 1,
  }) {
    final p = OctopusParticle(
      kind,
      _rnd.nextDouble() < 0.5 ? 0 : 1,
      _rnd.nextDouble() * _tau,
    );
    p.layer = layer;
    p.k = k;
    p.glyph = glyph;
    p.size = size;
    p.alpha = alpha;
    particles.add(p);
    return p;
  }

  void _build(double density) {
    _rnd = Random(seed);
    final dd = sqrt(density);
    _arms.clear();
    for (var i = 0; i < 8; i++) {
      final th = (105 + i * 13.5) * pi / 180;
      final far = i % 2 == 1;
      final rr = far ? 26.0 : 31.0;
      _arms.add(
        _Arm(
          i: i,
          far: far,
          rx: -2 + cos(th) * rr,
          ry: sin(th) * rr * 0.95,
          fan: _lerp(-0.6, 0.32, i / 7),
          len: _armLen * (0.86 + _rnd.nextDouble() * 0.26) * (far ? 0.92 : 1),
          w0: far ? 16 : 22,
          ph: _rnd.nextDouble() * _tau,
          curl: (i % 3 == 0 ? -1 : 1) * (0.6 + _rnd.nextDouble() * 0.5),
        ),
      );
    }
    particles = [];
    final sc = _s, g = _gs;

    // Mantle: readable digits on a sparse grid with shifted rows.
    final sp = 9.6 * g / sc, spy = 12 * g / sc;
    var row = 0;
    for (var y = -80.0; y <= 42; y += spy, row++) {
      for (var x = -48 + (row % 2) * sp * 0.5; x <= 140; x += sp) {
        final jx = x + (_rnd.nextDouble() - 0.5) * sp * 0.35;
        final jy = y + (_rnd.nextDouble() - 0.5) * spy * 0.3;
        final f = _shapeF(jx, jy);
        if (f >= 0.97 || _nearEye(jx, jy, 3)) continue;
        var xmin = jx, xmax = jx;
        while (_shapeF(xmin - 0.5, jy) < 0.97) {
          xmin -= 0.5;
        }
        while (_shapeF(xmax + 0.5, jy) < 0.97) {
          xmax += 0.5;
        }
        final p = _mk(
          kindMantle,
          layer: 2,
          k: 0.2,
          glyph: true,
          size: _sizeForDepth(0.04 + 0.24 * f) * g,
        );
        p.lx = jx;
        p.ly = jy;
        p.flow = true;
        p.xmin = xmin;
        p.xmax = xmax;
      }
    }
    // Mantle: light fill of dots and the outline.
    final fillSp = 4.6 / sc / dd;
    for (var y = -80.0; y <= 42; y += fillSp) {
      for (var x = -48.0; x <= 140; x += fillSp) {
        final jx = x + (_rnd.nextDouble() - 0.5) * fillSp;
        final jy = y + (_rnd.nextDouble() - 0.5) * fillSp;
        final f = _shapeF(jx, jy);
        if (f >= 1 || _nearEye(jx, jy, 1)) continue;
        final p = _mk(
          kindMantle,
          layer: 1,
          k: 0.12,
          alpha: 0.16 + 0.14 * (1 - f),
        );
        p.lx = jx;
        p.ly = jy;
      }
    }
    final rimSp = 2.2 / sc / dd;
    for (var y = -82.0; y <= 44; y += rimSp) {
      for (var x = -50.0; x <= 142; x += rimSp) {
        final jx = x + (_rnd.nextDouble() - 0.5) * rimSp;
        final jy = y + (_rnd.nextDouble() - 0.5) * rimSp;
        final f = _shapeF(jx, jy);
        if (f < 0.88 || f >= 1) continue;
        final p = _mk(kindMantle, layer: 1, k: 0.12, size: 1.4, alpha: 0.38);
        p.lx = jx;
        p.ly = jy;
      }
    }

    // Tentacles: digits shrink towards the tip and turn into dots.
    for (final arm in _arms) {
      final lpx = arm.len * sc;
      final lay = arm.far ? 0 : 3;
      final fa = arm.far ? 0.5 : 1.0;
      var s = 0.03;
      while (s < 0.995) {
        final d = 0.3 + 0.7 * s;
        final sz = _sizeForDepth(d) * g;
        final glyph = sz >= 3.2;
        final step = glyph ? sz * 1.15 : 2.3;
        final wpx = arm.width(s) * sc;
        final n = max(1, (wpx / (glyph ? sz * 0.95 : 2.2)).round());
        for (var j = 0; j < n; j++) {
          final v = n == 1
              ? (_rnd.nextDouble() - 0.5) * 0.3
              : _lerp(-0.8, 0.8, j / (n - 1)) + (_rnd.nextDouble() - 0.5) * 0.2;
          final p = _mk(
            kindArm,
            layer: lay,
            k: glyph ? 0.2 : 0.11,
            glyph: glyph,
            size: glyph ? sz : 1.5,
            alpha: (glyph ? 0.9 : 0.75) * fa * (1 - 0.2 * s),
          );
          p.arm = arm.i;
          p.s = _clamp(
            s + (_rnd.nextDouble() - 0.5) * step / lpx * 0.5,
            0,
            0.999,
          );
          p.v = v;
          p.flow = glyph;
          p.fa = fa;
        }
        s += step / lpx;
      }
      final contourStep = 2.4 / lpx / density;
      for (var s2 = 0.02; s2 < 0.985; s2 += contourStep) {
        for (final v in const [-0.95, 0.95]) {
          final p = _mk(
            kindArm,
            layer: lay,
            k: 0.12,
            size: 1.4,
            alpha: 0.32 * fa,
          );
          p.arm = arm.i;
          p.s = s2;
          p.v = v + (_rnd.nextDouble() - 0.5) * 0.08;
          p.fa = fa;
        }
        if (s2 < 0.8 && _rnd.nextDouble() < 0.55 * density) {
          final n = max(1, (arm.width(s2) * sc / 4.5).round());
          for (var j = 0; j < n; j++) {
            final p = _mk(
              kindArm,
              layer: lay,
              k: 0.12,
              size: 1.4,
              alpha: 0.14 * fa,
            );
            p.arm = arm.i;
            p.s = s2;
            p.v = (_rnd.nextDouble() * 2 - 1) * 0.85;
            p.fa = fa;
          }
        }
      }
      for (var s3 = 0.07; s3 < 0.9; s3 += (7 - 3 * s3) / lpx) {
        for (final (ds, v) in [(0.0, -0.62), (1.2 / lpx, -0.76)]) {
          final p = _mk(kindArm, layer: lay, k: 0.12, alpha: 0.42 * fa);
          p.arm = arm.i;
          p.s = s3 + ds;
          p.v = v;
          p.fa = fa;
        }
      }
    }

    // Pupils: dense clusters of dots, with a highlight in the main eye.
    for (var ei = 0; ei < _eyes.length; ei++) {
      final e = _eyes[ei];
      final n = e.main ? 74 : 32;
      var c = 0;
      while (c < n) {
        final u = _rnd.nextDouble() * 2 - 1, w = _rnd.nextDouble() * 2 - 1;
        if (u * u + w * w > 1) continue;
        if (e.main &&
            sqrt((u + 0.32) * (u + 0.32) + (w + 0.3) * (w + 0.3)) < 0.27) {
          continue;
        }
        final p = _mk(kindPupil, layer: 5, k: 0.35, size: 1.7);
        p.eye = ei;
        p.u = u;
        p.w = w;
        c++;
      }
    }

    particles.sort((a, b) => a.layer - b.layer);
    glyphs = particles.where((p) => p.glyph).toList();
    _pupils = particles.where((p) => p.kind == kindPupil).toList();
    for (final p in particles) {
      p.delay = 0.1 + _rnd.nextDouble() * 0.9;
    }
  }

  // --- world ----------------------------------------------------------------------------------

  void _toWorld(double lx, double ly) {
    final y2 = ly * _body.fv;
    _tx = _body.x + (lx * _body.cos - y2 * _body.sin) * _s;
    _ty = _body.y + (lx * _body.sin + y2 * _body.cos) * _s;
  }

  void _spawnWave(double x, double y, double speed, double strength) {
    _waves.add(_Wave(++_waveId, x, y, time, speed, strength));
  }

  bool get _active =>
      _mouse.inside && (time - _mouse.lastMove) < config.idleForget;

  // --- input ----------------------------------------------------------------------------------

  /// The finger moved; [timeStamp] is the event's own time (several events can fall in one frame).
  void pointerMove(double x, double y, Duration timeStamp) {
    final inside = x >= 0 && y >= 0 && x <= width && y <= height;
    final now = timeStamp.inMicroseconds / 1000;
    if (_mouse.inside && inside) {
      final dtm = max(8.0, now - _mouse.pt);
      final dist = sqrt(
        (x - _mouse.x) * (x - _mouse.x) + (y - _mouse.y) * (y - _mouse.y),
      );
      _mouse.speed = max(_mouse.speed, dist / dtm * 16.7);
      _mouse.dx = (x - _mouse.x) / dtm * 16.7;
      _mouse.dy = (y - _mouse.y) / dtm * 16.7;
    }
    _mouse.x = x;
    _mouse.y = y;
    _mouse.inside = inside;
    _mouse.pt = now;
    if (inside) _mouse.lastMove = time;
  }

  /// A tap: a wave of bits and a swarm of digits from the point.
  void pointerDown(double x, double y) {
    _mouse.x = x;
    _mouse.y = y;
    _mouse.inside = true;
    _mouse.lastMove = time;
    if (time - _lastClick < 0.6 || reducedMotion) return;
    _lastClick = time;
    _spawnWave(x, y, 420, 0.75);
    _tapT0 = time;
    _launchDrones(x, y);
  }

  /// The finger is up: the octopus stays for [OctopusConfig.idleForget], then swims on.
  void pointerUp() {
    _mouse.speed = 0;
    _mouse.dx = 0;
    _mouse.dy = 0;
    _mouse.lastMove = time;
  }

  // --- frame ----------------------------------------------------------------------------------

  void step(double dt) {
    time += dt;
    _stepBody(dt);
    _stepEyes(dt);
    _stepArms(dt, instant: false);
    _stepFlow(dt);
    _computeTargets();
    _integrate(dt);
    _stepBits(dt);
    if (autoTap && time >= _nextAuto) {
      final rx = _live.nextDouble() * 320 - 160,
          ry = _live.nextDouble() * 200 - 40;
      pointerDown(
        _clamp(_body.x + rx, 40, max(40, width - 40)),
        _clamp(_body.y + ry, 40, max(40, height - 40)),
      );
      _nextAuto = _autoDelay();
    }
  }

  /// A calm pose with no motion («reduce motion»).
  void drawStatic() {
    _body.hover = 1;
    _body.face = 1;
    _body.ang = 0;
    _body.flip = _body.fv = 1;
    _body.cos = 1;
    _body.sin = 0;
    _body.x = width * 0.45;
    _body.y = height * 0.36;
    _snapAll();
  }

  void _snapAll() {
    for (var i = 0; i < _eyes.length; i++) {
      _toWorld(_eyes[i].x, _eyes[i].y);
      _eyeW[i]
        ..x = _tx
        ..y = _ty;
    }
    _stepArms(1 / 60, instant: true);
    _computeTargets();
    for (final p in particles) {
      p
        ..x = p.tx
        ..y = p.ty
        ..vx = 0
        ..vy = 0;
    }
  }

  void _shiftAll(double dx, double dy) {
    _body.x += dx;
    _body.y += dy;
    for (final a in _arms) {
      for (final pts in [a.c, a.t]) {
        for (final p in pts) {
          p.x += dx;
          p.y += dy;
        }
      }
    }
    for (final p in particles) {
      p.x += dx;
      p.y += dy;
      p.tx += dx;
      p.ty += dy;
      p.mission = null;
    }
  }

  void _stepBody(double dt) {
    final active = _active;
    final intro = time - startT < config.introHold ? 1 : 0;
    final dm = sqrt(pow(_mouse.x - _body.x, 2) + pow(_mouse.y - _body.y, 2));
    final r = config.noticeRadius * max(_s, 0.7);
    final was = _curious;
    _curious = active && intro == 0 && dm < (_curious ? r * 1.5 : r);
    if (_curious && !was) _spawnWave(_eyeW[0].x, _eyeW[0].y, 300, 0.7);

    final want = max(intro.toDouble(), _curious ? 1.0 : 0.0);
    _body.hover +=
        (want - _body.hover) *
        (1 - exp(-dt * (want > _body.hover ? 1.8 : 0.9)));
    final hv = _body.hover;

    final period = _lerp(config.jetPeriod, config.hoverJetPeriod, hv);
    _body.phase = (_body.phase + dt / period) % 1;
    final ph = _body.phase;
    _body.c = ph < 0.28 ? sin(pi * ph / 0.28) : 0;
    _body.open = _smooth(0.25, 0.7, ph) - _smooth(0.86, 1, ph);

    final thrust = config.swimSpeed * 9 * _s * _body.c;
    final tyPath =
        height * 0.40 +
        height * 0.07 * sin(_body.x / width * _tau * 0.75 + 1.3);
    final axS = cos(_body.ang) * thrust - _body.vx * 1.6;
    final ayS =
        sin(_body.ang) * thrust * 0.5 +
        (tyPath - _body.y) * 1.0 -
        _body.vy * 1.6;

    var gx = _home.x, gy = _home.y;
    if (_curious) {
      gx = _mouse.x - 30 * _s;
      gy = _mouse.y - 150 * _s;
    }
    gx = _clamp(gx, 60 * _s, max(60 * _s, width - 200 * _s));
    gy =
        _clamp(gy, 110 * _s, max(110 * _s, height - 90 * _s)) +
        sin(time * 1.1) * 6 * _s;
    final axH = (gx - _body.x) * 1.6 - _body.vx * 2.3;
    final ayH = (gy - _body.y) * 1.6 - _body.vy * 2.3 - _body.c * 40 * _s;

    _body.vx += _lerp(axS, axH, hv) * dt;
    _body.vy += _lerp(ayS, ayH, hv) * dt;
    _body.x += _body.vx * dt;
    _body.y += _body.vy * dt;

    final swimT = _clamp(atan2(_body.vy, max(_body.vx, 20 * _s)), -0.22, 0.22);
    final hovT = _curious
        ? _clamp(
            atan2(_mouse.y - _body.y, (_mouse.x - _body.x).abs() + 200 * _s),
            -0.22,
            0.22,
          )
        : 0.0;
    final tgt = swimT + _angDiff(swimT, hovT) * hv;
    _body.ang += _angDiff(_body.ang, tgt) * (1 - exp(-dt * 2.4));
    _body.flip += (1 - _body.flip) * (1 - exp(-dt * 3.2));
    _body.fv = (_body.flip < 0 ? -1 : 1) * max(_body.flip.abs(), 0.22);
    _body.cos = cos(_body.ang);
    _body.sin = sin(_body.ang);

    // Swam off the right edge: appears on the left.
    if (hv < 0.05 && _body.x > width + _armLen * _s + 80) {
      _shiftAll(-150 * _s - _body.x, 0);
    }
  }

  void _stepArms(double dt, {required bool instant}) {
    final hv = _body.hover;
    final spread = _lerp(
      _lerp(0.3, 1.0, _body.open),
      1.25 + 0.15 * _body.open,
      hv,
    );
    final droop = -0.35 * hv;
    final wAmp = _lerp(0.18 + 0.14 * _body.open, 0.42, hv);
    final om = _lerp(4.4, 1.7, hv);
    final curlA = _lerp(0.12, 0.6, hv);
    final active = _active;

    for (final arm in _arms) {
      _toWorld(arm.rx, arm.ry);
      arm.t[0]
        ..x = _tx
        ..y = _ty;
    }

    var best = -1;
    var bestD = double.infinity, curD = double.infinity;
    if (_curious && active && hv > 0.6) {
      for (final arm in _arms) {
        if (arm.far) continue;
        final d = sqrt(
          pow(arm.t[0].x - _mouse.x, 2) + pow(arm.t[0].y - _mouse.y, 2),
        );
        if (arm.i == _reachIdx) curD = d;
        if (d < bestD && d < arm.len * _s * 1.15) {
          bestD = d;
          best = arm.i;
        }
      }
      if (_reachIdx >= 0 &&
          curD < _arms[_reachIdx].len * _s * 1.15 &&
          curD < bestD * 1.25) {
        best = _reachIdx;
      }
    }
    _reachIdx = best;

    for (final arm in _arms) {
      final seg = arm.len * _s / armSegments;
      final t = arm.t, c = arm.c;
      for (var k = 1; k <= armSegments; k++) {
        final s = (k - 0.5) / armSegments;
        final a =
            pi +
            droop +
            arm.fan * spread +
            wAmp * pow(s, 1.3) * sin(_tau * 0.9 * s - om * time + arm.ph) +
            curlA * arm.curl * pow(s, 2.4);
        final lx = cos(a), ly = sin(a) * _body.fv;
        final wx = lx * _body.cos - ly * _body.sin,
            wy = lx * _body.sin + ly * _body.cos;
        final l = sqrt(wx * wx + wy * wy);
        final ll = l == 0 ? 1.0 : l;
        t[k].x = t[k - 1].x + wx / ll * seg;
        t[k].y = t[k - 1].y + wy / ll * seg;
      }

      arm.reach +=
          ((arm.i == _reachIdx ? 1 : 0) - arm.reach) * (1 - exp(-dt * 3));
      if (arm.reach > 0.002) {
        _fabrik(arm, seg);
      }

      // Inertia: tips lag more, link length is kept.
      c[0]
        ..x = t[0].x
        ..y = t[0].y;
      for (var k = 1; k <= armSegments; k++) {
        if (instant) {
          c[k]
            ..x = t[k].x
            ..y = t[k].y;
          continue;
        }
        final s = k / armSegments;
        final f = min(0.8, _lerp(0.45, 0.11, s) + arm.reach * 0.3);
        final a = 1 - pow(1 - f, dt * 60);
        c[k].x += (t[k].x - c[k].x) * a;
        c[k].y += (t[k].y - c[k].y) * a;
        final dx = c[k].x - c[k - 1].x, dy = c[k].y - c[k - 1].y;
        final l = sqrt(dx * dx + dy * dy);
        final ll = l == 0 ? 1.0 : l;
        c[k].x = c[k - 1].x + dx / ll * seg;
        c[k].y = c[k - 1].y + dy / ll * seg;
      }
    }
  }

  /// FABRIK: the tip to the finger, the base fixed.
  void _fabrik(_Arm arm, double seg) {
    final t = arm.t, f = arm.f;
    final total = seg * armSegments;
    var gx = _mouse.x, gy = _mouse.y;
    final rdx = gx - t[0].x, rdy = gy - t[0].y;
    final rdRaw = sqrt(rdx * rdx + rdy * rdy);
    final rd = rdRaw == 0 ? 1.0 : rdRaw;
    final tp = (time - _tapT0) / 0.35;
    if (tp >= 0 && tp < 1) {
      gx += rdx / rd * 14 * _s * sin(pi * tp);
      gy += rdy / rd * 14 * _s * sin(pi * tp);
    }
    gx += sin(time * 5.1) * 3 * _s;
    gy += cos(time * 4.3) * 3 * _s;
    final gd = sqrt(pow(gx - t[0].x, 2) + pow(gy - t[0].y, 2));
    if (gd > total * 0.96) {
      gx = t[0].x + (gx - t[0].x) / gd * total * 0.96;
      gy = t[0].y + (gy - t[0].y) / gd * total * 0.96;
    }
    for (var k = 0; k <= armSegments; k++) {
      f[k]
        ..x = t[k].x
        ..y = t[k].y;
    }
    for (var it = 0; it < 4; it++) {
      f[armSegments]
        ..x = gx
        ..y = gy;
      for (var k = armSegments - 1; k >= 0; k--) {
        final dx = f[k].x - f[k + 1].x, dy = f[k].y - f[k + 1].y;
        final l = sqrt(dx * dx + dy * dy);
        final ll = l == 0 ? 1.0 : l;
        f[k].x = f[k + 1].x + dx / ll * seg;
        f[k].y = f[k + 1].y + dy / ll * seg;
      }
      f[0]
        ..x = t[0].x
        ..y = t[0].y;
      for (var k = 1; k <= armSegments; k++) {
        final dx = f[k].x - f[k - 1].x, dy = f[k].y - f[k - 1].y;
        final l = sqrt(dx * dx + dy * dy);
        final ll = l == 0 ? 1.0 : l;
        f[k].x = f[k - 1].x + dx / ll * seg;
        f[k].y = f[k - 1].y + dy / ll * seg;
      }
    }
    final r = arm.reach * arm.reach * (3 - 2 * arm.reach);
    for (var k = 1; k <= armSegments; k++) {
      t[k].x = _lerp(t[k].x, f[k].x, r);
      t[k].y = _lerp(t[k].y, f[k].y, r);
    }
  }

  void _stepEyes(double dt) {
    for (var i = 0; i < _eyes.length; i++) {
      _toWorld(_eyes[i].x, _eyes[i].y);
      _eyeW[i]
        ..x = _tx
        ..y = _ty;
    }
    double lx, ly;
    if (_active) {
      lx = _mouse.x;
      ly = _mouse.y;
    } else {
      final fx = _lerp(_body.cos, _body.face, _body.hover);
      final fy = _lerp(_body.sin, 0.15, _body.hover);
      lx = _eyeW[0].x + fx * 300 + sin(time * 0.5) * 120;
      ly = _eyeW[0].y + fy * 300 + sin(time * 0.37 + 1) * 80;
    }
    final gx = lx - _eyeW[0].x, gy = ly - _eyeW[0].y;
    final glRaw = sqrt(gx * gx + gy * gy);
    final gl = glRaw == 0 ? 1.0 : glRaw;
    final m = min(1.0, gl / 120);
    final a = 1 - exp(-dt * 8);
    _gaze.x += (gx / gl * m - _gaze.x) * a;
    _gaze.y += (gy / gl * m - _gaze.y) * a;

    if (time > _nextBlink) {
      _blinkT0 = time;
      // Sometimes a double blink.
      _nextBlink =
          time +
          (_live.nextDouble() < 0.2 ? 0.28 : 2.5 + _live.nextDouble() * 3.5);
    }
    final bp = (time - _blinkT0) / 0.17;
    _blinkScale = bp >= 0 && bp < 1 ? 1 - 0.92 * sin(pi * bp) : 1;
  }

  /// Digits flow along the mantle to the tentacles and along them to the tips.
  void _stepFlow(double dt) {
    final boost = 1 + _body.c * 1.2;
    for (final p in glyphs) {
      if (!p.flow || p.mission != null) continue;
      if (p.kind == kindMantle) {
        p.lx -= config.flowMantle * boost * dt;
        if (p.lx < p.xmin) {
          p.lx += p.xmax - p.xmin;
          p.bit = _live.nextBool() ? 1 : 0;
          p.jumped = true;
        }
        final f = min(1.0, _shapeF(p.lx, p.ly));
        p.size =
            _sizeForDepth(0.04 + 0.24 * f) *
            _gs *
            _lerp(1, 0.8, _smooth(0.55, 1, f));
        p.alpha = 1 - 0.3 * _smooth(0.5, 1, f);
        var fe =
            _smooth(p.xmin, p.xmin + 8, p.lx) *
            (1 - _smooth(p.xmax - 8, p.xmax, p.lx));
        for (final e in _eyes) {
          fe *= _smooth(
            e.r + 1,
            e.r + 6,
            sqrt(pow(p.lx - e.x, 2) + pow(p.ly - e.y, 2)),
          );
        }
        p.fade = fe;
      } else {
        final arm = _arms[p.arm];
        final cell = max(_sizeForDepth(0.3 + 0.7 * p.s) * _gs, 2.2) * 1.15;
        p.s += config.flowArms * boost * cell / (arm.len * _s) * dt;
        if (p.s > 0.74) {
          p.s -= 0.71;
          p.bit = _live.nextBool() ? 1 : 0;
          p.jumped = true;
        }
        p.size = _sizeForDepth(0.3 + 0.7 * p.s) * _gs;
        p.alpha = 0.9 * p.fa * (1 - 0.2 * p.s);
        p.fade = _smooth(0.03, 0.09, p.s) * (1 - _smooth(0.62, 0.74, p.s));
      }
    }
  }

  void _computeTargets() {
    final sq = _body.c * _lerp(1, 0.45, _body.hover);
    final br = 0.025 * sin(time * 1.5);
    final sgn = _body.fv < 0 ? -1 : 1;
    for (final p in particles) {
      if (p.kind == kindMantle) {
        var lx = p.lx, ly = p.ly;
        if (lx > 12) {
          lx = 12 + (lx - 12) * (1 + 0.10 * sq + br);
          ly = -16 + (ly + 16) * (1 - 0.17 * sq + br);
        }
        _toWorld(lx, ly);
        final wob = p.glyph ? 0.5 : 0.9;
        p.tx = _tx + sin(time * 1.3 + p.ph) * wob;
        p.ty = _ty + cos(time * 1.1 + p.ph * 1.7) * wob;
      } else if (p.kind == kindArm) {
        final arm = _arms[p.arm], c = arm.c;
        final fs = p.s * armSegments;
        final k = min(armSegments - 1, fs.floor());
        final fr = fs - k;
        final a = c[k], b = c[k + 1];
        final dx = b.x - a.x, dy = b.y - a.y;
        final lRaw = sqrt(dx * dx + dy * dy);
        final l = lRaw == 0 ? 1.0 : lRaw;
        final hw = arm.width(p.s) * _s * 0.5 * p.v * sgn;
        final wob = p.glyph ? 0.5 : 0.9;
        p.tx = a.x + dx * fr - dy / l * hw + sin(time * 1.3 + p.ph) * wob;
        p.ty = a.y + dy * fr + dx / l * hw + cos(time * 1.1 + p.ph * 1.7) * wob;
      } else {
        final e = _eyes[p.eye], ew = _eyeW[p.eye];
        final off = 0.3 * e.r * _s;
        // Pupils are always horizontal, like a real octopus.
        p.tx = ew.x + _gaze.x * off + p.u * e.r * 0.62 * _s;
        p.ty = ew.y + _gaze.y * off + p.w * e.r * 0.5 * _s * _blinkScale;
      }
      if (p.jumped) {
        p.jumped = false;
        if (p.mission == null) {
          p
            ..x = p.tx
            ..y = p.ty
            ..vx = 0
            ..vy = 0;
        }
      }
      final m = p.mission;
      if (m != null) {
        final pr = time - m.t0;
        if (pr > m.dur) {
          p.mission = null;
        } else if (pr >= 0) {
          final a = m.a0 + pr * 2.4;
          p.tx = m.cx + cos(a) * m.r;
          p.ty = m.cy + sin(a) * m.r * 0.85;
          p.flash = max(p.flash, 0.85);
        }
      }
    }
  }

  void _integrate(double dt) {
    final dtf = min(dt * 60, 3.0);
    final asmT = time - startT;
    final ms = _mouse.speed;
    final scatter = _mouse.inside && ms > 6;
    final rad = config.scatterRadius, r2 = rad * rad;
    final dampG = pow(0.7, dtf).toDouble(), dampD = pow(0.75, dtf).toDouble();
    final fl = pow(0.955, dtf).toDouble();
    for (final p in particles) {
      var k = p.k;
      if (p.mission != null) k *= 0.45;
      if (asmT < 3) k *= 0.04 + 0.96 * _smooth(p.delay, p.delay + 1.3, asmT);
      p.vx += (p.tx - p.x) * k * dtf;
      p.vy += (p.ty - p.y) * k * dtf;
      if (scatter) {
        final dx = p.x - _mouse.x, dy = p.y - _mouse.y, d2 = dx * dx + dy * dy;
        if (d2 < r2 && d2 > 0.01) {
          final d = sqrt(d2),
              fall = 1 - d / rad,
              f = fall * min(ms, 40) * 0.12 * dtf;
          p.vx += dx / d * f + _mouse.dx * fall * 0.08 * dtf;
          p.vy += dy / d * f + _mouse.dy * fall * 0.08 * dtf;
        }
      }
      final damp = p.glyph ? dampG : dampD;
      p.vx *= damp;
      p.vy *= damp;
      p.x += p.vx * dtf;
      p.y += p.vy * dtf;
      p.flash *= fl;
    }
    final md = pow(0.82, dtf).toDouble();
    _mouse.speed *= md;
    _mouse.dx *= md;
    _mouse.dy *= md;
  }

  void _stepBits(double dt) {
    if (time > _nextThink && time - startT > 2.5) {
      _spawnWave(_eyeW[0].x, _eyeW[0].y, 240, 0.55);
      final (a, b) = config.thinkEvery;
      _nextThink = time + a + _live.nextDouble() * (b - a);
    }
    for (var wi = _waves.length - 1; wi >= 0; wi--) {
      final w = _waves[wi], r = (time - w.t0) * w.speed;
      if (r > 1000) {
        _waves.removeAt(wi);
        continue;
      }
      final r2 = r * r, rin = max(0.0, r - 40), rin2 = rin * rin;
      for (final p in particles) {
        if (p.lastWave == w.id || p.kind == kindPupil) continue;
        final dx = p.x - w.x, dy = p.y - w.y, d2 = dx * dx + dy * dy;
        if (d2 <= r2 && d2 >= rin2) {
          p.lastWave = w.id;
          if (p.glyph) {
            p.bit ^= 1;
            p.flash = max(p.flash, w.strength);
          } else {
            p.flash = max(p.flash, w.strength * 0.7);
          }
        }
      }
    }
    _flipAcc += config.randomFlipsPerSec * dt;
    while (_flipAcc >= 1 && glyphs.isNotEmpty) {
      _flipAcc -= 1;
      final g = glyphs[_live.nextInt(glyphs.length)];
      g.bit ^= 1;
      g.flash = max(g.flash, 0.3);
    }
  }

  void _launchDrones(double x, double y) {
    final cand =
        glyphs
            .where(
              (p) => p.kind == kindMantle && p.size >= 7 && p.mission == null,
            )
            .toList()
          ..shuffle(_live);
    final n = min(config.drones, cand.length);
    for (var i = 0; i < n; i++) {
      cand[i].mission = OctopusMission(
        time + i * 0.025,
        2.2,
        x,
        y,
        i / n * _tau,
        (40 + _live.nextDouble() * 16) * max(_s, 0.7),
      );
    }
  }

  // --- for the painter ------------------------------------------------------------------------

  /// Alpha and size of every particle for this frame (into [OctopusParticle.da] and `.ds`).
  void prepareFrame() {
    final asmT = time - startT;
    for (final p in particles) {
      if (p.kind == kindPupil) continue;
      var a = p.alpha * p.fade * (0.84 + 0.16 * sin(time * 1.7 + p.ph));
      if (asmT < 3) a *= 0.25 + 0.75 * _smooth(p.delay, p.delay + 1.3, asmT);
      a = min(1.0, a + p.flash * 0.25);
      var sz = p.size;
      if (p.glyph) {
        final disp = sqrt(pow(p.x - p.tx, 2) + pow(p.y - p.ty, 2));
        // A digit scattered by a finger shrinks to a dot.
        sz =
            p.size * (0.6 + 0.4 * p.fade) * _clamp(1 - (disp - 5) / 38, 0.2, 1);
        if (p.mission != null) sz = max(sz, 7);
      }
      p.da = a;
      p.ds = sz;
    }
  }

  /// Opacity of the pupils during the assembly.
  double get pupilAlpha {
    final asmT = time - startT;
    return asmT < 3 ? _smooth(1.2, 2.6, asmT) : 1;
  }

  List<OctopusParticle> get pupils => _pupils;
}
