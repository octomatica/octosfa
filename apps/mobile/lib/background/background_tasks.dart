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
