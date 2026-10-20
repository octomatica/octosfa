import 'dart:io';

import 'package:device_info_plus/device_info_plus.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../api/generated/export.dart';
import '../security/secure_store.dart';

/// What the app tells the API about this device at sign-in (RFC-1 «Привязка к устройству»).
abstract interface class DeviceRegistrationSource {
  Future<DeviceRegistrationInput> read();
}

/// Device facts from the OS; `device_id` is the installation id from [SecureStore].
class PlatformDeviceRegistration implements DeviceRegistrationSource {
  PlatformDeviceRegistration(this._store, [DeviceInfoPlugin? deviceInfo])
    : _deviceInfo = deviceInfo ?? DeviceInfoPlugin();

  final SecureStore _store;
  final DeviceInfoPlugin _deviceInfo;

  @override
  Future<DeviceRegistrationInput> read() async {
    final (model, os) = await _modelAndOs();
    return deviceRegistration(
      deviceId: await _store.installationId(),
      model: model,
      osVersion: os,
      appVersion: await installedAppVersion(),
    );
  }

  Future<(String, String)> _modelAndOs() async {
    if (Platform.isAndroid) {
      final a = await _deviceInfo.androidInfo;
      return (
        '${a.manufacturer} ${a.model}',
        'Android ${a.version.release} (SDK ${a.version.sdkInt})',
      );
    }
    if (Platform.isIOS) {
      final i = await _deviceInfo.iosInfo;
      return (i.modelName, '${i.systemName} ${i.systemVersion}');
    }
    return (Platform.operatingSystem, Platform.operatingSystemVersion);
  }
}

/// Version of this app as the API sees it: `version+build` of pubspec.yaml (`1.4.0+12`), in the
/// device registration and in `X-App-Version` of every request (ADR-0044).
Future<String> installedAppVersion() async {
  final package = await PackageInfo.fromPlatform();
  return '${package.version}+${package.buildNumber}';
}

/// Builds the registration within the contract's limits: blank values become `unknown`, long ones
/// are cut to the maximum length of `DeviceRegistrationInput`. The limits repeat `maxLength` of
/// that schema in contracts/openapi/mobile.yaml: change them together.
DeviceRegistrationInput deviceRegistration({
  required String deviceId,
  required String model,
  required String osVersion,
  required String appVersion,
}) {
  String fit(String value, int max) {
    final v = value.trim().isEmpty ? 'unknown' : value.trim();
    return v.length <= max ? v : v.substring(0, max);
  }

  return DeviceRegistrationInput(
    deviceId: fit(deviceId, 200),
    model: fit(model, 200),
    osVersion: fit(osVersion, 100),
    appVersion: fit(appVersion, 50),
  );
}
