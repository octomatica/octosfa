import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/sync/sync_status.dart';
import 'package:sfa/ui/widgets/sync_badge.dart';

import '../helpers/l10n.dart';

void main() {
  const material = DefaultMaterialLocalizations();

  test('four states, in order of what matters (RFC-4 SyncBadge)', () {
    expect(syncBadgeState(const SyncStatus()), SyncBadgeState.synced);
    expect(
      syncBadgeState(const SyncStatus(pendingPhotos: 3)),
      SyncBadgeState.waiting,
    );
    expect(
      syncBadgeState(const SyncStatus(pendingVisits: 1, rejectedVisits: 1)),
      SyncBadgeState.attention,
    );
    expect(
      syncBadgeState(const SyncStatus(rejectedVisits: 1, running: true)),
      SyncBadgeState.uploading,
    );
    expect(
      syncBadgeState(const SyncStatus(noAccess: true)),
      SyncBadgeState.attention,
    );
    expect(
      syncBadgeState(const SyncStatus(configUpdateRequired: true)),
      SyncBadgeState.attention,
    );
    // An outdated app with an unsent outbox still shows what waits: the outbox goes first
    // (RFC-1, ADR-0044 p. 7); «Update the app» only once it is empty.
    expect(
      syncBadgeState(
        const SyncStatus(requiredAppVersion: '2.0.0', pendingVisits: 1),
      ),
      SyncBadgeState.waiting,
    );
  });

  test('S3-7: a deactivated account sees the upload deadline, then that it is over', () {
    final until = DateTime(2026, 10, 25, 18, 0);
    final s = SyncStatus(pendingVisits: 2, uploadUntil: until);
    expect(syncBadgeState(s), SyncBadgeState.attention);
    expect(
      syncBadgeText(s, material, en, now: DateTime(2026, 10, 20, 9, 0)),
      startsWith('Upload possible until '),
    );
    expect(
      syncBadgeText(s, material, en, now: DateTime(2026, 10, 20, 9, 0)),
      endsWith('18:00'),
    );
    expect(
      syncBadgeText(s, material, en, now: DateTime(2026, 10, 26, 9, 0)),
      'Upload time is over',
    );
  });

  test('says it in plain words', () {
    expect(
      syncBadgeText(
        SyncStatus(lastSuccessAt: DateTime(2026, 10, 18, 14, 32)),
        material,
        en,
      ),
      'Synced 14:32',
    );
    expect(syncBadgeText(const SyncStatus(), material, en), 'Not synced yet');
    expect(
      syncBadgeText(
        const SyncStatus(pendingVisits: 3, pendingPhotos: 41),
        material,
        en,
      ),
      '3 visits, 41 photos waiting for network',
    );
    expect(
      syncBadgeState(const SyncStatus(pendingOrders: 1)),
      SyncBadgeState.waiting,
    );
    expect(
      syncBadgeText(
        const SyncStatus(pendingVisits: 1, pendingOrders: 2),
        material,
        en,
      ),
      '1 visit, 2 orders waiting for network',
    );
    expect(
      syncBadgeText(const SyncStatus(pendingPhotos: 1), material, en),
      '1 photo waiting for network',
    );
    expect(
      syncBadgeText(const SyncStatus(rejectedVisits: 1), material, en),
      '1 visit not accepted',
    );
    expect(
      syncBadgeText(const SyncStatus(noAccess: true), material, en),
      'No access to the project',
    );
    expect(
      syncBadgeText(const SyncStatus(configUpdateRequired: true), material, en),
      'Update the app',
    );
    expect(
      syncBadgeText(
        const SyncStatus(requiredAppVersion: '2.0.0'),
        material,
        en,
      ),
      'Update the app',
    );
    expect(
      syncBadgeText(
        const SyncStatus(requiredAppVersion: '2.0.0', pendingVisits: 4),
        material,
        en,
      ),
      '4 visits waiting for network',
    );
    expect(
      syncBadgeText(const SyncStatus(running: true), material, en),
      'Uploading…',
    );
  });
}
