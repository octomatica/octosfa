import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart';
import '../../data/field_data.dart';
import '../../data/orders.dart';
import '../../l10n/language.dart';
import '../../sync/sync_status.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/bottom_action_bar.dart';
import '../../ui/widgets/status_message.dart';
import 'reasons.dart';

/// «Upload» (RFC-4 «Синхронизация в интерфейсе»): what is not on the server yet, when the last
/// sync succeeded, «Sync now» and the rejected visits and photos with the reason in plain words.
class UploadScreen extends StatefulWidget {
  const UploadScreen({
    super.key,
    required this.session,
    required this.work,
    required this.sync,
  });

  final Session session;
  final FieldWork work;
  final SyncControls sync;

  @override
  State<UploadScreen> createState() => _UploadScreenState();
}

class _UploadScreenState extends State<UploadScreen> {
  late final Stream<List<VisitSummary>> _visits = widget.work.data.watchUnsent(
    widget.session.user.id,
  );
  late final Stream<List<PhotoRow>> _photos = widget.work.data
      .watchUnsentPhotos(widget.session.user.id);
  late final Stream<SyncStatus> _status = widget.sync.watchStatus();

  /// Queued orders, shown with the visits (RFC-4 «Заказы»).
  late final Stream<List<DraftSummary>> _orders =
      widget.work.orders?.watchDrafts(
        widget.session.user.id,
        widget.session.project.id,
      ) ??
      const Stream.empty();

  @override
  Widget build(BuildContext context) => StreamBuilder<SyncStatus>(
    stream: _status,
    builder: (context, statusSnapshot) {
      final status = statusSnapshot.data ?? const SyncStatus();
      return Scaffold(
        appBar: AppBar(title: Text(context.l10n.uploadTitle)),
        body: StreamBuilder<List<VisitSummary>>(
          stream: _visits,
          builder: (context, visitsSnapshot) => StreamBuilder<List<PhotoRow>>(
            stream: _photos,
            builder: (context, photosSnapshot) =>
                StreamBuilder<List<DraftSummary>>(
                  stream: _orders,
                  builder: (context, ordersSnapshot) => _body(
                    context,
                    status,
                    visitsSnapshot.data ?? const [],
                    photosSnapshot.data ?? const [],
                    [
                      for (final d
                          in ordersSnapshot.data ?? const <DraftSummary>[])
                        if (d.draft.status == OrderDraftStatus.queued) d,
                    ],
                  ),
                ),
          ),
        ),
        bottomNavigationBar: BottomActionBar(
          child: FilledButton(
            key: const Key('upload.sync'),
            onPressed: status.running
                ? null
                : () => unawaited(widget.sync.syncNow()),
            child: Text(
              status.running
                  ? context.l10n.uploadSyncing
                  : context.l10n.syncNow,
            ),
          ),
        ),
      );
    },
  );

  Widget _body(
    BuildContext context,
    SyncStatus status,
    List<VisitSummary> visits,
    List<PhotoRow> photos,
    List<DraftSummary> orders,
  ) {
    final text = Theme.of(context).textTheme;
    final material = MaterialLocalizations.of(context);
    final l10n = context.l10n;
    final waiting = visits
        .where((v) => v.visit.status == VisitStatus.completed)
        .toList();
    final rejected = visits
        .where((v) => v.visit.status == VisitStatus.rejected)
        .toList();
    final pendingPhotos = photos
        .where((p) => p.status == PhotoStatus.pending)
        .length;
    final rejectedPhotos = photos
        .where((p) => p.status == PhotoStatus.rejected)
        .toList();
    final last = status.lastSuccessAt?.toLocal();
    return ListView(
      key: const Key('upload.list'),
      padding: const EdgeInsets.all(SfaSpacing.l),
      children: [
        Text(
          last == null
              ? l10n.syncNever
              : l10n.uploadLastSync(_when(material, last)),
          key: const Key('upload.last'),
          style: text.bodyLarge,
        ),
        if (status.uploadUntil case final until?) ...[
          const SizedBox(height: SfaSpacing.m),
          StatusMessage(
            key: const Key('upload.deactivated'),
            status: SfaStatus.warning,
            text: l10n.uploadDeactivated(_when(material, until)),
          ),
        ],
        if (status.noAccess && status.uploadUntil == null) ...[
          const SizedBox(height: SfaSpacing.m),
          StatusMessage(status: SfaStatus.warning, text: l10n.uploadNoAccess),
        ],
        if (status.appUpdateRequired) ...[
          const SizedBox(height: SfaSpacing.m),
          StatusMessage(
            key: const Key('upload.app_update'),
            status: SfaStatus.warning,
            text: l10n.uploadAppUnsupported,
          ),
        ],
        if (status.configUpdateRequired) ...[
          const SizedBox(height: SfaSpacing.m),
          StatusMessage(
            status: SfaStatus.warning,
            text: l10n.uploadConfigNewer,
          ),
        ],
        const SizedBox(height: SfaSpacing.xl),
        Text(l10n.uploadWaiting, style: text.titleLarge),
        const SizedBox(height: SfaSpacing.s),
        if (waiting.isEmpty && pendingPhotos == 0 && orders.isEmpty)
          StatusMessage(status: SfaStatus.success, text: l10n.uploadAllSent)
        else ...[
          for (final v in waiting)
            ListTile(
              key: Key('upload.visit.${v.visit.id}'),
              minTileHeight: SfaSize.listRow,
              leading: const Icon(Icons.schedule),
              title: Text(v.outlet?.name ?? l10n.outletFallback),
              subtitle: Text(_when(material, v.visit.startedAt)),
            ),
          for (final o in orders)
            ListTile(
              key: Key('upload.order.${o.draft.outletId}'),
              minTileHeight: SfaSize.listRow,
              leading: const Icon(Icons.receipt_long_outlined),
              title: Text(
                l10n.uploadOrder(o.outlet?.name ?? l10n.outletFallback),
              ),
              subtitle: Text(_when(material, o.draft.updatedAt)),
            ),
          if (pendingPhotos > 0)
            ListTile(
              key: const Key('upload.photos'),
              minTileHeight: SfaSize.listRow,
              leading: const Icon(Icons.photo_outlined),
              title: Text(l10n.countPhotos(pendingPhotos)),
              subtitle: Text(l10n.uploadPhotosAfterVisits),
            ),
          const SizedBox(height: SfaSpacing.s),
          Text(l10n.uploadSentWithNetwork, style: text.bodyMedium),
        ],
        if (rejected.isNotEmpty || rejectedPhotos.isNotEmpty) ...[
          const SizedBox(height: SfaSpacing.xl),
          Text(l10n.uploadNotAccepted, style: text.titleLarge),
          const SizedBox(height: SfaSpacing.s),
          for (final v in rejected)
            _Rejected(
              key: Key('upload.rejected.${v.visit.id}'),
              title: l10n.uploadRejectedVisit(
                v.outlet?.name ?? l10n.outletFallback,
                _when(material, v.visit.startedAt),
              ),
              reason: visitRejectionText(v.visit.rejection, l10n),
            ),
          for (final p in rejectedPhotos)
            _Rejected(
              key: Key('upload.rejected_photo.${p.id}'),
              title: l10n.uploadRejectedPhoto(_when(material, p.takenAt)),
              reason: photoRejectionText(p.rejection, l10n),
            ),
          Text(
            l10n.uploadRejectedKept(rejectedRetention.inDays),
            style: text.bodyLarge,
          ),
        ],
        if (widget.work.deleteDatabaseKey case final deleteKey?) ...[
          const SizedBox(height: SfaSpacing.xxl),
          OutlinedButton(
            key: const Key('upload.test.delete_key'),
            onPressed: () => _deleteKey(context, deleteKey),
            child: Text(l10n.uploadTestDeleteKey),
          ),
        ],
      ],
    );
  }

  /// Staging build only (ADR-0042 p. 9): the phone loses its database key, as after a failed
  /// Keystore; the app recovers it from the server on the next start (S3-9).
  Future<void> _deleteKey(
    BuildContext context,
    Future<void> Function() deleteKey,
  ) async {
    await deleteKey();
    if (!context.mounted) return;
    await showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (context) => AlertDialog(
        key: const Key('upload.test.key_deleted'),
        title: Text(context.l10n.uploadTestKeyDeleted),
        content: Text(context.l10n.uploadTestKeyDeletedBody),
      ),
    );
  }
}

String _when(MaterialLocalizations l10n, DateTime at) {
  final local = at.toLocal();
  return '${l10n.formatShortDate(local)} '
      '${l10n.formatTimeOfDay(TimeOfDay.fromDateTime(local), alwaysUse24HourFormat: true)}';
}

class _Rejected extends StatelessWidget {
  const _Rejected({super.key, required this.title, required this.reason});

  final String title;
  final String reason;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    return ListTile(
      minTileHeight: SfaSize.listRow,
      leading: Icon(SfaStatus.warning.icon, color: c.warning),
      title: Text(title),
      subtitle: Text(reason),
    );
  }
}
