import 'dart:async';

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import '../tokens/tokens.dart';
import 'octopus_atlas.dart';
import 'octopus_painter.dart';
import 'octopus_sim.dart';

/// The living octopus of the sign-in screen (#143): follows a finger, reacts to taps, swims on its
/// own. Everything is drawn here, nothing is loaded. It stops when the app is not in the
/// foreground or the screen is covered, and with «reduce motion» it is one still picture.
class OctopusView extends StatefulWidget {
  const OctopusView({
    super.key,
    this.maxParticles = 2600,
    this.minScale = 0.6,
    this.sim,
  });

  /// A cheap Android phone gets the same octopus with a thinner fill (the digits stay).
  final int maxParticles;
  final double minScale;

  /// A ready simulation, for tests.
  final OctopusSim? sim;

  @override
  State<OctopusView> createState() => _OctopusViewState();
}

class _OctopusViewState extends State<OctopusView>
    with SingleTickerProviderStateMixin {
  final _frame = _FrameClock();
  final _atlas = ValueNotifier<OctopusAtlas?>(null);
  late final Ticker _ticker;
  late final AppLifecycleListener _lifecycle;
  OctopusSim? _sim;
  Duration _last = Duration.zero;
  bool _reduced = false;
  bool _foreground = true;
  double _dpr = 0;

  @override
  void initState() {
    super.initState();
    _ticker = createTicker(_onTick);
    _lifecycle = AppLifecycleListener(
      onStateChange: (state) {
        _foreground = state == AppLifecycleState.resumed;
        _sync();
      },
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final media = MediaQuery.of(context);
    final reduced = media.disableAnimations;
    if (reduced != _reduced && _sim != null && widget.sim == null) {
      _sim = null; // built again for the new setting
    }
    _reduced = reduced;
    final dpr = media.devicePixelRatio.clamp(1.0, 2.0);
    if (dpr != _dpr) {
      _dpr = dpr;
      unawaited(_buildAtlas(dpr));
    }
    _sync();
  }

  Future<void> _buildAtlas(double dpr) async {
    final atlas = await OctopusAtlas.create(dpr);
    if (!mounted || dpr != _dpr) {
      atlas.dispose();
      return;
    }
    final old = _atlas.value;
    _atlas.value = atlas;
    old?.dispose();
  }

  /// Runs only while the app is in front, and not with «reduce motion».
  void _sync() {
    final run = _foreground && !_reduced && _sim != null;
    if (run && !_ticker.isActive) {
      _last = Duration.zero;
      _ticker.start();
    } else if (!run && _ticker.isActive) {
      _ticker.stop();
    }
  }

  void _onTick(Duration elapsed) {
    final sim = _sim;
    if (sim == null) return;
    final dt = _last == Duration.zero
        ? 1 / 60
        : ((elapsed - _last).inMicroseconds / 1e6).clamp(0.0, 1 / 20);
    _last = elapsed;
    sim.step(dt);
    _frame.notify();
  }

  OctopusSim _simFor(Size size) {
    var sim = _sim;
    if (sim == null) {
      sim =
          widget.sim ??
          OctopusSim(
            maxParticles: widget.maxParticles,
            minScale: widget.minScale,
            reducedMotion: _reduced,
          );
      _sim = sim;
    }
    sim.resize(size);
    return sim;
  }

  @override
  void dispose() {
    _ticker.dispose();
    _lifecycle.dispose();
    _atlas.value?.dispose();
    _atlas.dispose();
    _frame.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    _ticker.muted = !TickerMode.valuesOf(context).enabled;
    final colors = SfaColors.of(context);
    return ExcludeSemantics(
      child: ColoredBox(
        color: colors.background,
        child: LayoutBuilder(
          builder: (context, constraints) {
            final size = constraints.biggest;
            if (!size.isFinite || size.isEmpty) return const SizedBox.shrink();
            final sim = _simFor(size);
            WidgetsBinding.instance.addPostFrameCallback((_) => _sync());
            return Listener(
              behavior: HitTestBehavior.opaque,
              onPointerDown: (e) {
                sim.pointerMove(
                  e.localPosition.dx,
                  e.localPosition.dy,
                  e.timeStamp,
                );
                sim.pointerDown(e.localPosition.dx, e.localPosition.dy);
              },
              onPointerMove: (e) => sim.pointerMove(
                e.localPosition.dx,
                e.localPosition.dy,
                e.timeStamp,
              ),
              onPointerUp: (_) => sim.pointerUp(),
              onPointerCancel: (_) => sim.pointerUp(),
              child: RepaintBoundary(
                child: CustomPaint(
                  size: size,
                  painter: OctopusPainter(
                    sim: sim,
                    atlas: _atlas,
                    ink: colors.textPrimary,
                    accent: colors.accent,
                    repaint: _frame,
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

/// Tells the painter a frame is ready.
class _FrameClock extends ChangeNotifier {
  void notify() => notifyListeners();
}
