/// Name of the background upload task of the OS (ADR-0022): the WorkManager unique name on
/// Android, the BGTaskScheduler identifier on iOS (listed in `Info.plist`, registered in
/// `AppDelegate.swift`).
const uploadTask = 'io.octomatica.sfa.upload';

/// Name of the port the app's isolate serves while a user is signed in: a background task asks it
/// to send the outbox instead of running its own session (ADR-0022 p. 3).
const appSyncPort = 'io.octomatica.sfa.sync.app';

/// Background tasks of the OS.
abstract interface class BackgroundTasks {
  /// Asks the OS to run the upload task when there is network; a task already waiting stays.
  Future<void> scheduleUpload();
}
