import 'dart:convert';

import 'package:drift/drift.dart' show Value;
import 'package:sfa/data/db/database.dart';

// Task 3.11: a short visit form and the project settings of cancel and correction (ADR-0041 p. 4).

/// One block with a required yes/no and an optional photo: a visit finishes after one answer.
String quickConfig() => jsonEncode({
  'schema_version': 1,
  'config_version': 1,
  'published_at': '2026-10-18T09:00:00Z',
  'currency': 'EUR',
  'templates': [
    {
      'key': 'quick',
      'title': 'Quick visit',
      'allow_unplanned': true,
      'blocks': [
        {
          'key': 'main',
          'title': 'Main',
          'required': true,
          'repeat': {'mode': 'single'},
          'questions': [
            {
              'key': 'ok',
              'type': 'boolean',
              'label': 'All good?',
              'required': true,
            },
            {'key': 'shelf', 'type': 'photo', 'label': 'Shelf', 'max_count': 3},
          ],
        },
      ],
    },
  ],
});

/// The settings of a pull as the sync stores them: [editWindowHours] and the standard reasons, one
/// of them deactivated.
Future<void> seedSettings(AppDatabase db, {int editWindowHours = 0}) => db
    .into(db.syncState)
    .insertOnConflictUpdate(
      SyncStateCompanion.insert(
        key: SyncState.settings,
        value: Value(
          jsonEncode({
            'mark_rest_on_shelf': false,
            'edit_window_hours': editWindowHours,
            'sync_reminder_time': '19:00',
            'cancel_reasons': [
              {'key': 'no_access', 'name': 'No access', 'active': true},
              {'key': 'outlet_closed', 'name': 'Outlet closed', 'active': true},
              {'key': 'old_reason', 'name': 'Old reason', 'active': false},
            ],
          }),
        ),
      ),
    );
