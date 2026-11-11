// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_cancel_reason.dart';
import 'sync_order_settings.dart';

part 'sync_project_settings.g.dart';

@JsonSerializable()
class SyncProjectSettings {
  const SyncProjectSettings({
    required this.markRestOnShelf,
    required this.editWindowHours,
    required this.syncReminderTime,
    required this.cancelReasons,
    required this.priceHint,
    required this.messengerEnabled,
    required this.locationLogEnabled,
    required this.timezone,
    required this.orders,
  });

  factory SyncProjectSettings.fromJson(Map<String, Object?> json) =>
      _$SyncProjectSettingsFromJson(json);

  @JsonKey(name: 'mark_rest_on_shelf')
  final bool markRestOnShelf;
  @JsonKey(name: 'edit_window_hours')
  final int editWindowHours;
  @JsonKey(name: 'sync_reminder_time')
  final String syncReminderTime;
  @JsonKey(name: 'cancel_reasons')
  final List<SyncCancelReason> cancelReasons;
  @JsonKey(name: 'price_hint')
  final bool priceHint;
  @JsonKey(name: 'messenger_enabled')
  final bool messengerEnabled;
  @JsonKey(name: 'location_log_enabled')
  final bool locationLogEnabled;
  final String timezone;
  final SyncOrderSettings orders;

  Map<String, Object?> toJson() => _$SyncProjectSettingsToJson(this);
}
