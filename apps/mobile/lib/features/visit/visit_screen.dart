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

import '../../app/field_work.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/block_header.dart';
import '../../ui/widgets/bottom_action_bar.dart';
import 'answer_errors.dart';
import 'block_screen.dart';
import 'visit_bloc.dart';

/// Opens the visit [visitId] on its overview.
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

/// Overview of a visit (RFC-4 «Обзор визита»): the outlet and the time in the visit, the blocks
/// with their progress, «Finish visit» at the bottom. «Back» leaves the visit in progress.
class VisitScreen extends StatelessWidget {
  const VisitScreen({super.key, required this.work});

  final FieldWork work;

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
        listener: (context, _) =>
            _say(context, 'The photo could not be saved. Take it again.'),
      ),
      BlocListener<VisitBloc, VisitState>(
        listenWhen: (a, b) => b.finishFailed > a.finishFailed,
        listener: (context, _) =>
            _say(context, 'The visit could not be finished. Try again.'),
      ),
    ],
    child: BlocBuilder<VisitBloc, VisitState>(builder: _build),
  );

  Widget _build(BuildContext context, VisitState state) {
    final content = state.content;
    final template = state.template;
    if (state.stage == VisitStage.missing) {
      return Scaffold(
        appBar: AppBar(title: const Text('Visit')),
        body: const Padding(
          padding: EdgeInsets.all(SfaSpacing.l),
          child: Text(
            'This visit cannot be opened: its form is not on the phone. '
            'Sync and try again.',
          ),
        ),
      );
    }
    if (content == null || template == null) return const Scaffold();
    final outlet = content.outlet;
    final gapBlocks = {for (final g in state.gaps ?? <Gap>[]) g.block.key};
    final progress = visitProgress(template, answersOf(content), state.context);
    final busy =
        state.stage == VisitStage.finishing ||
        state.stage == VisitStage.finished;
    return Scaffold(
      appBar: AppBar(title: Text(outlet?.name ?? 'Visit')),
      body: ListView(
        key: const Key('visit.blocks'),
        padding: const EdgeInsets.all(SfaSpacing.l),
        children: [
          if (outlet?.address != null)
            Text(
              outlet!.address!,
              style: Theme.of(context).textTheme.bodyMedium,
            ),
          _Elapsed(since: content.visit.startedAt, clock: work.clock),
          if (content.visit.startLatitude == null)
            Padding(
              padding: const EdgeInsets.only(top: SfaSpacing.xs),
              child: Text(
                'Started without location',
                key: const Key('visit.no_location'),
                style: Theme.of(context).textTheme.bodyMedium,
              ),
            ),
          const SizedBox(height: SfaSpacing.l),
          for (final (i, block) in template.blocks.indexed)
            // A block hidden by conditions is not in the visit (RFC-2 «Семантика», 4).
            if (progress[block.key]!.visible)
              Padding(
                padding: const EdgeInsets.only(bottom: SfaSpacing.s),
                child: BlockHeader(
                  key: Key('block.${block.key}'),
                  title: block.title,
                  progress: progress[block.key]!,
                  hasGaps: gapBlocks.contains(block.key),
                  onTap: () => openBlock(context, work, i),
                ),
              ),
        ],
      ),
      bottomNavigationBar: BottomActionBar(
        child: FilledButton(
          key: const Key('visit.finish'),
          onPressed: busy || state.isProcessing
              ? null
              : () => context.read<VisitBloc>().add(const FinishRequested()),
          child: Text(
            state.stage == VisitStage.finishing ? 'Finishing…' : 'Finish visit',
          ),
        ),
      ),
    );
  }

  Future<void> _onStage(BuildContext context, VisitState state) async {
    final bloc = context.read<VisitBloc>();
    switch (state.stage) {
      case VisitStage.finished:
        unawaited(HapticFeedback.mediumImpact());
        if (context.mounted) Navigator.of(context).pop();
      case VisitStage.confirming:
        final ok = await confirmFinish(context);
        bloc.add(ok ? const FinishConfirmed() : const FinishCancelled());
      case VisitStage.loading ||
          VisitStage.missing ||
          VisitStage.open ||
          VisitStage.finishing:
        break;
    }
  }

  void _say(BuildContext context, String text) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text)));
}

/// «Finish the visit?» as RFC-4 asks for confirmations: a bottom sheet on Android, an action
/// sheet on iOS. True when the worker finishes.
Future<bool> confirmFinish(BuildContext context) async {
  const title = 'Finish the visit?';
  const message = 'It will be sent as soon as there is network.';
  final Future<bool?> asked = switch (Theme.of(context).platform) {
    TargetPlatform.iOS || TargetPlatform.macOS => showCupertinoModalPopup<bool>(
      context: context,
      builder: (sheet) => CupertinoActionSheet(
        title: const Text(title),
        message: const Text(message),
        actions: [
          CupertinoActionSheetAction(
            key: const Key('confirm.finish'),
            isDefaultAction: true,
            onPressed: () => Navigator.of(sheet).pop(true),
            child: const Text('Finish visit'),
          ),
        ],
        cancelButton: CupertinoActionSheetAction(
          key: const Key('confirm.cancel'),
          onPressed: () => Navigator.of(sheet).pop(false),
          child: const Text('Not yet'),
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
              const Text(message),
              const SizedBox(height: SfaSpacing.l),
              FilledButton(
                key: const Key('confirm.finish'),
                onPressed: () => Navigator.of(sheet).pop(true),
                child: const Text('Finish visit'),
              ),
              const SizedBox(height: SfaSpacing.s),
              TextButton(
                key: const Key('confirm.cancel'),
                onPressed: () => Navigator.of(sheet).pop(false),
                child: const Text('Not yet'),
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
    child: ListView(
      key: const Key('visit.gaps'),
      shrinkWrap: true,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.l),
          child: Text(
            'Fill these in to finish the visit',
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
                  : '${gap.block.title} → ${gap.question!.label}',
            ),
            subtitle: Text(
              errorText(gap.question, gap.code, visitDate: state.context.date),
            ),
            trailing: const Icon(Icons.chevron_right),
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
            subtitle: Text(
              count == 1 ? '1 product has gaps' : '$count products have gaps',
            ),
            trailing: const Icon(Icons.chevron_right),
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

/// Time in the visit, updated every minute.
class _Elapsed extends StatefulWidget {
  const _Elapsed({required this.since, required this.clock});

  final DateTime since;
  final DateTime Function() clock;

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
    final minutes = widget.clock().difference(widget.since).inMinutes;
    return Text(
      'In the visit for ${minutes < 1 ? 'less than a minute' : '$minutes min'}',
      style: Theme.of(context).textTheme.bodyMedium,
    );
  }
}
