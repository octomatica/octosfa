// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

@JsonEnum()
enum VisitRejectedCode {
  @JsonValue('conflict')
  conflict('conflict'),
  @JsonValue('invalid_answers')
  invalidAnswers('invalid_answers'),
  @JsonValue('unknown_outlet')
  unknownOutlet('unknown_outlet'),
  @JsonValue('unknown_config_version')
  unknownConfigVersion('unknown_config_version'),
  @JsonValue('unknown_template')
  unknownTemplate('unknown_template'),
  @JsonValue('outlet_not_assigned')
  outletNotAssigned('outlet_not_assigned'),
  @JsonValue('correction_not_supported')
  correctionNotSupported('correction_not_supported'),
  @JsonValue('invalid_photos')
  invalidPhotos('invalid_photos'),
  @JsonValue('edit_window_closed')
  editWindowClosed('edit_window_closed'),
  @JsonValue('invalid_cancellation')
  invalidCancellation('invalid_cancellation'),
  @JsonValue('unknown_cancel_reason')
  unknownCancelReason('unknown_cancel_reason'),
  @JsonValue('unknown_task')
  unknownTask('unknown_task'),
  @JsonValue('invalid_task_results')
  invalidTaskResults('invalid_task_results'),

  /// Default value for all unparsed values, allows backward compatibility when adding new values on the backend.
  $unknown(null);

  const VisitRejectedCode(this.json);

  factory VisitRejectedCode.fromJson(String json) =>
      values.firstWhere((e) => e.json == json, orElse: () => $unknown);

  final String? json;

  @override
  String toString() => json?.toString() ?? super.toString();

  /// Returns all defined enum values excluding the $unknown value.
  static List<VisitRejectedCode> get $valuesDefined =>
      values.where((value) => value != $unknown).toList();
}
