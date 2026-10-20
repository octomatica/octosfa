import 'dart:io';

import 'package:uuid/uuid.dart';

import '../data/field_data.dart';
import '../data/visits.dart';
import '../location/geolocation.dart';
import '../photos/camera.dart';
import '../photos/gallery.dart';
import '../photos/photo_processing.dart' as photos;
import '../sync/sync_status.dart';

/// Turns a camera shot or a gallery picture into the stored photo; returns its EXIF time (see
/// `processPhoto`).
typedef PhotoProcessor = Future<DateTime?> Function(
  String source,
  String target,
);

/// What the field screens work with (RFC-4): the local data, the visit store, location, the
/// camera and the gallery. Platform parts are replaced in tests.
class FieldWork {
  FieldWork({
    required this.data,
    required this.visits,
    required this.location,
    required this.camera,
    required this.photosDirectory,
    this.gallery = const PluginGallerySource(),
    this.processPhoto = photos.processPhoto,
    this.onError,
    this.deleteDatabaseKey,
    DateTime Function()? clock,
    String Function()? newId,
  }) : clock = clock ?? DateTime.now,
       newId = newId ?? const Uuid().v4;

  final FieldData data;
  final VisitStore visits;
  final Geolocation location;
  final CameraSource camera;

  /// Pictures for questions with `allow_gallery` (RFC-4 «Фото»).
  final GallerySource gallery;

  /// Where photos are kept until uploaded.
  final Directory photosDirectory;
  final PhotoProcessor processPhoto;

  /// Unexpected errors (Sentry in the app).
  final void Function(Object error, StackTrace stack)? onError;

  /// Test hook of the staging build (ADR-0042 p. 9): forgets the database key as a failed Keystore
  /// would; null in other builds.
  final Future<void> Function()? deleteDatabaseKey;

  final DateTime Function() clock;
  final String Function() newId;

  /// Path of the stored file of photo [id].
  String photoPath(String id) => '${photosDirectory.path}/$id.jpg';
}

/// The sync as the field screens see it: its state and its triggers (RFC-1, RFC-4).
class SyncControls {
  const SyncControls({
    required this.watchStatus,
    required this.syncNow,
    required this.visitCompleted,
  });

  /// State for `SyncBadge` and «Upload»: a new stream per listener, starting with the current state.
  final Stream<SyncStatus> Function() watchStatus;

  /// «Sync now» and pull to refresh: every queued entry, whatever its retry time.
  final Future<void> Function() syncNow;

  /// A visit was finished: send it now.
  final Future<void> Function() visitCompleted;
}
