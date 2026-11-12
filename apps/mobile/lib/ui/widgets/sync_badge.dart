import 'package:flutter/material.dart';

import '../../l10n/language.dart';
import '../../sync/sync_status.dart';
import '../tokens/tokens.dart';

/// The four states of [SyncBadge] (RFC-4 «Синхронизация в интерфейсе»).
enum SyncBadgeState { synced, waiting, uploading, attention }

SyncBadgeState syncBadgeState(SyncStatus s) {
  if (s.running) return SyncBadgeState.uploading;
  if (s.rejectedVisits > 0 ||
      s.rejectedPhotos > 0 ||
      s.noAccess ||
      s.configUpdateRequired ||
      s.uploadUntil != null) {
    return SyncBadgeState.attention;
  }
  // An outdated app sends its outbox first (RFC-1): the count stays until it is empty, so nobody
  // reinstalls the app over unsent visits (ADR-0044 p. 7).
  if (s.pendingVisits > 0 ||
      s.pendingPhotos > 0 ||
      s.pendingTasks > 0 ||
      s.pendingOrders > 0) {
    return SyncBadgeState.waiting;
  }
  if (s.appUpdateRequired) return SyncBadgeState.attention;
  return SyncBadgeState.synced;
}

/// What the badge says, in plain words. [now] — for tests.
String syncBadgeText(
  SyncStatus s,
  MaterialLocalizations material,
  AppLocalizations l10n, {
  DateTime? now,
}) {
  switch (syncBadgeState(s)) {
    case SyncBadgeState.uploading:
      return l10n.syncUploading;
    case SyncBadgeState.attention:
      final until = s.uploadUntil;
      if (until != null) {
        // Deactivated (ADR-0038): the deadline matters more than anything else. Once it is over,
        // the next connection deletes the data (ADR-0038 p. 4).
        if (!until.isAfter(now ?? DateTime.now())) return l10n.syncUploadOver;
        final local = until.toLocal();
        return l10n.syncUploadUntil(
          material.formatShortDate(local),
          material.formatTimeOfDay(
            TimeOfDay.fromDateTime(local),
            alwaysUse24HourFormat: true,
          ),
        );
      }
      final parts = [
        if (s.rejectedVisits > 0) l10n.countVisits(s.rejectedVisits),
        if (s.rejectedPhotos > 0) l10n.countPhotos(s.rejectedPhotos),
      ];
      if (parts.isNotEmpty) return l10n.syncNotAccepted(parts.join(', '));
      if (s.noAccess) return l10n.syncNoAccess;
      return l10n.syncUpdateApp;
    case SyncBadgeState.waiting:
      final parts = [
        if (s.pendingVisits > 0) l10n.countVisits(s.pendingVisits),
        if (s.pendingPhotos > 0) l10n.countPhotos(s.pendingPhotos),
        // Set, changed and example photos of supervisor's tasks (ADR-0059).
        if (s.pendingTasks > 0) l10n.countTasks(s.pendingTasks),
        // Queued orders, as on the mock-up «Waiting to send: 1 order» (RFC-4 «Заказы»).
        if (s.pendingOrders > 0) l10n.countOrders(s.pendingOrders),
      ];
      return l10n.syncWaiting(parts.join(', '));
    case SyncBadgeState.synced:
      final at = s.lastSuccessAt;
      if (at == null) return l10n.syncNever;
      return l10n.syncedAt(
        material.formatTimeOfDay(
          TimeOfDay.fromDateTime(at.toLocal()),
          alwaysUse24HourFormat: true,
        ),
      );
  }
}

/// Whether the worker's work reached the server (RFC-4 `SyncBadge`). Tapping it opens «Upload».
/// Waiting for network is normal: it is never shown as an error.
class SyncBadge extends StatelessWidget {
  const SyncBadge({super.key, required this.status, required this.onTap});

  final SyncStatus status;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final state = syncBadgeState(status);
    final (icon, color) = switch (state) {
      SyncBadgeState.synced => (Icons.cloud_done_outlined, c.success),
      SyncBadgeState.waiting => (Icons.cloud_queue, c.pending),
      SyncBadgeState.uploading => (Icons.cloud_upload_outlined, c.pending),
      SyncBadgeState.attention => (SfaStatus.warning.icon, c.warning),
    };
    final text = syncBadgeText(
      status,
      MaterialLocalizations.of(context),
      context.l10n,
    );
    return Semantics(
      button: true,
      liveRegion: true,
      child: InkWell(
        key: const Key('sync.badge'),
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: SfaSize.minTouchTarget),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.l),
            child: Row(
              children: [
                Icon(icon, color: color, size: SfaSize.icon),
                const SizedBox(width: SfaSpacing.s),
                Expanded(
                  child: Text(
                    text,
                    style: Theme.of(context).textTheme.bodyLarge
                        ?.copyWith(color: color),
                  ),
                ),
                if (state == SyncBadgeState.uploading)
                  const SizedBox.square(
                    dimension: SfaSize.iconSmall,
                    child: CircularProgressIndicator.adaptive(),
                  )
                else
                  Icon(Icons.chevron_right, color: c.textSecondary),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
