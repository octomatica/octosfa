import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:sfa/app/version.dart';
import 'package:sfa/device/device_registration.dart';
import 'package:sfa/security/secure_store.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('values are trimmed, blank ones become "unknown", long ones are cut to the contract', () {
    final r = deviceRegistration(
      deviceId: ' id ',
      model: '',
      osVersion: 'x' * 150,
      appVersion: '1.0.0+1',
    );
    expect(r.deviceId, 'id');
    expect(r.model, 'unknown');
    expect(r.osVersion, hasLength(100));
    expect(r.appVersion, '1.0.0+1');
  });

  test('the platform source sends the installation id and OctoSFA\'s version (ADR-0145 p. 8)', () async {
    FlutterSecureStorage.setMockInitialValues({});
    // A host app's version from the platform is not OctoSFA's.
    PackageInfo.setMockInitialValues(
      appName: 'Automatica',
      packageName: 'ly.automatica.octosfa',
      version: '1.15.0',
      buildNumber: '307',
      buildSignature: '',
    );
    final store = SecureStore(const FlutterSecureStorage());

    final first = await PlatformDeviceRegistration(store).read();
    final second = await PlatformDeviceRegistration(store).read();

    expect(first.deviceId, await store.installationId());
    expect(second.deviceId, first.deviceId, reason: 'stable between launches');
    expect(first.appVersion, sfaVersion);
    expect(first.model, Platform.operatingSystem);
  });
}
