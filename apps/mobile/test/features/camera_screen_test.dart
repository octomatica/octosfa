import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/features/visit/camera_screen.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/field_harness.dart';

void main() {
  late Directory dir;

  setUp(() => dir = Directory.systemTemp.createTempSync('sfa_camera_test'));
  tearDown(() => dir.deleteSync(recursive: true));

  testWidgets(
    'the camera is released while the app is hidden and opened again on return',
    (tester) async {
      final camera = FakeCamera(dir);
      await tester.pumpWidget(
        MaterialApp(
          localizationsDelegates: AppLocalization.delegates,
          home: CameraScreen(camera: camera, onDone: (_) {}),
        ),
      );
      await tester.pumpAndSettle();
      expect((camera.opened, camera.closed), (1, 0));

      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await tester.pump();
      expect(camera.closed, 1);
      expect(find.byKey(const Key('camera.preview')), findsNothing);

      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(camera.opened, 2);
      expect(find.byKey(const Key('camera.preview')), findsOneWidget);

      await tester.pumpWidget(const SizedBox());
      expect(camera.closed, 2);
    },
  );

  testWidgets('a shot left on the preview is deleted when the camera closes', (
    tester,
  ) async {
    final camera = FakeCamera(dir);
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        home: CameraScreen(camera: camera, onDone: (_) {}),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('camera.shutter')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('camera.done')), findsOneWidget);

    await tester.pumpWidget(const SizedBox());

    expect(File(camera.shots.single).existsSync(), isFalse);
  });

  testWidgets('the count of kept shots shows each «Done» was saved', (
    tester,
  ) async {
    final kept = <String>[];
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        home: CameraScreen(camera: FakeCamera(dir), onDone: kept.add, limit: 3),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('camera.kept')), findsNothing);

    Future<void> take({required bool keep}) async {
      await tester.tap(find.byKey(const Key('camera.shutter')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(Key(keep ? 'camera.done' : 'camera.retake')));
      await tester.pumpAndSettle();
    }

    await take(keep: true);
    expect(find.text('1 of 3 saved'), findsOneWidget);
    await take(keep: false);
    expect(find.text('1 of 3 saved'), findsOneWidget);
    await take(keep: true);
    expect(find.text('2 of 3 saved'), findsOneWidget);
    expect(kept, hasLength(2));
  });

  testWidgets('with no limit the count has no total', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        home: CameraScreen(camera: FakeCamera(dir), onDone: (_) {}),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('camera.shutter')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('camera.done')));
    await tester.pumpAndSettle();

    expect(find.text('1 saved'), findsOneWidget);
  });

  testWidgets('no camera on the device', (tester) async {
    final camera = FakeCamera(dir, unavailable: 'no_camera');
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        home: CameraScreen(camera: camera, onDone: (_) {}),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('The camera is not available.'), findsOneWidget);
  });
}
