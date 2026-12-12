import 'dart:convert';
import 'dart:io';

/// Name of the background task of the OS that sends the outbox after the app goes to the
/// background (ADR-0022): the WorkManager unique name on Android, the BGTaskScheduler identifier
/// on iOS (listed in `Info.plist`, registered in `AppDelegate.swift`).
const uploadTask = 'io.octomatica.sfa.upload';

/// Name of the periodic background task of the OS, every 15 minutes at best, while a user is
/// signed in (ADR-0046): a full session, so the plan is fresh before the app opens.
const syncTask = 'io.octomatica.sfa.sync';

/// Unique name of the one-off sync task of the OS after a push that asks for a sync (Android
/// WorkManager, ADR-0116 p. 7, ADR-0120): the task is [syncTask], the name differs from the
/// periodic one, which a one-off work of the same unique name would replace.
const pushSyncTask = 'io.octomatica.sfa.sync.push';

/// Names of the background tasks of the OS (ADR-0145 p. 10): the WorkManager unique names on
/// Android, the BGTaskScheduler identifiers on iOS, which `Info.plist` and `AppDelegate` of the app
/// list. OctoSFA's own app uses [standalone]; a host app passes ids with its bundle id prefix.
class SfaBackgroundTaskIds {
  const SfaBackgroundTaskIds({
    required this.upload,
    required this.sync,
    required this.pushSync,
  });

  /// `<prefix>.upload`, `<prefix>.sync`, `<prefix>.sync.push`: the ids of the app with the bundle id
  /// [prefix] (Apple recommends it as the prefix of BGTaskScheduler identifiers).
  const SfaBackgroundTaskIds.withPrefix(String prefix)
    : upload = '$prefix.upload',
      sync = '$prefix.sync',
      pushSync = '$prefix.sync.push';

  /// The ids of OctoSFA's own app.
  static const standalone = SfaBackgroundTaskIds(
    upload: uploadTask,
    sync: syncTask,
    pushSync: pushSyncTask,
  );

  /// The upload after going to the background (as [uploadTask]).
  final String upload;

  /// The periodic sync (as [syncTask]).
  final String sync;

  /// The one-off sync after a push (as [pushSyncTask]).
  final String pushSync;

  /// The file in the data root of OctoSFA with the ids the app started with: a push in the
  /// background runs without the host's code and [load]s them (ADR-0145 p. 10).
  static const fileName = 'background_tasks.json';

  /// Keeps these ids in [dataRoot] for [load].
  Future<void> save(Directory dataRoot) => File('${dataRoot.path}/$fileName')
      .writeAsString(
        jsonEncode({'upload': upload, 'sync': sync, 'push_sync': pushSync}),
      );

  /// The ids [save]d in [dataRoot]; [standalone] when there are none or they cannot be read (the
  /// app never started since, or an older version): a task under OctoSFA's own name still runs.
  static SfaBackgroundTaskIds load(Directory dataRoot) {
    try {
      final json = jsonDecode(
        File('${dataRoot.path}/$fileName').readAsStringSync(),
      );
      if (json case {
        'upload': final String upload,
        'sync': final String sync,
        'push_sync': final String pushSync,
      }) {
        return SfaBackgroundTaskIds(
          upload: upload,
          sync: sync,
          pushSync: pushSync,
        );
      }
    } on Object {
      // Falls through: no file, or not ours.
    }
    return standalone;
  }

  @override
  bool operator ==(Object other) =>
      other is SfaBackgroundTaskIds &&
      other.upload == upload &&
      other.sync == sync &&
      other.pushSync == pushSync;

  @override
  int get hashCode => Object.hash(upload, sync, pushSync);
}

/// Name of the port the app's isolate serves while a user is signed in: a background task asks it
/// to sync instead of running its own session (ADR-0022 p. 3).
const appSyncPort = 'io.octomatica.sfa.sync.app';

/// Background tasks of the OS. Both run a full sync session (ADR-0046).
abstract interface class BackgroundTasks {
  /// Asks the OS to run the upload task when there is network; a task already waiting stays.
  Future<void> scheduleUpload();

  /// Asks the OS to run the sync task periodically with network; an existing schedule stays.
  Future<void> schedulePeriodicSync();

  /// The user signed out: no more periodic sync.
  Future<void> cancelPeriodicSync();
}
