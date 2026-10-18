import 'dart:async';

import 'package:flutter/cupertino.dart' show CupertinoDialogAction;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../../app/field_work.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/block_header.dart';
import '../../ui/widgets/bottom_action_bar.dart';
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
  Widget build(BuildContext context) => BlocConsumer<VisitBloc, VisitState>(
    listenWhen: (a, b) =>
        a.stage != b.stage ||
        (a.gaps != b.gaps && b.gaps != null && b.gaps!.isNotEmpty) ||
        a.photoFailed != b.photoFailed,
    listener: _onChange,
    builder: (context, state) {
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
              Padding(
                padding: const EdgeInsets.only(bottom: SfaSpacing.s),
                child: Builder(
                  builder: (context) {
                    final (done, required) = blockProgress(block, content);
                    return BlockHeader(
                      key: Key('block.${block.key}'),
                      title: block.title,
                      done: done,
                      required: required,
                      hasGaps: gapBlocks.contains(block.key),
                      onTap: () => openBlock(context, work, i),
                    );
                  },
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
              state.stage == VisitStage.finishing
                  ? 'Finishing…'
                  : 'Finish visit',
            ),
          ),
        ),
      );
    },
  );

  Future<void> _onChange(BuildContext context, VisitState state) async {
    final bloc = context.read<VisitBloc>();
    switch (state.stage) {
      case VisitStage.finished:
        unawaited(HapticFeedback.mediumImpact());
        if (context.mounted) Navigator.of(context).pop();
      case VisitStage.confirming:
        final ok = await _confirm(context);
        bloc.add(ok ? const FinishConfirmed() : const FinishCancelled());
      case VisitStage.open:
        final gaps = state.gaps;
        if (gaps != null && gaps.isNotEmpty && !bloc.isClosed) {
          unawaited(HapticFeedback.heavyImpact());
          if (context.mounted) await _showGaps(context, work, state);
        }
      case VisitStage.loading || VisitStage.missing || VisitStage.finishing:
        break;
    }
    if (state.photoFailed > 0 && context.mounted) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          const SnackBar(
            content: Text('The photo could not be saved. Take it again.'),
          ),
        );
    }
  }

  Future<bool> _confirm(BuildContext context) async {
    final ok = await showAdaptiveDialog<bool>(
      context: context,
      builder: (context) => AlertDialog.adaptive(
        title: const Text('Finish the visit?'),
        content: const Text(
          'It will be sent as soon as there is network. You cannot change it '
          'after that.',
        ),
        actions: [
          adaptiveAction(
            context,
            key: const Key('confirm.cancel'),
            label: 'Not yet',
            onPressed: () => Navigator.of(context).pop(false),
          ),
          adaptiveAction(
            context,
            key: const Key('confirm.finish'),
            label: 'Finish',
            onPressed: () => Navigator.of(context).pop(true),
          ),
        ],
      ),
    );
    return ok ?? false;
  }
}

/// A dialog button in the platform's style.
Widget adaptiveAction(
  BuildContext context, {
  required Key key,
  required String label,
  required VoidCallback onPressed,
}) => switch (Theme.of(context).platform) {
  TargetPlatform.iOS || TargetPlatform.macOS => CupertinoDialogAction(
    key: key,
    onPressed: onPressed,
    child: Text(label),
  ),
  _ => TextButton(key: key, onPressed: onPressed, child: Text(label)),
};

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
        for (final gap in state.gaps!)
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
            subtitle: Text(gapText(gap)),
            trailing: const Icon(Icons.chevron_right),
            onTap: () {
              Navigator.of(sheet).pop();
              openBlock(
                context,
                work,
                state.template!.blocks.indexWhere(
                  (b) => b.key == gap.block.key,
                ),
              );
            },
          ),
      ],
    ),
  ),
);

/// What is missing, in plain words.
String gapText(Gap gap) => switch (gap.code) {
  AnswerErrorCode.required when gap.question == null =>
    'The block is not started',
  AnswerErrorCode.required when gap.question is PhotoQuestion => 'Take a photo',
  AnswerErrorCode.required => 'Not answered',
  AnswerErrorCode.tooFew => 'Take at least ${gap.minCount} photos',
  AnswerErrorCode.tooMany => 'Too many photos: remove some',
  _ => 'Check the answer',
};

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
