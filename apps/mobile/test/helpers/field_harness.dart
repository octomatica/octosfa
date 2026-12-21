import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:sfa/app/field_work.dart';
import 'package:sfa/device/links.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/chat/messenger.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/orders.dart';
import 'package:sfa/data/team.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/device/about_app.dart';
import 'package:sfa/device/pdf_view.dart';
import 'package:sfa/device/share.dart';
import 'package:sfa/device/storage.dart';
import 'package:sfa/location/geolocation.dart';
import 'package:sfa/location/location_log.dart';
import 'package:sfa/map/map_tiles.dart';
import 'package:sfa/map/maps_launcher.dart';
import 'package:sfa/photos/camera.dart';
import 'package:sfa/photos/gallery.dart';
import 'package:sfa/photos/photo_processing.dart';

import 'fake_api.dart' show projectId, userId;

/// The share sheet in tests: keeps what was shared.
class FakeShare implements TextShare {
  final shared = <({String text, String? subject})>[];

  @override
  Future<void> share(String text, {String? subject, Rect? origin}) async =>
      shared.add((text: text, subject: subject));
}

/// The share sheet with a file in tests: keeps what was shared.
class FakeFileShare implements FileShare {
  final shared = <({Uint8List bytes, String name, String mimeType})>[];

  @override
  Future<void> shareFile(
    Uint8List bytes, {
    required String name,
    required String mimeType,
    Rect? origin,
  }) async => shared.add((bytes: bytes, name: name, mimeType: mimeType));
}

/// The PDF viewer in tests: the OS rasterizer is not there, so it says how many bytes it got.
class FakePdfView implements PdfView {
  const FakePdfView();

  @override
  Widget view(
    Uint8List bytes, {
    required Color background,
    required Widget loading,
    required Widget Function(BuildContext context) error,
  }) => ColoredBox(
    color: background,
    child: SizedBox.expand(
      key: const Key('pdf.view'),
      child: Semantics(label: '${bytes.length}'),
    ),
  );
}

/// Location of the phone in tests: [fix] answers at once, null never answers (GPS silent).
class FakeLocation implements LocationPlatform {
  FakeLocation({
    this.enabled = true,
    this.granted = LocationAccess.granted,
    this.afterRequest,
    this.fix = const GeoPoint(52.23, 21.01, 8),
  });

  bool enabled;
  LocationAccess granted;

  /// What the OS dialog answers; null keeps [granted].
  LocationAccess? afterRequest;
  GeoPoint? fix;
  int requests = 0;
  int reads = 0;

  /// Taps on «Open phone settings».
  int settingsOpened = 0;

  /// How long the last read was allowed to wait.
  Duration? timeLimit;

  @override
  Future<bool> serviceEnabled() async => enabled;

  @override
  Future<LocationAccess> access() async => granted;

  @override
  Future<LocationAccess> requestAccess() async {
    requests++;
    return granted = afterRequest ?? granted;
  }

  @override
  Future<void> openSettings() async => settingsOpened++;

  @override
  Future<LocationFix> currentPosition(Duration timeLimit) {
    reads++;
    this.timeLimit = timeLimit;
    final point = fix;
    if (point == null) return Completer<LocationFix>().future;
    return Future.value(LocationFix(point, DateTime.utc(2026, 10, 18, 9)));
  }
}

/// The phone's maps app in tests: records «Navigate» and answers [opens].
class FakeMaps implements MapsLauncher {
  FakeMaps({this.opens = true});

  bool opens;
  final List<(double, double, String)> opened = [];

  @override
  Future<bool> navigate(double latitude, double longitude, String name) async {
    opened.add((latitude, longitude, name));
    return opens;
  }
}

/// A JPEG of [width] × [height], with an EXIF block carrying a GPS position and an orientation
/// when [exif] is set.
/// [takenAt] and [offset] go to `DateTimeOriginal` and `OffsetTimeOriginal`.
List<int> testJpeg({
  int width = 64,
  int height = 48,
  bool exif = false,
  String? takenAt,
  String? offset,
}) {
  final image = img.Image(width: width, height: height)
    ..clear(img.ColorRgb8(200, 120, 40));
  if (exif) {
    image.exif.imageIfd['Orientation'] = 6;
    image.exif.imageIfd['Make'] = 'TestPhone';
    image.exif.gpsIfd['GPSLatitude'] = [52.0, 13.0, 0.0];
    // package:image writes ASCII GPS tags: the position is really in the file.
    image.exif.gpsIfd['GPSLatitudeRef'] = img.IfdValueAscii('N');
  }
  if (takenAt != null) {
    image.exif.exifIfd['DateTimeOriginal'] = img.IfdValueAscii(takenAt);
  }
  if (offset != null) {
    image.exif.exifIfd['OffsetTimeOriginal'] = img.IfdValueAscii(offset);
  }
  return img.encodeJpg(image);
}

/// The gallery in tests: each pick is a copy of a JPEG in [dir], with [takenAt] in its EXIF;
/// [cancel] picks nothing, [error] fails.
class FakeGallery implements GallerySource {
  FakeGallery(this.dir, {this.takenAt, this.offset});

  final Directory dir;
  String? takenAt;
  String? offset;
  bool cancel = false;
  Object? error;
  final List<String> picked = [];

  @override
  Future<String?> pick() async {
    final e = error;
    if (e != null) throw e;
    if (cancel) return null;
    final path = '${dir.path}/picked-${picked.length}.jpg';
    File(
      path,
    ).writeAsBytesSync(testJpeg(exif: true, takenAt: takenAt, offset: offset));
    picked.add(path);
    return path;
  }
}

/// The camera in tests: every shot is a small JPEG in [dir].
class FakeCamera implements CameraSource {
  FakeCamera(this.dir, {this.unavailable});

  final Directory dir;

  /// Set: [open] fails with this code.
  String? unavailable;
  int opened = 0;
  int closed = 0;
  final List<String> shots = [];

  @override
  Future<CameraSession> open() async {
    final code = unavailable;
    if (code != null) throw CameraUnavailableException(code);
    opened++;
    return _FakeSession(this);
  }
}

class _FakeSession implements CameraSession {
  _FakeSession(this._camera);

  final FakeCamera _camera;

  @override
  Widget preview() => const SizedBox(key: Key('camera.preview'));

  @override
  Future<String> takePicture() async {
    final path = '${_camera.dir.path}/shot-${_camera.shots.length}.jpg';
    File(path).writeAsBytesSync(testJpeg());
    _camera.shots.add(path);
    return path;
  }

  @override
  Future<void> close() async => _camera.closed++;
}

/// Free space of the phone in tests: plenty unless set.
class FakeStorageInfo implements StorageInfo {
  FakeStorageInfo([this.free = 10 * 1024 * 1024 * 1024]);

  int? free;

  @override
  Future<int?> freeBytes() async => free;
}

/// Photo processing in the test isolate (fake async does not wait for other isolates).
Future<DateTime?> processInTest(String source, String target) async =>
    processPhotoSync(source, target);

/// [FieldWork] over [db] with fakes for the platform parts.
FieldWork fieldWork(
  AppDatabase db,
  Directory dir, {
  FakeLocation? location,
  FakeCamera? camera,
  GallerySource? gallery,
  StorageInfo? storage,
  VisitStore? visits,
  PhotoProcessor processPhoto = processInTest,
  DateTime Function()? clock,
  void Function(Object, StackTrace)? onError,
  Future<void> Function()? deleteDatabaseKey,
  String? appVersion,
  MapsLauncher? maps,
  MapTiles? tiles,
  bool team = false,
  AboutApp? about,
  TextShare? share,
  FileShare? fileShare,
  Messenger Function(Session session)? messenger,
  NotificationSettings? notifications,
  bool orders = false,
  LinkOpener? links,
  Uri? storeUrl,
}) {
  var n = 0;
  final data = FieldData(db, appVersion: appVersion);
  var points = 0;
  return FieldWork(
    data: data,
    orders: orders ? OrderData(db, data, clock: clock) : null,
    visits: visits ?? VisitStore(db, clock: clock),
    location: Geolocation(
      location ?? FakeLocation(),
      timeout: const Duration(seconds: 10),
      log: LocationLog(
        db,
        clock: clock,
        newId: () =>
            '00000000-0000-4000-8000-1${(++points).toString().padLeft(11, '0')}',
        onError: onError,
      ),
    ),
    camera: camera ?? FakeCamera(dir),
    gallery: gallery ?? FakeGallery(dir),
    storage: storage ?? FakeStorageInfo(),
    photosDirectory: Directory('${dir.path}/photos'),
    processPhoto: processPhoto,
    clock: clock,
    onError: onError,
    deleteDatabaseKey: deleteDatabaseKey,
    maps: maps ?? FakeMaps(),
    tiles: tiles,
    team: team ? TeamData(db, clock: clock) : null,
    about: about,
    share: share ?? FakeShare(),
    fileShare: fileShare ?? FakeFileShare(),
    pdfView: const FakePdfView(),
    messenger: messenger,
    notifications: notifications,
    links: links ?? const PluginLinkOpener(),
    storeUrl: storeUrl,
    newId: () => '00000000-0000-4000-8000-${(++n).toString().padLeft(12, '0')}',
  );
}

const outletA = '33333333-3333-4333-8333-333333333333';
const outletB = '44444444-4444-4444-8444-444444444444';

/// The shared slice 1 fixture; [unplanned] lets its templates start outside the plan.
String slice1Config({bool unplanned = true, List<String>? templates}) {
  final file = [
    '../../contracts/fixtures/configs/slice1_visit.json',
    '../../../../contracts/fixtures/configs/slice1_visit.json',
  ].map(File.new).firstWhere((f) => f.existsSync());
  final json = jsonDecode(file.readAsStringSync()) as Map<String, Object?>;
  final all = (json['templates']! as List).cast<Map<String, Object?>>();
  json['templates'] = [
    for (final t in all)
      if (templates == null || templates.contains(t['key']))
        {...t, 'allow_unplanned': unplanned},
  ];
  return jsonEncode(json);
}

/// A signed-in user, outlets and the current config, as a sync leaves them.
Future<void> seedField(
  AppDatabase db, {
  String? config,
  bool withConfig = true,
  List<(String, String)> outlets = const [
    (outletA, 'Corner Shop'),
    (outletB, 'Big Market'),
  ],
}) async {
  await db.saveSession(
    const UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    const ProjectRow(id: projectId, name: 'Demo Merch'),
  );
  for (final (id, name) in outlets) {
    await db
        .into(db.outlets)
        .insert(
          OutletsCompanion.insert(
            id: id,
            externalCode: 'EXT-${id.substring(0, 4)}',
            name: name,
            address: Value('1 $name Street'),
            city: const Value('Warsaw'),
            timezone: 'Europe/Warsaw',
            attributes: '{}',
            active: true,
          ),
        );
  }
  if (withConfig) {
    await db
        .into(db.configVersions)
        .insert(
          ConfigVersionsCompanion.insert(
            projectId: projectId,
            version: 1,
            document: config ?? slice1Config(),
          ),
        );
    await db
        .into(db.syncState)
        .insert(
          SyncStateCompanion.insert(
            key: SyncState.currentConfig,
            value: const Value('1'),
          ),
        );
  }
}

/// Unmounts the app and lets drift close the query streams of its screens: drift waits one
/// zero-length timer before closing a stream nobody listens to, and a widget test must end without
/// pending timers.
Future<void> unmount(WidgetTester tester) async {
  await tester.pumpWidget(const SizedBox());
  await tester.pump(Duration.zero);
}

/// [testWidgets] that unmounts the app at the end (see [unmount]).
void testScreens(
  String description,
  Future<void> Function(WidgetTester) body,
) => testWidgets(description, (tester) async {
  try {
    await body(tester);
  } finally {
    await unmount(tester);
  }
});
