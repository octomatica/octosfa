import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';

import '../../l10n/language.dart';
import '../../photos/camera.dart';
import '../../ui/tokens/tokens.dart';

/// Full-screen camera of the app (RFC-4 «Съёмка»): the shutter at the bottom centre, then a
/// preview with «Retake» / «Done». «Done» hands the shot over and opens the next one, until
/// [limit] shots are kept; null means no limit. The count of shots kept since it opened stays on
/// top, so the worker sees each «Done» was saved. Returns when the worker closes it or the limit
/// is reached.
class CameraScreen extends StatefulWidget {
  const CameraScreen({
    super.key,
    required this.camera,
    required this.onDone,
    this.limit,
  });

  final CameraSource camera;

  /// A kept shot; the caller processes and stores it.
  final void Function(String shotPath) onDone;
  final int? limit;

  @override
  State<CameraScreen> createState() => _CameraScreenState();
}

class _CameraScreenState extends State<CameraScreen>
    with WidgetsBindingObserver {
  CameraSession? _session;
  Object? _error;
  String? _shot;
  bool _busy = false;
  int _kept = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_open());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_session?.close());
    final shot = _shot;
    if (shot != null) _delete(shot);
    super.dispose();
  }

  // The OS takes the camera away from a hidden app: close it and open it again on return.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    switch (state) {
      case AppLifecycleState.inactive || AppLifecycleState.hidden:
        final session = _session;
        _session = null;
        if (session != null) {
          setState(() {});
          unawaited(session.close());
        }
      case AppLifecycleState.resumed:
        if (_session == null) unawaited(_open());
      case AppLifecycleState.paused || AppLifecycleState.detached:
        break;
    }
  }

  Future<void> _open() async {
    try {
      final session = await widget.camera.open();
      if (!mounted) {
        await session.close();
        return;
      }
      setState(() {
        _session = session;
        _error = null;
      });
    } on CameraUnavailableException catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _capture() async {
    final session = _session;
    if (session == null || _busy) return;
    setState(() => _busy = true);
    try {
      final path = await session.takePicture();
      if (mounted) setState(() => _shot = path);
    } on Exception catch (e) {
      if (mounted) setState(() => _error = e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _retake() {
    final shot = _shot;
    if (shot != null) _delete(shot);
    setState(() => _shot = null);
  }

  void _done() {
    final shot = _shot;
    if (shot == null) return;
    widget.onDone(shot);
    _kept++;
    setState(() => _shot = null);
    final limit = widget.limit;
    if (limit != null && _kept >= limit) Navigator.of(context).pop();
  }

  static void _delete(String path) {
    final file = File(path);
    if (file.existsSync()) file.deleteSync();
  }

  @override
  Widget build(BuildContext context) {
    final shot = _shot;
    final session = _session;
    final Widget view;
    if (_error != null) {
      final denied =
          _error is CameraUnavailableException &&
          (_error! as CameraUnavailableException).code == 'denied';
      view = Center(
        child: Padding(
          padding: const EdgeInsets.all(SfaSpacing.xl),
          child: Text(
            denied ? context.l10n.cameraDenied : context.l10n.cameraUnavailable,
            key: const Key('camera.error'),
            textAlign: TextAlign.center,
            style: const TextStyle(color: SfaCameraColors.foreground),
          ),
        ),
      );
    } else if (shot != null) {
      view = Image.file(File(shot), fit: BoxFit.contain);
    } else if (session != null) {
      view = Center(child: session.preview());
    } else {
      view = const SizedBox.expand();
    }
    return Scaffold(
      backgroundColor: SfaCameraColors.background,
      body: Stack(
        fit: StackFit.expand,
        children: [
          view,
          SafeArea(
            child: Align(
              alignment: Alignment.topLeft,
              child: IconButton(
                key: const Key('camera.close'),
                tooltip: context.l10n.cameraClose,
                color: SfaCameraColors.foreground,
                icon: const Icon(Icons.close),
                onPressed: () => Navigator.of(context).pop(),
              ),
            ),
          ),
          if (_kept > 0)
            SafeArea(
              child: Align(
                alignment: Alignment.topCenter,
                child: Padding(
                  padding: const EdgeInsets.only(top: SfaSpacing.s),
                  child: _KeptCount(kept: _kept, limit: widget.limit),
                ),
              ),
            ),
          SafeArea(
            child: Align(
              alignment: Alignment.bottomCenter,
              child: Padding(
                padding: const EdgeInsets.all(SfaSpacing.xl),
                child: shot != null
                    ? Row(
                        children: [
                          Expanded(
                            child: OutlinedButton(
                              key: const Key('camera.retake'),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: SfaCameraColors.foreground,
                                side: const BorderSide(
                                  color: SfaCameraColors.foreground,
                                ),
                              ),
                              onPressed: _retake,
                              child: Text(context.l10n.cameraRetake),
                            ),
                          ),
                          const SizedBox(width: SfaSpacing.l),
                          Expanded(
                            child: FilledButton(
                              key: const Key('camera.done'),
                              onPressed: _done,
                              child: Text(context.l10n.done),
                            ),
                          ),
                        ],
                      )
                    : Semantics(
                        button: true,
                        label: context.l10n.cameraShutter,
                        child: GestureDetector(
                          key: const Key('camera.shutter'),
                          onTap: session == null ? null : _capture,
                          child: Container(
                            width: SfaSize.shutter,
                            height: SfaSize.shutter,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: _busy
                                  ? SfaCameraColors.muted
                                  : SfaCameraColors.foreground,
                              border: Border.all(
                                color: SfaCameraColors.muted,
                                width: SfaSize.shutterRing,
                              ),
                            ),
                          ),
                        ),
                      ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// «2 of 3 saved», or «2 saved» with no limit; read out when it changes.
class _KeptCount extends StatelessWidget {
  const _KeptCount({required this.kept, required this.limit});

  final int kept;
  final int? limit;

  @override
  Widget build(BuildContext context) {
    final limit = this.limit;
    final text = limit == null
        ? context.l10n.cameraSaved(kept)
        : context.l10n.cameraSavedOf(kept, limit);
    return Semantics(
      liveRegion: true,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: SfaCameraColors.scrim,
          borderRadius: BorderRadius.circular(SfaRadius.control),
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: SfaSpacing.m,
            vertical: SfaSpacing.s,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.check_circle,
                size: SfaSize.icon,
                color: SfaCameraColors.foreground,
              ),
              const SizedBox(width: SfaSpacing.xs),
              Text(
                text,
                key: const Key('camera.kept'),
                style: const TextStyle(
                  color: SfaCameraColors.foreground,
                  fontSize: SfaTypeScale.body,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
