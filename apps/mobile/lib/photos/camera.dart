import 'package:camera/camera.dart';
import 'package:flutter/widgets.dart';

// The app's own camera (RFC-4 «Фото»); the gallery is offered only for a question with
// `allow_gallery`. The screen talks to [CameraSource]; [PluginCameraSource] is the `camera`
// plugin, tests use a fake.

/// Opens the back camera.
abstract interface class CameraSource {
  /// Throws [CameraUnavailableException] if there is no camera or no permission.
  Future<CameraSession> open();
}

/// An open camera: its live preview and the shutter.
abstract interface class CameraSession {
  Widget preview();

  /// Takes a picture; returns the path of the JPEG the camera wrote.
  Future<String> takePicture();

  Future<void> close();
}

class CameraUnavailableException implements Exception {
  const CameraUnavailableException(this.code);

  /// `no_camera`, `denied` or the plugin's error code.
  final String code;

  @override
  String toString() => 'CameraUnavailableException($code)';
}

/// [CameraSource] over the `camera` plugin.
class PluginCameraSource implements CameraSource {
  const PluginCameraSource();

  @override
  Future<CameraSession> open() async {
    try {
      final cameras = await availableCameras();
      if (cameras.isEmpty) throw const CameraUnavailableException('no_camera');
      final back = cameras.firstWhere(
        (c) => c.lensDirection == CameraLensDirection.back,
        orElse: () => cameras.first,
      );
      // 1080p is enough for a 1600 px photo and quick to scale down on a budget phone.
      final controller = CameraController(
        back,
        ResolutionPreset.veryHigh,
        enableAudio: false,
        imageFormatGroup: ImageFormatGroup.jpeg,
      );
      await controller.initialize();
      return _PluginSession(controller);
    } on CameraException catch (e) {
      throw CameraUnavailableException(
        e.code == 'CameraAccessDenied' ? 'denied' : e.code,
      );
    }
  }
}

class _PluginSession implements CameraSession {
  _PluginSession(this._controller);

  final CameraController _controller;

  @override
  Widget preview() => CameraPreview(_controller);

  @override
  Future<String> takePicture() async => (await _controller.takePicture()).path;

  @override
  Future<void> close() => _controller.dispose();
}
