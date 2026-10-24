import 'dart:convert';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/widgets.dart' show Locale;

import '../data/db/database.dart';
import '../l10n/language.dart';
import 'reminder_schedule.dart';

/// Local notifications of the OS, as the reminder needs them.
abstract interface class Notifications {
  /// Shows [title] and [body] at [at] (any zone: it is a moment), replacing notification [id].
  /// [channel] and [channelDescription] name the Android channel in the phone's settings.
  Future<void> schedule(
    int id,
    DateTime at,
    String title,
    String body, {
    required String channel,
    required String channelDescription,
  });

  Future<void> cancel(int id);

  /// Asks the OS for permission to notify; true if granted.
  Future<bool> requestPermission();

  /// Whether the OS lets the app notify now, without asking (ADR-0119).
  Future<bool> enabled();
}

/// The reminder at the end of the day (RFC-4 «Конец дня», ADR-0046, Г9): when visits of the
/// signed-in user wait in the outbox, a local notification at the project's reminder time
/// (19:00 by default) by the phone's clock says how many. Scheduled ahead, so it comes without
/// network and with the app closed; [update] after every change of the outbox keeps the count right
/// and cancels it once everything is sent. The texts are in the app's language at the moment of
/// scheduling (ADR-0094 p. 9).
class EndOfDayReminder {
  EndOfDayReminder(
    this._db,
    this._notifications, {
    DateTime Function()? clock,
    this._wallClock,
    this.onError,
    AppLocalizations Function()? strings,
  }) : _clock = clock ?? DateTime.now,
       _strings = strings ?? (() => lookupAppLocalizations(const Locale('en')));

  /// The one notification of the reminder.
  static const notificationId = 1900;

  /// Without a time in the settings (none pulled yet): RFC-4.
  static const defaultTime = (hour: 19, minute: 0);

  final AppDatabase _db;
  final Notifications _notifications;
  final DateTime Function() _clock;
  final WallClock? _wallClock;
  final AppLocalizations Function() _strings;

  /// A failing plugin does not break the sync or the screens: reported, the reminder skipped.
  final void Function(Object error, StackTrace stack)? onError;

  /// Schedules the reminder for the visits waiting now, or cancels it when none wait.
  Future<void> update() async {
    try {
      final row = await _db.customSelect('''
SELECT
  (SELECT count(*) FROM outbox o JOIN visits v ON v.id = o.entity_id
     WHERE o.kind = 'visit' AND v.user_id = (SELECT id FROM users)) AS pending,
  (SELECT value FROM sync_state WHERE key = 'sync.settings') AS settings
''').getSingle();
      final pending = row.read<int>('pending');
      if (pending == 0) {
        await _notifications.cancel(notificationId);
        return;
      }
      final time = _timeOf(row.read<String?>('settings')) ?? defaultTime;
      final wallClock = _wallClock;
      final at = wallClock == null
          ? nextReminderAt(_clock(), time)
          : nextReminderAt(_clock(), time, at: wallClock);
      final l10n = _strings();
      await _notifications.schedule(
        notificationId,
        at,
        l10n.reminderNotificationTitle,
        l10n.reminderNotificationBody(pending),
        channel: l10n.reminderChannel,
        channelDescription: l10n.reminderChannelDescription,
      );
    } catch (error, stack) {
      onError?.call(error, stack);
    }
  }

  /// Not asked yet: the first finished visit asks once (Г9).
  Future<bool> shouldAsk() async =>
      await (_db.select(_db.syncState)
            ..where((s) => s.key.equals(SyncState.reminderAsked)))
          .getSingleOrNull() ==
      null;

  /// Records that the worker was asked and, if they agreed to the explanation ([request]), asks
  /// the OS. A refusal only means no reminder; the rest works.
  Future<void> ask({required bool request}) async {
    await _db
        .into(_db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.reminderAsked,
            value: Value(_clock().toUtc().toIso8601String()),
          ),
        );
    if (!request) return;
    try {
      await _notifications.requestPermission();
    } catch (error, stack) {
      onError?.call(error, stack);
    }
    await update();
  }

  static ({int hour, int minute})? _timeOf(String? settings) {
    if (settings == null) return null;
    try {
      final json = jsonDecode(settings);
      return json is Map
          ? parseReminderTime(json['sync_reminder_time'] as String?)
          : null;
    } on Object {
      return null;
    }
  }
}
