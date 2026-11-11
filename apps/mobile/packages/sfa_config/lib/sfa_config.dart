/// Dart counterpart of `@sfa/config`: visit config models, condition
/// evaluator, answer validator (RFC-2), the frames of the messenger
/// WebSocket (ADR-0103) and the data of a push (ADR-0118). Verified against the shared fixtures in
/// `contracts/fixtures/`.
library;

import 'dart:convert';

import 'src/generated/visit_config.g.dart';

export 'src/answers.dart';
export 'src/conditions.dart' hide isNoAnswer;
export 'src/generated/chat_realtime.g.dart';
export 'src/generated/push.g.dart';
export 'src/geofence.dart';
export 'src/orders.dart';
export 'src/progress.dart';
export 'src/generated/visit_answers.g.dart';
export 'src/generated/visit_config.g.dart';

/// Highest `schema_version` this app understands (RFC-2 «Эволюция схемы»).
/// A newer config is not used for new visits; the app asks to update.
const maxSchemaVersion = 1;

/// Parses a visit config document as published by the server.
///
/// Throws [FormatException] when the document does not have the shape of
/// the contract. Unknown properties are ignored: a newer server may add
/// optional fields this app does not know yet.
VisitConfig parseVisitConfig(String document) {
  final json = jsonDecode(document);
  if (json is! Map<String, Object?>) {
    throw const FormatException('visit config: expected a JSON object');
  }
  return VisitConfig.fromJson(json);
}
