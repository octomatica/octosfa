// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_project_settings.g.dart';

@JsonSerializable()
class SyncProjectSettings {
  const SyncProjectSettings({required this.markRestOnShelf});

  factory SyncProjectSettings.fromJson(Map<String, Object?> json) =>
      _$SyncProjectSettingsFromJson(json);

  @JsonKey(name: 'mark_rest_on_shelf')
  final bool markRestOnShelf;

  Map<String, Object?> toJson() => _$SyncProjectSettingsToJson(this);
}
