// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

/// Name not received and was auto-generated.
@JsonEnum()
enum PostApiMobileV1AuthLogoutResponseEnum3 {
  /// The name has been replaced because it contains a keyword. Original name: `null`.
  @JsonValue('null')
  valueNull('null'),

  /// Default value for all unparsed values, allows backward compatibility when adding new values on the backend.
  $unknown(null);

  const PostApiMobileV1AuthLogoutResponseEnum3(this.json);

  factory PostApiMobileV1AuthLogoutResponseEnum3.fromJson(String json) =>
      values.firstWhere((e) => e.json == json, orElse: () => $unknown);

  final String? json;

  @override
  String toString() => json?.toString() ?? super.toString();

  /// Returns all defined enum values excluding the $unknown value.
  static List<PostApiMobileV1AuthLogoutResponseEnum3> get $valuesDefined =>
      values.where((value) => value != $unknown).toList();
}
