import 'dart:io';

import 'package:path_provider/path_provider.dart';

import 'package_resources.dart';

/// How OctoSFA runs (ADR-0145): as its own app or inside a host app.
enum SfaMode {
  /// OctoSFA's own app (`lib/main.dart`): its data in the support directory of the app, as always.
  standalone,

  /// Inside a host app (field1.pro): its data in `<support>/sfa`, apart from the host's files
  /// (p. 9); the flavor of the build is the host's, not OctoSFA's.
  embedded;

  /// The directory of OctoSFA's data in [support], the support directory of the app. A fixed rule,
  /// not a free path: a background task finds the same directory without the host's code.
  Directory dataRoot(Directory support) => switch (this) {
    SfaMode.standalone => support,
    SfaMode.embedded => Directory('${support.path}/sfa'),
  };
}

/// The mode this build runs in: [SfaMode.embedded] in a build with `SFA_EMBEDDED=true` (a host
/// app), else [SfaMode.standalone]. A background isolate of the OS starts without the host's code
/// and `startSfa`'s parameters, so it takes the mode, and with it the data root, from the build
/// (ADR-0145 p. 7, p. 9); `startSfa` fails when its mode differs from the build's.
const SfaMode buildMode = sfaEmbedded ? SfaMode.embedded : SfaMode.standalone;

/// The directory of OctoSFA's data in this build ([buildMode]): what a background isolate opens.
/// [support] stands for `path_provider` in tests.
Future<Directory> buildDataRoot({
  Future<Directory> Function() support = getApplicationSupportDirectory,
}) async => buildMode.dataRoot(await support());
