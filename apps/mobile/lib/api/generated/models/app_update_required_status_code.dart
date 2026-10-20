// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

@JsonEnum()
enum AppUpdateRequiredStatusCode {
  @JsonValue(426)
  value426(426),

  /// Default value for all unparsed values, allows backward compatibility when adding new values on the backend.
  $unknown(null);

  const AppUpdateRequiredStatusCode(this.json);

  factory AppUpdateRequiredStatusCode.fromJson(num json) =>
      values.firstWhere((e) => e.json == json, orElse: () => $unknown);

  final num? json;

  @override
  String toString() => json?.toString() ?? super.toString();

  /// Returns all defined enum values excluding the $unknown value.
  static List<AppUpdateRequiredStatusCode> get $valuesDefined =>
      values.where((value) => value != $unknown).toList();
}
