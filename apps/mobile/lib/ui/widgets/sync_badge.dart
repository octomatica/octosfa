import 'package:flutter/material.dart';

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
  if (s.pendingVisits > 0 || s.pendingPhotos > 0 || s.pendingTasks > 0) {
    return SyncBadgeState.waiting;
  }
  if (s.appUpdateRequired) return SyncBadgeState.attention;
  return SyncBadgeState.synced;
}

String _count(int n, String one) => '$n $one${n == 1 ? '' : 's'}';

/// What the badge says, in plain words. [now] — for tests.
String syncBadgeText(
  SyncStatus s,
  MaterialLocalizations l10n, {
  DateTime? now,
}) {
  switch (syncBadgeState(s)) {
    case SyncBadgeState.uploading:
      return 'Uploading…';
    case SyncBadgeState.attention:
      final until = s.uploadUntil;
      if (until != null) {
        // Deactivated (ADR-0038): the deadline matters more than anything else. Once it is over,
        // the next connection deletes the data (ADR-0038 p. 4).
        if (!until.isAfter(now ?? DateTime.now())) return 'Upload time is over';
        final local = until.toLocal();
        return 'Upload possible until ${l10n.formatShortDate(local)} '
            '${l10n.formatTimeOfDay(TimeOfDay.fromDateTime(local), alwaysUse24HourFormat: true)}';
      }
      final parts = [
        if (s.rejectedVisits > 0) _count(s.rejectedVisits, 'visit'),
        if (s.rejectedPhotos > 0) _count(s.rejectedPhotos, 'photo'),
      ];
      if (parts.isNotEmpty) {
        return '${parts.join(', ')} not accepted';
      }
      if (s.noAccess) return 'No access to the project';
      return 'Update the app';
    case SyncBadgeState.waiting:
      final parts = [
        if (s.pendingVisits > 0) _count(s.pendingVisits, 'visit'),
        if (s.pendingPhotos > 0) _count(s.pendingPhotos, 'photo'),
        // Set, changed and example photos of supervisor's tasks (ADR-0059).
        if (s.pendingTasks > 0) _count(s.pendingTasks, 'task'),
      ];
      return '${parts.join(', ')} waiting for network';
    case SyncBadgeState.synced:
      final at = s.lastSuccessAt;
      if (at == null) return 'Not synced yet';
      return 'Synced ${l10n.formatTimeOfDay(TimeOfDay.fromDateTime(at.toLocal()), alwaysUse24HourFormat: true)}';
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
    final text = syncBadgeText(status, MaterialLocalizations.of(context));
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
