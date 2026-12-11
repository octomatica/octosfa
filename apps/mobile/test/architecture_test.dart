import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// Files of lib/ that import [package].
List<String> importersOf(String package) => [
  for (final f in Directory('lib').listSync(recursive: true).whereType<File>())
    if (f.path.endsWith('.dart') &&
        f.readAsStringSync().contains("import 'package:$package/"))
      f.path.replaceAll(r'\', '/'),
];

void main() {
  test('only the location wrapper uses geolocator (S1-UI1, #53)', () {
    expect(importersOf('geolocator'), ['lib/location/geolocation.dart']);
  });

  test('positions are taken only where ADR-0124 p. 1 lists them, each with '
      'its source: a new call changes the ADR first (L.5)', () {
    final calls = <String>[];
    final current = RegExp(r'\.current\(\s*source:\s*LocationSource\.(\w+)');
    final any = RegExp(r'location\.current\(');
    for (final f in Directory(
      'lib',
    ).listSync(recursive: true).whereType<File>()) {
      if (!f.path.endsWith('.dart')) continue;
      final path = f.path.replaceAll(r'\', '/');
      final text = f.readAsStringSync();
      for (final m in current.allMatches(text)) {
        calls.add('$path ${m[1]}');
      }
      // Every call names a source: none is hidden behind a variable.
      expect(
        any.allMatches(text).length,
        current.allMatches(text).length,
        reason: path,
      );
    }
    expect(calls..sort(), [
      'lib/features/home/day_map.dart dayMap',
      'lib/features/visit/start_visit.dart visitStart',
      'lib/features/visit/visit_bloc.dart photo',
      'lib/features/visit/visit_bloc.dart taskPhoto',
      'lib/features/visit/visit_bloc.dart visitFinish',
    ]);
  });

  test('only the camera adapter uses the camera plugin', () {
    expect(importersOf('camera'), ['lib/photos/camera.dart']);
  });

  test('only the gallery adapter uses image_picker (RFC-4 «Фото»)', () {
    expect(importersOf('image_picker'), ['lib/photos/gallery.dart']);
    // image_picker reads the full metadata (the shooting time), which needs the library
    // permission on iOS.
    expect(
      File('ios/Runner/Info.plist').readAsStringSync(),
      contains('<key>NSPhotoLibraryUsageDescription</key>'),
    );
  });

  test('only the OS adapter uses workmanager (ADR-0022)', () {
    expect(importersOf('workmanager'), [
      'lib/background/os_background_tasks.dart',
    ]);
  });

  test('Info.plist has both location purpose strings (ITMS-90683)', () {
    // geolocator_apple links requestAlwaysAuthorization, so App Store
    // Connect wants the "always" key too; the plugin still asks only
    // "when in use" because that key is present.
    final plist = File('ios/Runner/Info.plist').readAsStringSync();
    for (final key in [
      'NSLocationWhenInUseUsageDescription',
      'NSLocationAlwaysAndWhenInUseUsageDescription',
    ]) {
      expect(plist, contains('<key>$key</key>'));
    }
    expect(
      plist,
      isNot(contains('<string>location</string>')),
      reason: 'no background location mode',
    );
  });

  test('the background task ids are those of Info.plist and AppDelegate', () {
    const upload = 'io.octomatica.sfa.upload';
    const sync = 'io.octomatica.sfa.sync';
    final tasks = File('lib/background/background_tasks.dart')
        .readAsStringSync();
    expect(tasks, contains("uploadTask = '$upload'"));
    expect(tasks, contains("syncTask = '$sync'"));
    final plist = File('ios/Runner/Info.plist').readAsStringSync();
    expect(plist, contains(upload));
    expect(plist, contains(sync));
    // BGAppRefreshTask (the periodic sync, ADR-0046) needs the fetch mode.
    expect(plist, contains('<string>fetch</string>'));
    final delegate = File('ios/Runner/AppDelegate.swift').readAsStringSync();
    expect(
      delegate,
      contains('registerBGProcessingTask(withIdentifier: "$upload")'),
    );
    expect(
      delegate,
      contains('registerPeriodicTask(\n      withIdentifier: "$sync"'),
    );
  });

  test('only the notifications adapter uses flutter_local_notifications', () {
    expect(importersOf('flutter_local_notifications'), [
      'lib/reminders/local_notifications.dart',
    ]);
  });

  test('only the push adapter uses firebase_messaging (ADR-0116 p. 9)', () {
    expect(importersOf('firebase_messaging'), ['lib/push/firebase_push.dart']);
    expect(importersOf('firebase_core'), ['lib/push/firebase_push.dart']);
  });

  test('push on iOS: remote notifications and the aps entitlement in every '
      'configuration of Runner (ADR-0116 p. 9)', () {
    final plist = File('ios/Runner/Info.plist').readAsStringSync();
    expect(plist, contains('<string>remote-notification</string>'));
    expect(
      File('ios/Runner/Runner.entitlements').readAsStringSync(),
      contains('<key>aps-environment</key>'),
    );
    final project = File('ios/Runner.xcodeproj/project.pbxproj')
        .readAsStringSync();
    final apps = RegExp(
      r'PRODUCT_BUNDLE_IDENTIFIER = io\.octomatica\.sfa(\.staging)?;',
    ).allMatches(project).length;
    expect(apps, 6, reason: 'Debug, Release, Profile × two flavors');
    expect(
      'CODE_SIGN_ENTITLEMENTS = Runner/Runner.entitlements;'
          .allMatches(project)
          .length,
      apps,
    );
  });

  test('push on Android: the status bar icon and the channel ids of the '
      'contract (ADR-0118 p. 6)', () {
    final manifest = File('android/app/src/main/AndroidManifest.xml')
        .readAsStringSync();
    expect(
      manifest,
      contains('com.google.firebase.messaging.default_notification_icon'),
    );
    expect(manifest, contains('android:value="messages"'));
  });

  test(
    'only the maps and links adapters use url_launcher (ADR-0048, ADR-0114)',
    () {
      expect(importersOf('url_launcher').toSet(), {
        'lib/map/maps_launcher.dart',
        'lib/device/links.dart',
      });
    },
  );

  test('flutter_map only in the tiles and the day map (ADR-0048)', () {
    expect(importersOf('flutter_map').toSet(), {
      'lib/map/map_tiles.dart',
      'lib/features/home/day_map.dart',
    });
  });

  test('only the storage adapter uses storage_space', () {
    expect(importersOf('storage_space'), ['lib/device/storage.dart']);
  });

  test('only the messenger\'s client uses web_socket_channel', () {
    expect(importersOf('web_socket_channel'), ['lib/chat/chat_realtime.dart']);
  });

  test('only the messenger\'s attachments use file_selector (ADR-0114)', () {
    expect(importersOf('file_selector'), ['lib/chat/chat_attachments.dart']);
  });

  test('only the PDF view adapter uses printing; the order PDF is built by '
      'package:pdf in its renderer alone (ADR-0141)', () {
    expect(importersOf('printing'), ['lib/device/pdf_view.dart']);
    expect(importersOf('pdf'), ['lib/features/orders/order_pdf.dart']);
  });

  test('only the share adapter uses share_plus', () {
    expect(importersOf('share_plus'), ['lib/device/share.dart']);
  });

  test('no foreground service permission from workmanager (ADR-0022)', () {
    final manifest = File('android/app/src/main/AndroidManifest.xml')
        .readAsStringSync();
    for (final permission in [
      'FOREGROUND_SERVICE',
      'FOREGROUND_SERVICE_SHORT_SERVICE',
    ]) {
      expect(
        manifest,
        contains(
          '<uses-permission android:name="android.permission.$permission" '
          'tools:node="remove"/>',
        ),
      );
    }
  });

  test(
    'notifications for the reminder, rescheduled after a reboot (ADR-0046)',
    () {
      final manifest = File('android/app/src/main/AndroidManifest.xml')
          .readAsStringSync();
      expect(
        manifest,
        contains(
          '<uses-permission android:name="android.permission.POST_NOTIFICATIONS"/>',
        ),
      );
      expect(manifest, contains('ScheduledNotificationBootReceiver'));
      expect(manifest, isNot(contains('SCHEDULE_EXACT_ALARM')));
    },
  );

  test('ADR-0145 p. 3: the package entry point runs no app and starts no '
      'Sentry; the own app goes through it', () {
    final start = File('lib/app/start.dart').readAsStringSync();
    for (final call in [
      'runApp(',
      'SentryFlutter.init',
      'Sentry.init',
      'ErrorReporting.run',
    ]) {
      expect(start, isNot(contains(call)), reason: call);
    }
    final runners = [
      for (final f in Directory(
        'lib',
      ).listSync(recursive: true).whereType<File>())
        if (f.path.endsWith('.dart') &&
            f.readAsStringSync().contains('runApp('))
          f.path.replaceAll(r'\', '/'),
    ];
    expect(runners, ['lib/main.dart']);
    final main = File('lib/main.dart').readAsStringSync();
    expect(main, contains('ErrorReporting.run('));
    expect(main, contains('startSfa('));
    expect(main, isNot(contains('AppDependencies')));
    final library = File('lib/sfa.dart').readAsStringSync();
    for (final name in [
      'startSfa',
      'SfaMode',
      'SfaLogin',
      'SfaBackgroundTaskIds',
      'sfaVersion',
      'scrubEvent',
      'scrubBreadcrumb',
      'firebaseBackgroundPush',
    ]) {
      expect(library, contains(name), reason: name);
    }
  });

  test(
    'ADR-0145 p. 8: the API gets sfaVersion, never the platform\'s version',
    () {
      // package_info names the release of the own app's events only (the SDK's format).
      expect(importersOf('package_info_plus'), [
        'lib/errors/error_reporting.dart',
      ]);
    },
  );
}
