import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../api/generated/export.dart';
import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../device/about_app.dart';
import '../../l10n/language.dart';
import '../../sync/sync_status.dart';
import '../../ui/tokens/tokens.dart';

/// «Technical information» (RFC-4 «Карта экранов»): what support asks about first, on one screen,
/// with «Share» to a messenger or mail and «Copy». Tokens and passwords are never here; the user
/// decides whom to send it to.
class TechInfoScreen extends StatefulWidget {
  const TechInfoScreen({
    super.key,
    required this.session,
    required this.work,
    required this.about,
    this.sync,
  });

  final Session session;
  final FieldWork work;
  final AboutApp about;
  final SyncControls? sync;

  @override
  State<TechInfoScreen> createState() => _TechInfoScreenState();
}

class _TechInfoScreenState extends State<TechInfoScreen> {
  late final Future<(DeviceRegistrationInput, int?)> _facts = (
    widget.about.device.read(),
    widget.work.storage.freeBytes(),
  ).wait;
  late final Stream<SyncStatus>? _status = widget.sync?.watchStatus();

  final _shareButton = GlobalKey();

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return FutureBuilder(
      future: _facts,
      builder: (context, facts) => StreamBuilder<SyncStatus>(
        stream: _status,
        builder: (context, status) {
          final (device, free) = facts.data ?? (null, null);
          final entries = device == null
              ? const <TechInfoEntry>[]
              : techInfoEntries(
                  l10n: l10n,
                  session: widget.session,
                  about: widget.about,
                  device: device,
                  freeBytes: free,
                  status: widget.sync == null ? null : status.data,
                  appLocale: Localizations.localeOf(context).toLanguageTag(),
                  phoneLocale: Platform.localeName,
                  now: widget.work.clock(),
                );
          return Scaffold(
            appBar: AppBar(title: Text(l10n.settingsTechInfo)),
            body: SafeArea(
              child: entries.isEmpty
                  ? const SizedBox.shrink()
                  : _list(context, entries),
            ),
          );
        },
      ),
    );
  }

  Widget _list(BuildContext context, List<TechInfoEntry> entries) {
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    final report = techInfoText(l10n.techInfoSubject, entries);
    return ListView(
      key: const Key('techInfo.list'),
      padding: const EdgeInsets.all(SfaSpacing.l),
      children: [
        Text(l10n.techInfoHint, style: text.bodyMedium),
        const SizedBox(height: SfaSpacing.l),
        Row(
          children: [
            Expanded(
              child: FilledButton.icon(
                key: _shareButton,
                icon: Icon(SfaIcons.share(Theme.of(context).platform)),
                label: Text(l10n.techInfoShare),
                onPressed: () => unawaited(_share(report)),
              ),
            ),
            const SizedBox(width: SfaSpacing.m),
            Expanded(
              child: OutlinedButton.icon(
                key: const Key('techInfo.copy'),
                icon: const Icon(SfaIcons.copy),
                label: Text(l10n.techInfoCopy),
                onPressed: () => unawaited(_copy(report)),
              ),
            ),
          ],
        ),
        const SizedBox(height: SfaSpacing.l),
        // Long ids can be selected one by one as well.
        SelectionArea(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final e in entries)
                Padding(
                  key: Key('techInfo.${e.id}'),
                  padding: const EdgeInsets.symmetric(vertical: SfaSpacing.s),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        e.label,
                        style: text.labelMedium?.copyWith(color: muted),
                      ),
                      Text(e.value, style: text.bodyLarge),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _share(String report) {
    final box = _shareButton.currentContext?.findRenderObject() as RenderBox?;
    final origin = box == null || !box.hasSize
        ? null
        : box.localToGlobal(Offset.zero) & box.size;
    return widget.work.share.share(
      report,
      subject: context.l10n.techInfoSubject,
      origin: origin,
    );
  }

  Future<void> _copy(String report) async {
    final copied = context.l10n.techInfoCopied;
    final messenger = ScaffoldMessenger.of(context);
    await Clipboard.setData(ClipboardData(text: report));
    messenger.showSnackBar(SnackBar(content: Text(copied)));
  }
}

/// One line of «Technical information»; [id] names it in tests.
class TechInfoEntry {
  const TechInfoEntry(this.id, this.label, this.value);

  final String id;
  final String label;
  final String value;
}

/// The lines of «Technical information» in the language of the app. [status] is null without a
/// sync: the sync lines are left out.
List<TechInfoEntry> techInfoEntries({
  required AppLocalizations l10n,
  required Session session,
  required AboutApp about,
  required DeviceRegistrationInput device,
  required int? freeBytes,
  required SyncStatus? status,
  required String appLocale,
  required String phoneLocale,
  required DateTime now,
}) {
  final local = now.toLocal();
  String counts(int visits, int photos, [int tasks = 0]) {
    final parts = [
      if (visits > 0) l10n.countVisits(visits),
      if (photos > 0) l10n.countPhotos(photos),
      if (tasks > 0) l10n.countTasks(tasks),
    ];
    return parts.isEmpty ? l10n.techNothing : parts.join(', ');
  }

  return [
    TechInfoEntry('app', l10n.techApp, 'OctoSFA ${device.appVersion}'),
    TechInfoEntry('environment', l10n.techEnvironment, about.environment),
    TechInfoEntry('server', l10n.techServer, about.apiBaseUrl),
    TechInfoEntry('device', l10n.techDevice, device.model),
    TechInfoEntry('os', l10n.techOs, device.osVersion),
    TechInfoEntry('deviceId', l10n.techDeviceId, device.deviceId),
    TechInfoEntry(
      'user',
      l10n.techUser,
      '${session.user.name}, ${session.user.email}',
    ),
    TechInfoEntry('userId', l10n.techUserId, session.user.id),
    TechInfoEntry('project', l10n.techProject, session.project.name),
    TechInfoEntry('projectId', l10n.techProjectId, session.project.id),
    if (status != null) ...[
      TechInfoEntry(
        'lastSync',
        l10n.techLastSync,
        switch (status.lastSuccessAt) {
          final at? => techTime(at.toLocal()),
          null => l10n.syncNever,
        },
      ),
      TechInfoEntry(
        'waiting',
        l10n.techWaiting,
        counts(status.pendingVisits, status.pendingPhotos, status.pendingTasks),
      ),
      TechInfoEntry(
        'rejected',
        l10n.techRejected,
        counts(status.rejectedVisits, status.rejectedPhotos),
      ),
    ],
    TechInfoEntry('phoneTime', l10n.techPhoneTime, techTime(local)),
    TechInfoEntry(
      'timeZone',
      l10n.techTimeZone,
      '${local.timeZoneName}, ${utcOffset(local.timeZoneOffset)}',
    ),
    TechInfoEntry('language', l10n.techLanguage, appLocale),
    TechInfoEntry('phoneLocale', l10n.techPhoneLocale, phoneLocale),
    TechInfoEntry(
      'freeSpace',
      l10n.techFreeSpace,
      freeBytes == null
          ? l10n.techUnknown
          : l10n.techFreeSpaceValue(
              (freeBytes / (1024 * 1024 * 1024)).toStringAsFixed(1),
            ),
    ),
  ];
}

/// The text that «Share» and «Copy» give: a title, then «label: value» per line.
String techInfoText(String title, List<TechInfoEntry> entries) =>
    [title, for (final e in entries) '${e.label}: ${e.value}'].join('\n');

/// A time support reads the same in any language: `2026-10-23 14:05:09`.
String techTime(DateTime t) {
  String two(int n) => n.toString().padLeft(2, '0');
  return '${t.year}-${two(t.month)}-${two(t.day)} '
      '${two(t.hour)}:${two(t.minute)}:${two(t.second)}';
}

/// `UTC+03:00`, `UTC-05:30`.
String utcOffset(Duration offset) {
  final sign = offset.isNegative ? '-' : '+';
  final minutes = offset.inMinutes.abs();
  final h = (minutes ~/ 60).toString().padLeft(2, '0');
  final m = (minutes % 60).toString().padLeft(2, '0');
  return 'UTC$sign$h:$m';
}
