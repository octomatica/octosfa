// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_project_settings.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncProjectSettings _$SyncProjectSettingsFromJson(Map<String, dynamic> json) =>
    SyncProjectSettings(
      markRestOnShelf: json['mark_rest_on_shelf'] as bool,
      editWindowHours: (json['edit_window_hours'] as num).toInt(),
      syncReminderTime: json['sync_reminder_time'] as String,
      cancelReasons: (json['cancel_reasons'] as List<dynamic>)
          .map((e) => SyncCancelReason.fromJson(e as Map<String, dynamic>))
          .toList(),
      priceHint: json['price_hint'] as bool,
      messengerEnabled: json['messenger_enabled'] as bool,
      locationLogEnabled: json['location_log_enabled'] as bool,
      timezone: json['timezone'] as String,
      orders: SyncOrderSettings.fromJson(
        json['orders'] as Map<String, dynamic>,
      ),
    );

Map<String, dynamic> _$SyncProjectSettingsToJson(
  SyncProjectSettings instance,
) => <String, dynamic>{
  'mark_rest_on_shelf': instance.markRestOnShelf,
  'edit_window_hours': instance.editWindowHours,
  'sync_reminder_time': instance.syncReminderTime,
  'cancel_reasons': instance.cancelReasons,
  'price_hint': instance.priceHint,
  'messenger_enabled': instance.messengerEnabled,
  'location_log_enabled': instance.locationLogEnabled,
  'timezone': instance.timezone,
  'orders': instance.orders,
};
