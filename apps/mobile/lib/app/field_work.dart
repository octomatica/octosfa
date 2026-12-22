import 'dart:io';
import 'dart:ui' show Locale;

import 'package:uuid/uuid.dart';

import '../auth/session.dart';
import '../chat/chat_attachments.dart';
import '../chat/messenger.dart';
import '../data/field_data.dart';
import '../data/orders.dart';
import '../data/team.dart';
import '../device/about_app.dart';
import '../device/file_opener.dart';
import '../device/links.dart';
import '../device/pdf_view.dart';
import '../device/share.dart';
import '../device/storage.dart';
import '../data/visits.dart';
import '../location/geolocation.dart';
import '../map/map_tiles.dart';
import '../map/maps_launcher.dart';
import '../l10n/language.dart';
import '../photos/app_photos.dart';
import '../photos/camera.dart';
import '../photos/capture_journal.dart';
import '../photos/gallery.dart';
import '../photos/photo_processing.dart' as processing;
import '../push/push_settings.dart';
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
    this.storage = const PluginStorageInfo(),
    this.maps = const PluginMapsLauncher(),
    this.tiles,
    this.processPhoto = processing.processPhoto,
    this.onError,
    this.deleteDatabaseKey,
    this.team,
    this.about,
    this.share = const PluginTextShare(),
    this.fileShare = const PluginFileShare(),
    this.pdfView = const PrintingPdfView(),
    this.messenger,
    this.chatGallery = const PluginMultiGallerySource(),
    this.chatFiles = const PluginChatFileSource(),
    this.links = const PluginLinkOpener(),
    this.storeUrl,
    this.notifications,
    this.orders,
    FileOpener? fileOpener,
    AppPhotos? photos,
    DateTime Function()? clock,
    String Function()? newId,
  }) : fileOpener =
           fileOpener ??
           (Platform.isAndroid ? const PlatformFileOpener() : null),
       photos =
           photos ??
           AppPhotos(
             journal: CaptureJournal(
               File('${photosDirectory.parent.path}/camera_frames'),
             ),
             strings: () => lookupAppLocalizations(const Locale('en')),
           ),
       clock = clock ?? DateTime.now,
       newId = newId ?? const Uuid().v4;

  final FieldData data;
  final VisitStore visits;
  final Geolocation location;
  final CameraSource camera;

  /// The camera of `photo_capture` and the photo pipeline (ADR-0147), one per app.
  final AppPhotos photos;

  /// Pictures for questions with `allow_gallery` (RFC-4 «Фото»).
  final GallerySource gallery;

  /// Free space of the phone, for the warning before a visit (RFC-4 «Нехватка места»).
  final StorageInfo storage;

  /// «Navigate» on the day map (RFC-4 «Карта дня»).
  final MapsLauncher maps;

  /// The base map of the day map; null without a tile key in the build — a grey background
  /// (ADR-0048).
  final MapTiles? tiles;

  /// Where photos are kept until uploaded.
  final Directory photosDirectory;
  final PhotoProcessor processPhoto;

  /// Unexpected errors (Sentry in the app).
  final void Function(Object error, StackTrace stack)? onError;

  /// Test hook of the staging build (ADR-0042 p. 9): forgets the database key as a failed Keystore
  /// would; null in other builds.
  final Future<void> Function()? deleteDatabaseKey;

  /// The supervisor's mode (RFC-4); null — the screens never show it (widget tests of others).
  final TeamData? team;

  /// The build and the device for «Technical information» in the settings; null — the settings
  /// show neither the version nor that screen (widget tests of others).
  final AboutApp? about;

  /// «Share» of «Technical information».
  final TextShare share;

  /// «Share» of the order PDF (spec §14).
  final FileShare fileShare;

  /// The order PDF in the app (RFC-4 «PDF»).
  final PdfView pdfView;

  /// Makes the messenger of a signed-in user (ADR-0100); the main screen makes one while the
  /// project has it on. Null — no «Chats» tab (widget tests of others).
  final Messenger Function(Session session)? messenger;

  /// Photos of a chat message from the gallery, several at once (ADR-0114).
  final MultiGallerySource chatGallery;

  /// Files of a chat message: the system picker of documents (ADR-0114).
  final ChatFileSource chatFiles;

  /// Opens a file of a chat message in the phone's app for it (ADR-0114), and [storeUrl].
  final LinkOpener links;

  /// The store page of the host app that embeds OctoSFA: «Update the app» opens it (ADR-0145
  /// p. 8). Null in OctoSFA's own app: the screen has no such button, as before.
  final Uri? storeUrl;

  /// Opens a downloaded file of a chat message on Android, without a copy in Downloads; null on
  /// iOS, which shows the file by its link (ADR-0114 p. 3).
  final FileOpener? fileOpener;

  /// «Notifications» of the settings (push.md В3, ADR-0119); null — the settings do not show it
  /// (widget tests of others).
  final NotificationSettings? notifications;

  /// Orders (RFC-7, ADR-0137); null — the screens show none of them (widget tests of others).
  final OrderData? orders;

  final DateTime Function() clock;
  final String Function() newId;

  /// The number of photos of [userId] not uploaded yet when the phone has less than
  /// [lowStorageBytes] free (RFC-4 «Нехватка места»); null when there is enough space or the OS
  /// does not say.
  Future<int?> lowStorage(String userId) async {
    final free = await storage.freeBytes();
    if (free == null || free >= lowStorageBytes) return null;
    return data.unsentPhotoCount(userId);
  }

  /// Path of the stored file of photo [id].
  String photoPath(String id) => '${photosDirectory.path}/$id.jpg';

  /// Path of the example photo [photoId] of task [taskId]: where the sync keeps examples, so that
  /// one taken here is not downloaded again (ADR-0058 p. 5, ADR-0059 p. 4).
  String examplePath(String taskId, String photoId) =>
      '${photosDirectory.path}/task_examples/$taskId-$photoId.jpg';
}

/// The sync as the field screens see it: its state and its triggers (RFC-1, RFC-4).
class SyncControls {
  const SyncControls({
    required this.watchStatus,
    required this.syncNow,
    required this.visitCompleted,
    this.dismissAppUpdate,
    this.reminderPermission,
  });

  /// State for `SyncBadge` and «Upload»: a new stream per listener, starting with the current state.
  final Stream<SyncStatus> Function() watchStatus;

  /// «Sync now» and pull to refresh: every queued entry, whatever its retry time.
  final Future<void> Function() syncNow;

  /// A visit was finished: send it now.
  final Future<void> Function() visitCompleted;

  /// The worker closed «Update available» for this version (ADR-0069 p. 6); null — the strip has
  /// no close button.
  final Future<void> Function(String version)? dismissAppUpdate;

  /// Asking once for the reminder at the end of the day (ADR-0046, Г9); null without reminders.
  final ReminderPermission? reminderPermission;
}

/// The one question about notifications, after the first finished visit (Г9).
class ReminderPermission {
  const ReminderPermission({required this.shouldAsk, required this.ask});

  /// Not asked yet.
  final Future<bool> Function() shouldAsk;

  /// Records the answer to the explanation; [request]: ask the OS too.
  final Future<void> Function({required bool request}) ask;
}

/// «Notifications» of the settings (push.md В3, ADR-0119): the switches kept on the server and the
/// permission of the OS.
class NotificationSettings {
  const NotificationSettings({
    required this.store,
    required this.osEnabled,
    required this.requestOs,
    required this.openOsSettings,
  });

  final PushSettingsStore store;

  /// Whether the OS lets the app notify now.
  final Future<bool> Function() osEnabled;

  /// Asks the OS where it still can (the one question of Г9 counts as asked); true if allowed.
  final Future<bool> Function() requestOs;

  /// The app's page of the phone's settings.
  final Future<void> Function() openOsSettings;
}
