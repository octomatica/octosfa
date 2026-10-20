import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart';
import '../../data/field_data.dart';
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

  @override
  Widget build(BuildContext context) => StreamBuilder<SyncStatus>(
    stream: _status,
    builder: (context, statusSnapshot) {
      final status = statusSnapshot.data ?? const SyncStatus();
      return Scaffold(
        appBar: AppBar(title: const Text('Upload')),
        body: StreamBuilder<List<VisitSummary>>(
          stream: _visits,
          builder: (context, visitsSnapshot) => StreamBuilder<List<PhotoRow>>(
            stream: _photos,
            builder: (context, photosSnapshot) => _body(
              context,
              status,
              visitsSnapshot.data ?? const [],
              photosSnapshot.data ?? const [],
            ),
          ),
        ),
        bottomNavigationBar: BottomActionBar(
          child: FilledButton(
            key: const Key('upload.sync'),
            onPressed: status.running
                ? null
                : () => unawaited(widget.sync.syncNow()),
            child: Text(status.running ? 'Syncing…' : 'Sync now'),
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
  ) {
    final text = Theme.of(context).textTheme;
    final l10n = MaterialLocalizations.of(context);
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
              ? 'Not synced yet'
              : 'Last sync: ${l10n.formatShortDate(last)} '
                    '${l10n.formatTimeOfDay(TimeOfDay.fromDateTime(last), alwaysUse24HourFormat: true)}',
          key: const Key('upload.last'),
          style: text.bodyLarge,
        ),
        if (status.uploadUntil case final until?) ...[
          const SizedBox(height: SfaSpacing.m),
          StatusMessage(
            key: const Key('upload.deactivated'),
            status: SfaStatus.warning,
            text:
                'Your account is deactivated. Connect to the network to send '
                'your visits by ${_when(l10n, until)}: after that they are '
                'deleted from this phone. $rejectionAdvice',
          ),
        ],
        if (status.noAccess && status.uploadUntil == null) ...[
          const SizedBox(height: SfaSpacing.m),
          const StatusMessage(
            status: SfaStatus.warning,
            text: 'You have no access to the project. $rejectionAdvice',
          ),
        ],
        if (status.appUpdateRequired) ...[
          const SizedBox(height: SfaSpacing.m),
          const StatusMessage(
            key: Key('upload.app_update'),
            status: SfaStatus.warning,
            text:
                'This version of the app is no longer supported. What you did '
                'is still sent; update the app to start new visits.',
          ),
        ],
        if (status.configUpdateRequired) ...[
          const SizedBox(height: SfaSpacing.m),
          const StatusMessage(
            status: SfaStatus.warning,
            text:
                'The project uses a newer visit form. Update the app; until '
                'then visits use the previous form.',
          ),
        ],
        const SizedBox(height: SfaSpacing.xl),
        Text('Waiting to be sent', style: text.titleLarge),
        const SizedBox(height: SfaSpacing.s),
        if (waiting.isEmpty && pendingPhotos == 0)
          const StatusMessage(
            status: SfaStatus.success,
            text: 'Everything is sent.',
          )
        else ...[
          for (final v in waiting)
            ListTile(
              key: Key('upload.visit.${v.visit.id}'),
              minTileHeight: SfaSize.listRow,
              leading: const Icon(Icons.schedule),
              title: Text(v.outlet?.name ?? 'Outlet'),
              subtitle: Text(_when(l10n, v.visit.startedAt)),
            ),
          if (pendingPhotos > 0)
            ListTile(
              key: const Key('upload.photos'),
              minTileHeight: SfaSize.listRow,
              leading: const Icon(Icons.photo_outlined),
              title: Text(
                '$pendingPhotos photo${pendingPhotos == 1 ? '' : 's'}',
              ),
              subtitle: const Text('Sent after their visits'),
            ),
          const SizedBox(height: SfaSpacing.s),
          Text(
            'They are sent as soon as there is network.',
            style: text.bodyMedium,
          ),
        ],
        if (rejected.isNotEmpty || rejectedPhotos.isNotEmpty) ...[
          const SizedBox(height: SfaSpacing.xl),
          Text('Not accepted', style: text.titleLarge),
          const SizedBox(height: SfaSpacing.s),
          for (final v in rejected)
            _Rejected(
              key: Key('upload.rejected.${v.visit.id}'),
              title:
                  '${v.outlet?.name ?? 'Outlet'}, '
                  '${_when(l10n, v.visit.startedAt)}',
              reason: visitRejectionText(v.visit.rejection),
            ),
          for (final p in rejectedPhotos)
            _Rejected(
              key: Key('upload.rejected_photo.${p.id}'),
              title: 'Photo, ${_when(l10n, p.takenAt)}',
              reason: photoRejectionText(p.rejection),
            ),
          Text(
            '$rejectionAdvice They stay on this phone for '
            '${rejectedRetention.inDays} days.',
            style: text.bodyLarge,
          ),
        ],
        if (widget.work.deleteDatabaseKey case final deleteKey?) ...[
          const SizedBox(height: SfaSpacing.xxl),
          OutlinedButton(
            key: const Key('upload.test.delete_key'),
            onPressed: () => _deleteKey(context, deleteKey),
            child: const Text('Delete database key (test)'),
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
      builder: (context) => const AlertDialog(
        key: Key('upload.test.key_deleted'),
        title: Text('Database key deleted'),
        content: Text(
          'Close the app completely and open it again. It will ask you to '
          'sign in to unlock the saved visits.',
        ),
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
