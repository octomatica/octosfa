import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../../app/field_work.dart';
import '../../data/db/database.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/bottom_action_bar.dart';
import '../../ui/widgets/photo_slot.dart';
import '../../ui/widgets/yes_no_toggle.dart';
import 'camera_screen.dart';
import 'visit_bloc.dart';

/// Opens block [index] of the visit in [context]'s [VisitBloc].
Future<void> openBlock(BuildContext context, FieldWork work, int index) {
  final bloc = context.read<VisitBloc>();
  return Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => BlocProvider.value(
        value: bloc,
        child: BlockScreen(work: work, index: index),
      ),
    ),
  );
}

/// A `single` block (RFC-4 «Блок single»): its questions one under another, each answer saved at
/// once; «Next block» at the bottom.
class BlockScreen extends StatelessWidget {
  const BlockScreen({super.key, required this.work, required this.index});

  final FieldWork work;
  final int index;

  @override
  Widget build(BuildContext context) => BlocConsumer<VisitBloc, VisitState>(
    listenWhen: (a, b) => b.stage == VisitStage.finished,
    listener: (context, _) => Navigator.of(context).pop(),
    builder: (context, state) {
      final template = state.template;
      final content = state.content;
      if (template == null || content == null) return const Scaffold();
      final block = template.blocks[index];
      final last = index == template.blocks.length - 1;
      final gaps = {
        for (final g in state.gaps ?? <Gap>[])
          if (g.question != null) g.question!.key,
      };
      return Scaffold(
        appBar: AppBar(title: Text(block.title)),
        body: ListView(
          padding: const EdgeInsets.all(SfaSpacing.l),
          children: [
            for (final q in block.questions)
              Padding(
                padding: const EdgeInsets.only(bottom: SfaSpacing.m),
                child: _QuestionCard(
                  key: Key('question.${q.key}'),
                  question: q,
                  hasGap: gaps.contains(q.key),
                  child: switch (q) {
                    BooleanQuestion() => YesNoToggle(
                      value: content.answers[q.key] as bool?,
                      onChanged: (v) => context.read<VisitBloc>().add(
                        AnswerChanged(q.key, v),
                      ),
                    ),
                    PhotoQuestion() => _PhotoAnswer(
                      work: work,
                      question: q,
                      photos: content.photos[q.key] ?? const [],
                      processing: state.processing[q.key] ?? 0,
                    ),
                    // Slice 1 publishes only `boolean` and `photo` (task 1.4).
                    _ => const Text('This question needs a newer app.'),
                  },
                ),
              ),
          ],
        ),
        bottomNavigationBar: BottomActionBar(
          child: FilledButton.tonal(
            key: const Key('block.next'),
            onPressed: () {
              final navigator = Navigator.of(context);
              if (last) {
                navigator.pop();
              } else {
                navigator.pushReplacement(
                  MaterialPageRoute<void>(
                    builder: (_) => BlocProvider.value(
                      value: context.read<VisitBloc>(),
                      child: BlockScreen(work: work, index: index + 1),
                    ),
                  ),
                );
              }
            },
            child: Text(last ? 'Back to the visit' : 'Next block'),
          ),
        ),
      );
    },
  );
}

class _QuestionCard extends StatelessWidget {
  const _QuestionCard({
    super.key,
    required this.question,
    required this.hasGap,
    required this.child,
  });

  final Question question;
  final bool hasGap;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final text = Theme.of(context).textTheme;
    final hint = question.hint;
    return Card(
      shape: hasGap
          ? RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(SfaRadius.card),
              side: BorderSide(color: c.warning, width: SfaSize.border),
            )
          : null,
      child: Padding(
        padding: const EdgeInsets.all(SfaSpacing.l),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(question.label, style: text.titleMedium),
            if (question.required) Text('Required', style: text.bodyMedium),
            if (hint != null) Text(hint, style: text.bodyMedium),
            if (hasGap)
              Row(
                children: [
                  Icon(
                    SfaStatus.warning.icon,
                    color: c.warning,
                    size: SfaSize.iconSmall,
                  ),
                  const SizedBox(width: SfaSpacing.xs),
                  Text('Missing', style: TextStyle(color: c.warning)),
                ],
              ),
            const SizedBox(height: SfaSpacing.m),
            child,
          ],
        ),
      ),
    );
  }
}

/// Photo slots of a question: the photos taken, the ones being saved, and an empty slot while the
/// limit of the config is not reached (RFC-4 «Фото»).
class _PhotoAnswer extends StatelessWidget {
  const _PhotoAnswer({
    required this.work,
    required this.question,
    required this.photos,
    required this.processing,
  });

  final FieldWork work;
  final PhotoQuestion question;
  final List<PhotoRow> photos;
  final int processing;

  @override
  Widget build(BuildContext context) {
    final max = question.maxCount;
    final taken = photos.length + processing;
    final left = max == null ? null : max - taken;
    final min = question.minCount;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(
          spacing: SfaSpacing.s,
          runSpacing: SfaSpacing.s,
          children: [
            for (final p in photos)
              PhotoSlot(
                key: Key('photo.${p.id}'),
                photo: p,
                onTap: () => _view(context, p),
              ),
            for (var i = 0; i < processing; i++)
              const SizedBox.square(
                dimension: SfaSize.photoSlot,
                child: Center(child: CircularProgressIndicator.adaptive()),
              ),
            if (left == null || left > 0)
              EmptyPhotoSlot(
                key: Key('photo.add.${question.key}'),
                onTap: () => _camera(context, left),
              ),
          ],
        ),
        if (min != null || max != null) ...[
          const SizedBox(height: SfaSpacing.s),
          Text(
            [if (min != null) 'at least $min', if (max != null) 'up to $max']
                .join(', ')
                .replaceFirstMapped(RegExp('^.'), (m) => m[0]!.toUpperCase()),
            style: Theme.of(context).textTheme.bodyMedium,
          ),
        ],
      ],
    );
  }

  void _camera(BuildContext context, int? limit) {
    final bloc = context.read<VisitBloc>();
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        fullscreenDialog: true,
        builder: (_) => CameraScreen(
          camera: work.camera,
          limit: limit,
          onDone: (shot) => bloc.add(PhotoTaken(question.key, shot)),
        ),
      ),
    );
  }

  void _view(BuildContext context, PhotoRow photo) {
    final bloc = context.read<VisitBloc>();
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => PhotoViewScreen(
          photo: photo,
          onDelete: () => bloc.add(PhotoRemoved(photo.id)),
        ),
      ),
    );
  }
}

/// A photo full screen, with «Delete» while the visit is in progress.
class PhotoViewScreen extends StatelessWidget {
  const PhotoViewScreen({super.key, required this.photo, this.onDelete});

  final PhotoRow photo;
  final VoidCallback? onDelete;

  @override
  Widget build(BuildContext context) {
    final file = File(photo.filePath);
    final delete = onDelete;
    return Scaffold(
      appBar: AppBar(title: const Text('Photo')),
      body: Center(
        child: file.existsSync()
            ? InteractiveViewer(child: Image.file(file))
            : const Text('The photo is uploaded and no longer on the phone.'),
      ),
      bottomNavigationBar: delete == null
          ? null
          : BottomActionBar(
              child: OutlinedButton.icon(
                key: const Key('photo.delete'),
                icon: const Icon(Icons.delete_outline),
                label: const Text('Delete photo'),
                onPressed: () {
                  delete();
                  Navigator.of(context).pop();
                },
              ),
            ),
    );
  }
}
