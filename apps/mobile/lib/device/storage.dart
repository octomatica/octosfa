import 'package:storage_space/storage_space.dart';

/// Below this much free space a visit starts with a warning (RFC-4 «Нехватка места»).
const lowStorageBytes = 500 * 1024 * 1024;

/// Free space of the phone's storage for apps.
abstract interface class StorageInfo {
  /// Bytes free for apps, or null when the OS does not say.
  Future<int?> freeBytes();
}

/// [StorageInfo] through the storage_space plugin, the only file that imports it
/// (`test/architecture_test.dart`).
class PluginStorageInfo implements StorageInfo {
  const PluginStorageInfo();

  @override
  Future<int?> freeBytes() async {
    try {
      final space = await getStorageSpace(
        lowOnSpaceThreshold: lowStorageBytes,
        fractionDigits: 0,
      );
      return space.free;
    } on Object {
      // A missing answer only skips the warning: the visit starts as always.
      return null;
    }
  }
}
