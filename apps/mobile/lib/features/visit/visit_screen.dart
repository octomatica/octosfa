import 'dart:async';

import 'package:flutter/cupertino.dart'
    show
        CupertinoActionSheet,
        CupertinoActionSheetAction,
        showCupertinoModalPopup;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../../api/generated/models/sync_cancel_reason.dart';
import '../../app/field_work.dart';
import '../../data/db/database.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/block_header.dart';
import '../../ui/widgets/bottom_action_bar.dart';
import '../../ui/widgets/keyboard_scope.dart';
import '../../ui/widgets/test_id.dart';
import '../orders/order_entry.dart';
import '../upload/reasons.dart';
import 'answer_errors.dart';
import 'block_screen.dart';
import 'tasks_block.dart';
import 'visit_bloc.dart';

/// Opens the visit [visitId] on its overview: a draft to fill in, a finished visit to read and,
/// within its edit window, to correct.
Future<void> openVisit(
  BuildContext context,
  FieldWork work,
  String visitId, {
  Future<void> Function()? onCompleted,
}) => Navigator.of(context).push(
  MaterialPageRoute<void>(
    builder: (_) => BlocProvider(
      create: (_) =>
          VisitBloc(work, visitId, onCompleted: onCompleted)
            ..add(const VisitOpened()),
      child: VisitScreen(work: work),
    ),
  ),
);

/// Overview of a visit (RFC-4 «Обзор визита»): the outlet and the time in the visit, the tasks for
/// the outlet, the blocks with their progress, «Finish visit» at the bottom and «Cancel visit» in
/// the menu. «Back» leaves the visit in progress. A finished visit opens for reading, with «Edit
/// visit» while its edit window is open (RFC-4 «Завершение», ADR-0047).
class VisitScreen extends StatefulWidget {
  const VisitScreen({super.key, required this.work});

  final FieldWork work;

  @override
  State<VisitScreen> createState() => _VisitScreenState();
}

class _VisitScreenState extends State<VisitScreen> {
  /// The time in the visit is brought up to date when the app goes to the background and back
  /// (ADR-0047 p. 3).
  late final AppLifecycleListener _lifecycle = AppLifecycleListener(
    onHide: _checkpoint,
    onShow: _checkpoint,
  );

  void _checkpoint() {
    final bloc = context.read<VisitBloc>();
    if (bloc.state.isEditable) bloc.add(const VisitClockCheckpoint());
  }

  @override
  void initState() {
    super.initState();
    _lifecycle;
  }

  /// Rebuilds the screen when the edit window closes: «Edit visit» goes (ADR-0047 p. 2).
  Timer? _windowClose;
  DateTime? _windowCloseAt;

  void _closeWindowAt(DateTime? end) {
    if (end == _windowCloseAt) return;
    _windowCloseAt = end;
    _windowClose?.cancel();
    _windowClose = end == null
        ? null
        // The window includes its end: the screen is rebuilt just after it.
        : Timer(
            end.difference(work.clock()) + const Duration(milliseconds: 1),
            () {
              if (mounted) setState(() {});
            },
          );
  }

  void _edit(BuildContext context, VisitState state) {
    if (state.canEdit(work.clock())) {
      context.read<VisitBloc>().add(const EditRequested());
      return;
    }
    setState(() {});
    _say(context, context.l10n.visitEditWindowOver);
  }

  @override
  void dispose() {
    _windowClose?.cancel();
    _lifecycle.dispose();
    super.dispose();
  }

  FieldWork get work => widget.work;

  @override
  Widget build(BuildContext context) => MultiBlocListener(
    listeners: [
      BlocListener<VisitBloc, VisitState>(
        listenWhen: (a, b) => a.stage != b.stage,
        listener: _onStage,
      ),
      // Only a finish check lists the gaps: a later answer changes them but must not reopen the
      // list over the block the worker is filling in.
      BlocListener<VisitBloc, VisitState>(
        listenWhen: (a, b) => b.checks > a.checks,
        listener: (context, state) async {
          unawaited(HapticFeedback.heavyImpact());
          await _showGaps(context, work, state);
        },
      ),
      BlocListener<VisitBloc, VisitState>(
        listenWhen: (a, b) => b.photoFailed > a.photoFailed,
        listener: (context, _) => _say(context, context.l10n.visitPhotoFailed),
      ),
      BlocListener<VisitBloc, VisitState>(
        listenWhen: (a, b) => b.taskPhotoNeeded > a.taskPhotoNeeded,
        listener: (context, _) =>
            _say(context, context.l10n.visitTaskPhotoNeeded),
      ),
      BlocListener<VisitBloc, VisitState>(
        listenWhen: (a, b) => b.finishFailed > a.finishFailed,
        listener: (context, _) => _say(context, context.l10n.visitFinishFailed),
      ),
      BlocListener<VisitBloc, VisitState>(
        listenWhen: (a, b) => b.cancelFailed > a.cancelFailed,
        listener: (context, _) => _say(context, context.l10n.visitCancelFailed),
      ),
    ],
    child: BlocBuilder<VisitBloc, VisitState>(builder: _build),
  );

  Widget _build(BuildContext context, VisitState state) {
    final content = state.content;
    final template = state.template;
    if (state.stage == VisitStage.missing) {
      return Scaffold(
        appBar: AppBar(title: Text(context.l10n.visitTitle)),
        body: Padding(
          padding: const EdgeInsets.all(SfaSpacing.l),
          child: Text(context.l10n.visitMissing),
        ),
      );
    }
    if (content == null || template == null) return const Scaffold();
    final outlet = content.outlet;
    final gapBlocks = {for (final g in state.gaps ?? <Gap>[]) g.block.key};
    final progress = visitProgress(template, answersOf(content), state.context);
    final visit = content.visit;
    final viewing = state.stage == VisitStage.viewing;
    final canEdit = viewing && state.canEdit(work.clock());
    _closeWindowAt(canEdit ? state.editUntil : null);
    final busy =
        state.stage == VisitStage.finishing ||
        state.stage == VisitStage.cancelling ||
        state.stage == VisitStage.finished;
    return KeyboardScope(
      child: Scaffold(
        appBar: AppBar(
          title: Text(outlet?.name ?? context.l10n.visitTitle),
          actions: [
            // A correction is finished again, not cancelled (ADR-0040 p. 2).
            if (state.stage == VisitStage.open && !state.isCorrection)
              TestId(
                'visit.menu',
                child: PopupMenuButton<void>(
                  icon: Icon(SfaIcons.more(Theme.of(context).platform)),
                  key: const Key('visit.menu'),
                  itemBuilder: (_) => [
                    PopupMenuItem<void>(
                      key: const Key('visit.cancel'),
                      onTap: () => _cancel(context, state.cancelReasons),
                      // The item itself must stay a PopupMenuEntry: its content carries the id.
                      child: TestId(
                        'visit.cancel',
                        child: Text(context.l10n.visitCancel),
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
        body: TestId(
          'visit.blocks',
          child: ListView(
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            key: const Key('visit.blocks'),
            padding: const EdgeInsets.all(SfaSpacing.l),
            children: [
              if (outlet?.address != null)
                Text(
                  outlet!.address!,
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
              if (viewing) ...[
                _Closed(visit: visit, reasons: state.cancelReasons),
                const SizedBox(height: SfaSpacing.s),
                _EditWindow(state: state, work: work),
              ] else
                _Elapsed(visit: visit, work: work),
              if (state.isCorrection && !viewing)
                Padding(
                  padding: const EdgeInsets.only(top: SfaSpacing.xs),
                  child: Text(
                    context.l10n.visitCorrecting,
                    key: const Key('visit.correcting'),
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                ),
              if (content.visit.startLatitude == null)
                Padding(
                  padding: const EdgeInsets.only(top: SfaSpacing.xs),
                  child: Text(
                    context.l10n.visitNoLocation,
                    key: const Key('visit.no_location'),
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                ),
              const SizedBox(height: SfaSpacing.l),
              // Tasks of supervisors for the outlet: a block on top, in any template (Г10).
              if (content.tasks.isNotEmpty) ...[
                TasksBlock(
                  work: work,
                  tasks: content.tasks,
                  editable: state.isEditable,
                  processing: state.processing,
                ),
                const SizedBox(height: SfaSpacing.s),
              ],
              // The order of the outlet, in a visit in progress (RFC-4 «Заказы» «Вход»).
              if (state.stage == VisitStage.open &&
                  !state.isCorrection &&
                  outlet != null &&
                  work.orders != null)
                VisitOrderCard(
                  userId: visit.userId,
                  projectId: visit.projectId,
                  work: work,
                  outletId: outlet.id,
                  visitId: visit.id,
                ),
              for (final (i, block) in template.blocks.indexed)
                // A block hidden by conditions is not in the visit (RFC-2 «Семантика», 4).
                if (progress[block.key]!.visible)
                  Padding(
                    padding: const EdgeInsets.only(bottom: SfaSpacing.s),
                    child: TestId(
                      'block.${block.key}',
                      child: BlockHeader(
                        key: Key('block.${block.key}'),
                        title: block.title,
                        progress: progress[block.key]!,
                        hasGaps: gapBlocks.contains(block.key),
                        onTap: () => openBlock(context, work, i),
                      ),
                    ),
                  ),
            ],
          ),
        ),
        bottomNavigationBar: viewing
            ? (canEdit
                  ? BottomActionBar(
                      child: FilledButton.tonal(
                        key: const Key('visit.edit'),
                        onPressed: () => _edit(context, state),
                        child: Text(context.l10n.visitEdit),
                      ),
                    )
                  : null)
            : BottomActionBar(
                child: TestId(
                  'visit.finish',
                  child: FilledButton(
                    key: const Key('visit.finish'),
                    onPressed: busy || state.isProcessing
                        ? null
                        : () => context.read<VisitBloc>().add(
                            const FinishRequested(),
                          ),
                    child: Text(switch (state.stage) {
                      VisitStage.finishing => context.l10n.visitFinishing,
                      VisitStage.cancelling => context.l10n.visitCancelling,
                      _ => context.l10n.visitFinish,
                    }),
                  ),
                ),
              ),
      ),
    );
  }

  Future<void> _cancel(
    BuildContext context,
    List<SyncCancelReason> reasons,
  ) async {
    final bloc = context.read<VisitBloc>();
    final chosen = await chooseCancelReason(context, reasons);
    if (chosen != null) {
      bloc.add(CancelConfirmed(chosen.reason, comment: chosen.comment));
    }
  }

  Future<void> _onStage(BuildContext context, VisitState state) async {
    final bloc = context.read<VisitBloc>();
    switch (state.stage) {
      case VisitStage.finished:
        unawaited(HapticFeedback.mediumImpact());
        if (context.mounted) Navigator.of(context).pop();
      case VisitStage.confirming:
        final ok = await confirmFinish(context, correction: state.isCorrection);
        bloc.add(ok ? const FinishConfirmed() : const FinishCancelled());
      case VisitStage.loading ||
          VisitStage.missing ||
          VisitStage.viewing ||
          VisitStage.open ||
          VisitStage.finishing ||
          VisitStage.cancelling:
        break;
    }
  }

  void _say(BuildContext context, String text) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text)));
}

/// «Finish the visit?» as RFC-4 asks for confirmations: a bottom sheet on Android, an action
/// sheet on iOS. True when the worker finishes. A [correction] is sent as one.
Future<bool> confirmFinish(
  BuildContext context, {
  bool correction = false,
}) async {
  final l10n = context.l10n;
  final title = l10n.visitFinishTitle;
  final message = correction
      ? l10n.visitFinishCorrection
      : l10n.visitFinishSend;
  final Future<bool?> asked = switch (Theme.of(context).platform) {
    TargetPlatform.iOS || TargetPlatform.macOS => showCupertinoModalPopup<bool>(
      context: context,
      builder: (sheet) => CupertinoActionSheet(
        title: Text(title),
        message: Text(message),
        actions: [
          TestId(
            'confirm.finish',
            child: CupertinoActionSheetAction(
              key: const Key('confirm.finish'),
              isDefaultAction: true,
              onPressed: () => Navigator.of(sheet).pop(true),
              child: Text(l10n.visitFinish),
            ),
          ),
        ],
        cancelButton: CupertinoActionSheetAction(
          key: const Key('confirm.cancel'),
          onPressed: () => Navigator.of(sheet).pop(false),
          child: Text(l10n.visitNotYet),
        ),
      ),
    ),
    _ => showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            SfaSpacing.l,
            0,
            SfaSpacing.l,
            SfaSpacing.l,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(title, style: Theme.of(sheet).textTheme.titleLarge),
              const SizedBox(height: SfaSpacing.s),
              Text(message),
              const SizedBox(height: SfaSpacing.l),
              TestId(
                'confirm.finish',
                child: FilledButton(
                  key: const Key('confirm.finish'),
                  onPressed: () => Navigator.of(sheet).pop(true),
                  child: Text(l10n.visitFinish),
                ),
              ),
              const SizedBox(height: SfaSpacing.s),
              TextButton(
                key: const Key('confirm.cancel'),
                onPressed: () => Navigator.of(sheet).pop(false),
                child: Text(l10n.visitNotYet),
              ),
            ],
          ),
        ),
      ),
    ),
  };
  return await asked ?? false;
}

/// What the finish check found: «block → question» with a jump to each (RFC-4 «Завершение»).
Future<void> _showGaps(
  BuildContext context,
  FieldWork work,
  VisitState state,
) => showModalBottomSheet<void>(
  context: context,
  showDragHandle: true,
  builder: (sheet) => SafeArea(
    child: TestId(
      'visit.gaps',
      child: ListView(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        key: const Key('visit.gaps'),
        shrinkWrap: true,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.l),
            child: Text(
              sheet.l10n.visitGapsTitle,
              style: Theme.of(sheet).textTheme.titleLarge,
            ),
          ),
          const SizedBox(height: SfaSpacing.s),
          for (final gap in state.gaps!.where((g) => g.product == null))
            ListTile(
              minTileHeight: SfaSize.listRow,
              leading: Icon(
                SfaStatus.warning.icon,
                color: SfaColors.of(sheet).warning,
              ),
              title: Text(
                gap.question == null
                    ? gap.block.title
                    : sheet.l10n.visitGap(gap.block.title, gap.question!.label),
              ),
              subtitle: Text(
                errorText(
                  gap.question,
                  gap.code,
                  sheet.l10n,
                  visitDate: state.context.date,
                ),
              ),
              trailing: const Icon(SfaIcons.next),
              onTap: () {
                Navigator.of(sheet).pop();
                openBlock(context, work, _blockIndex(state, gap.block));
              },
            ),
          // A per_product block is one line: its rows with gaps open filtered.
          for (final (block, count) in _productGaps(state.gaps!))
            ListTile(
              key: Key('gaps.${block.key}'),
              minTileHeight: SfaSize.listRow,
              leading: Icon(
                SfaStatus.warning.icon,
                color: SfaColors.of(sheet).warning,
              ),
              title: Text(block.title),
              subtitle: Text(sheet.l10n.visitProductGaps(count)),
              trailing: const Icon(SfaIcons.next),
              onTap: () {
                Navigator.of(sheet).pop();
                openBlock(
                  context,
                  work,
                  _blockIndex(state, block),
                  gapsOnly: true,
                );
              },
            ),
        ],
      ),
    ),
  ),
);

int _blockIndex(VisitState state, Block block) =>
    state.template!.blocks.indexWhere((b) => b.key == block.key);

/// Per_product blocks with gaps and how many SKU have them, in gap order.
List<(Block, int)> _productGaps(List<Gap> gaps) {
  final products = <String, (Block, Set<String>)>{};
  for (final g in gaps) {
    final product = g.product;
    if (product == null) continue;
    products.putIfAbsent(g.block.key, () => (g.block, {})).$2.add(product);
  }
  return [for (final (block, ids) in products.values) (block, ids.length)];
}

/// Time in the visit, updated every minute: by the monotonic clock of the visit (Г4), by the wall
/// clock for a visit started without it.
class _Elapsed extends StatefulWidget {
  const _Elapsed({required this.visit, required this.work});

  final VisitRow visit;
  final FieldWork work;

  @override
  State<_Elapsed> createState() => _ElapsedState();
}

class _ElapsedState extends State<_Elapsed> {
  late final Timer _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(minutes: 1), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _timer.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final work = widget.work;
    final visit = widget.visit;
    final elapsed =
        work.visits.elapsed(visit) ?? work.clock().difference(visit.startedAt);
    return Text(
      context.l10n.visitElapsed(_minutes(elapsed.inMilliseconds, context.l10n)),
      style: Theme.of(context).textTheme.bodyMedium,
    );
  }
}

/// How a visit opened for reading ended: cancelled with its reason, or finished, corrected, not
/// accepted; and how long it took.
class _Closed extends StatelessWidget {
  const _Closed({required this.visit, required this.reasons});

  final VisitRow visit;
  final List<SyncCancelReason> reasons;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final finished = visit.finishedAt;
    final duration = visit.clockAnchorMs == null ? visit.durationMs : null;
    final corrected = visit.correctedAt;
    final l10n = context.l10n;
    final lines = [
      if (visit.cancelledAt case final at?)
        l10n.visitCancelledAt(
          _time(context, at),
          cancelReasonName(reasons, visit.cancelReason),
        )
      else if (finished != null)
        l10n.visitFinishedAt(_time(context, finished)),
      if (duration != null) l10n.visitTook(_minutes(duration, l10n)),
      if (corrected != null) l10n.visitCorrectedAt(_time(context, corrected)),
      if (visit.status == VisitStatus.rejected)
        l10n.visitRejected(visitRejectionText(visit.rejection, l10n)),
    ];
    return Text(
      lines.join('\n'),
      key: const Key('visit.closed'),
      style: text.bodyMedium,
    );
  }
}

/// Until when a visit opened for reading can be corrected with «Edit visit», or why it cannot be
/// changed (RFC-4 «Завершение»).
class _EditWindow extends StatelessWidget {
  const _EditWindow({required this.state, required this.work});

  final VisitState state;
  final FieldWork work;

  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.bodyLarge;
    final now = work.clock();
    final until = state.editUntil;
    if (!state.canEdit(now) || until == null) {
      final visit = state.content?.visit;
      return Text(
        visit?.cancelledAt != null
            ? context.l10n.visitCancelledReadOnly
            : context.l10n.visitReadOnly,
        key: const Key('visit.read_only'),
        style: style,
      );
    }
    final local = until.toLocal();
    final today = now.toLocal();
    final sameDay =
        local.year == today.year &&
        local.month == today.month &&
        local.day == today.day;
    final l10n = MaterialLocalizations.of(context);
    final when = sameDay
        ? _time(context, until)
        : '${l10n.formatMediumDate(local)}, ${_time(context, until)}';
    return Text(
      context.l10n.visitEditUntil(when),
      key: const Key('visit.edit_until'),
      style: style,
    );
  }
}

/// The name of reason [key] among [reasons]; the key itself when the phone does not know it.
String cancelReasonName(List<SyncCancelReason> reasons, String? key) =>
    reasons.where((r) => r.key == key).firstOrNull?.name ?? key ?? '';

String _minutes(int ms, AppLocalizations l10n) {
  final minutes = ms ~/ 60000;
  return minutes < 1 ? l10n.durationUnderMinute : l10n.durationMinutes(minutes);
}

String _time(BuildContext context, DateTime at) =>
    MaterialLocalizations.of(context).formatTimeOfDay(
      TimeOfDay.fromDateTime(at.toLocal()),
      alwaysUse24HourFormat: true,
    );

/// A cancel reason and the worker's comment.
typedef CancelChoice = ({String reason, String? comment});

/// «Cancel visit» (В4, RFC-4 «Прерывание»): the active reasons of the project, an optional
/// comment and the confirmation in one bottom sheet. Null when the worker keeps the visit.
Future<CancelChoice?> chooseCancelReason(
  BuildContext context,
  List<SyncCancelReason> reasons,
) => showModalBottomSheet<CancelChoice>(
  context: context,
  showDragHandle: true,
  isScrollControlled: true,
  builder: (_) => _CancelSheet(
    reasons: [
      for (final r in reasons)
        if (r.active) r,
    ],
  ),
);

class _CancelSheet extends StatefulWidget {
  const _CancelSheet({required this.reasons});

  final List<SyncCancelReason> reasons;

  @override
  State<_CancelSheet> createState() => _CancelSheetState();
}

class _CancelSheetState extends State<_CancelSheet> {
  String? _reason;
  final _comment = TextEditingController();

  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final reasons = widget.reasons;
    final reason = _reason;
    final l10n = context.l10n;
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          SfaSpacing.l,
          0,
          SfaSpacing.l,
          SfaSpacing.l + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: SingleChildScrollView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          child: Column(
            key: const Key('cancel.sheet'),
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(l10n.cancelTitle, style: text.titleLarge),
              const SizedBox(height: SfaSpacing.s),
              Text(l10n.cancelBody),
              const SizedBox(height: SfaSpacing.m),
              if (reasons.isEmpty)
                Text(l10n.cancelNoReasons, key: const Key('cancel.no_reasons'))
              else ...[
                Text(l10n.cancelWhy, style: text.titleMedium),
                RadioGroup<String>(
                  groupValue: reason,
                  onChanged: (v) => setState(() => _reason = v),
                  child: Column(
                    children: [
                      for (final r in reasons)
                        TestId(
                          'cancel.reason.${r.key}',
                          child: RadioListTile<String>.adaptive(
                            key: Key('cancel.reason.${r.key}'),
                            value: r.key,
                            title: Text(r.name),
                            contentPadding: EdgeInsets.zero,
                          ),
                        ),
                    ],
                  ),
                ),
                TextField(
                  key: const Key('cancel.comment'),
                  onTapOutside: dismissKeyboardOnTapOutside,
                  controller: _comment,
                  maxLength: 1000,
                  minLines: 1,
                  maxLines: 3,
                  decoration: InputDecoration(hintText: l10n.cancelComment),
                ),
              ],
              const SizedBox(height: SfaSpacing.m),
              TestId(
                'cancel.confirm',
                child: FilledButton(
                  key: const Key('cancel.confirm'),
                  onPressed: reason == null
                      ? null
                      : () =>
                            Navigator.of(context)
                                .pop((reason: reason, comment: _comment.text)),
                  child: Text(l10n.visitCancel),
                ),
              ),
              const SizedBox(height: SfaSpacing.s),
              TextButton(
                key: const Key('cancel.keep'),
                onPressed: () => Navigator.of(context).pop(),
                child: Text(l10n.cancelKeep),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
