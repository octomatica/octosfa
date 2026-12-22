import 'package:photo_capture/photo_capture.dart';

import '../l10n/language.dart';
import 'capture_journal.dart';
import 'picked_photos.dart';

/// How the app stores photos (RFC-1 «Фото», ADR-0147 p. 6): 1600 px on the long side, JPEG 80.
const photoSettings = PhotoCaptureSettings(
  sizeLimit: PhotoSizeLimit(longSide: 1600, shortSide: 1600),
  quality: 80,
);

/// The texts of the camera of `photo_capture` in the app's language (ADR-0147 p. 8).
PhotoCaptureStrings photoCaptureStrings(AppLocalizations l10n) =>
    PhotoCaptureStrings(
      captureFailed: l10n.photoCaptureFailed,
      flash: l10n.photoCaptureFlash,
      takePhoto: l10n.photoCaptureTakePhoto,
      done: l10n.photoCaptureDone,
      permissionDenied: l10n.photoCaptureDenied,
      openSettings: l10n.photoCaptureSettings,
      openFailed: l10n.photoCaptureOpenFailed,
      retry: l10n.photoCaptureRetry,
      deletePhoto: l10n.photoCaptureDelete,
    );

/// The camera and the photo pipeline of the app, one per app (ADR-0147 p. 1, 7): one
/// [PhotoProcessingService] serves both the camera and the gallery, so the platform codec has one
/// queue and a quick series never holds several full-size pictures at once.
class AppPhotos {
  AppPhotos._(this.processing, this.camera, this.picked, this.journal);

  /// [strings] is read every time the camera opens (the language may change); [camera] and
  /// [processing] replace the platform in tests.
  factory AppPhotos({
    required CaptureJournal journal,
    required AppLocalizations Function() strings,
    PhotoProcessingService? processing,
    CameraGateway Function()? camera,
    HeifToJpeg? heifToJpeg,
  }) {
    final service =
        processing ?? PhotoProcessingServiceImpl(NativePhotoResizer());
    return AppPhotos._(
      service,
      PhotoCapture(
        strings: () => photoCaptureStrings(strings()),
        processing: service,
        camera: camera,
      ),
      PickedPhotoProcessor(
        service,
        settings: photoSettings,
        heifToJpeg: heifToJpeg,
      ),
      journal,
    );
  }

  final PhotoProcessingService processing;

  /// The in-app camera; open it with [photoSettings].
  final PhotoCapture camera;

  /// A picture of the gallery into a stored photo.
  final PickedPhotoProcessor picked;

  /// Frames of the camera still in its cache, deleted at the next start if the app is killed.
  final CaptureJournal journal;
}
