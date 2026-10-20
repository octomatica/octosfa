import Flutter
import UIKit
import UserNotifications
import workmanager_apple

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    // Background sync (ADR-0022, ADR-0046): the plugins of its engine and its BGTaskScheduler
    // identifiers, the same as lib/background/background_tasks.dart and Info.plist. The sync task
    // is a BGAppRefreshTask: iOS decides when, 15 minutes is the earliest.
    WorkmanagerPlugin.setPluginRegistrantCallback { registry in
      GeneratedPluginRegistrant.register(with: registry)
    }
    WorkmanagerPlugin.registerBGProcessingTask(withIdentifier: "io.octomatica.sfa.upload")
    WorkmanagerPlugin.registerPeriodicTask(
      withIdentifier: "io.octomatica.sfa.sync", earliestBeginInSeconds: NSNumber(value: 15 * 60))
    // The reminder at the end of the day (ADR-0046) is shown with the app open too.
    UNUserNotificationCenter.current().delegate = self as? UNUserNotificationCenterDelegate
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
  }
}
