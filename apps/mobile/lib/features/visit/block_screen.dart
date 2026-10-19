import 'dart:io';

import 'package:flutter/cupertino.dart'
    show
        CupertinoActionSheet,
        CupertinoActionSheetAction,
        showCupertinoModalPopup;
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../../app/field_work.dart';
import '../../data/db/database.dart';
import '../../photos/gallery.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/bottom_action_bar.dart';
import '../../ui/widgets/photo_slot.dart';
import '../../ui/widgets/date_fields.dart' show isoDay;
import 'answer_errors.dart';
import 'answer_field.dart';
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
      final visible = state.visibility;
      final next = [
        for (var i = index + 1; i < template.blocks.length; i++)
          if (visible[template.blocks[i].key] != false) i,
      ].firstOrNull;
      final last = next == null;
      final missing = {
        for (final g in state.gaps ?? <Gap>[])
          if (g.question != null) g.question!.key,
      };
      // A wrong value shows at once; what is not filled in yet (no answer, too few photos or
      // options) after a finish check (RFC-4 «Завершение»).
      final errors = <String, AnswerErrorCode>{};
      for (final e in state.errors) {
        final unfinished =
            e.code == AnswerErrorCode.required ||
            e.code == AnswerErrorCode.tooFew;
        if (!unfinished || missing.contains(e.key)) {
          errors.putIfAbsent(e.key, () => e.code);
        }
      }
      final date = state.context.date ?? isoDay(work.clock());
      final Widget body;
      if (visible[block.key] == false) {
        body = const _Notice(
          key: Key('block.hidden'),
          text: 'This block does not apply to this visit.',
        );
      } else if (block.repeat is RepeatPerProduct) {
        // The block by SKU comes with task 2.13; a published config has none before it.
        body = const _Notice(text: 'This block needs a newer app.');
      } else {
        body = ListView(
          padding: const EdgeInsets.all(SfaSpacing.l),
          children: [
            for (final q in block.questions)
              // A question shown by an answer opens in place; a hidden one folds away, so the
              // content does not jump (RFC-4 «Блок single»).
              AnimatedSize(
                key: Key('slot.${q.key}'),
                duration: const Duration(milliseconds: 200),
                alignment: Alignment.topCenter,
                child: visible[q.key] == false
                    ? const SizedBox(width: double.infinity)
                    : Padding(
                        padding: const EdgeInsets.only(bottom: SfaSpacing.m),
                        child: _QuestionCard(
                          key: Key('question.${q.key}'),
                          question: q,
                          error: switch (errors[q.key]) {
                            null => null,
                            final code => errorText(q, code, visitDate: date),
                          },
                          child: q is PhotoQuestion
                              ? _PhotoAnswer(
                                  work: work,
                                  question: q,
                                  photos: content.photos[q.key] ?? const [],
                                  processing: state.processing[q.key] ?? 0,
                                )
                              : answerField(
                                  question: q,
                                  value: content.answers[q.key],
                                  currency: state.currency,
                                  visitDate: date,
                                  onChanged: (v) => context
                                      .read<VisitBloc>()
                                      .add(AnswerChanged(q.key, v)),
                                ),
                        ),
                      ),
              ),
          ],
        );
      }
      return Scaffold(
        appBar: AppBar(title: Text(block.title)),
        body: body,
        bottomNavigationBar: BottomActionBar(
          child: FilledButton.tonal(
            key: const Key('block.next'),
            onPressed: () {
              final navigator = Navigator.of(context);
              if (next == null) {
                navigator.pop();
              } else {
                navigator.pushReplacement(
                  MaterialPageRoute<void>(
                    builder: (_) => BlocProvider.value(
                      value: context.read<VisitBloc>(),
                      child: BlockScreen(work: work, index: next),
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

class _Notice extends StatelessWidget {
  const _Notice({super.key, required this.text});

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(SfaSpacing.l),
    child: Text(text, style: Theme.of(context).textTheme.bodyLarge),
  );
}

class _QuestionCard extends StatelessWidget {
  const _QuestionCard({
    super.key,
    required this.question,
    required this.error,
    required this.child,
  });

  final Question question;

  /// What the validator finds wrong, in plain words.
  final String? error;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final text = Theme.of(context).textTheme;
    final hint = question.hint;
    final error = this.error;
    return Card(
      shape: error != null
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
            if (error != null)
              Row(
                key: const Key('question.error'),
                children: [
                  Icon(
                    SfaStatus.warning.icon,
                    color: c.warning,
                    size: SfaSize.iconSmall,
                  ),
                  const SizedBox(width: SfaSpacing.xs),
                  Flexible(
                    child: Text(error, style: TextStyle(color: c.warning)),
                  ),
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
                onTap: () => _add(context, left),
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

  /// The camera, or with `allow_gallery` a choice «Camera / Gallery» first (RFC-4 «Фото»).
  Future<void> _add(BuildContext context, int? limit) async {
    if (!question.allowGallery) return _camera(context, limit);
    final source = await choosePhotoSource(context);
    if (!context.mounted) return;
    switch (source) {
      case PhotoSource.camera:
        _camera(context, limit);
      case PhotoSource.gallery:
        await _gallery(context);
      case PhotoSource.$unknown || null:
        break;
    }
  }

  Future<void> _gallery(BuildContext context) async {
    final bloc = context.read<VisitBloc>();
    final messenger = ScaffoldMessenger.of(context);
    try {
      final path = await work.gallery.pick();
      if (path != null) {
        bloc.add(PhotoTaken(question.key, path, source: PhotoSource.gallery));
      }
    } on Object catch (error, stack) {
      work.onError?.call(error, stack);
      messenger
        ..hideCurrentSnackBar()
        ..showSnackBar(
          const SnackBar(content: Text('The gallery could not be opened.')),
        );
    }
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

/// «Camera / Gallery» as RFC-4 asks for the photo source: a bottom sheet on Android, an action
/// sheet on iOS. Null when the worker closes it.
Future<PhotoSource?> choosePhotoSource(BuildContext context) =>
    switch (Theme.of(context).platform) {
      TargetPlatform.iOS ||
      TargetPlatform.macOS => showCupertinoModalPopup<PhotoSource>(
        context: context,
        builder: (sheet) => CupertinoActionSheet(
          actions: [
            for (final (source, label) in _sources)
              CupertinoActionSheetAction(
                key: Key('photo.source.${source.name}'),
                onPressed: () => Navigator.of(sheet).pop(source),
                child: Text(label),
              ),
          ],
          cancelButton: CupertinoActionSheetAction(
            onPressed: () => Navigator.of(sheet).pop(),
            child: const Text('Cancel'),
          ),
        ),
      ),
      _ => showModalBottomSheet<PhotoSource>(
        context: context,
        showDragHandle: true,
        builder: (sheet) => SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              for (final (source, label) in _sources)
                ListTile(
                  key: Key('photo.source.${source.name}'),
                  minTileHeight: SfaSize.listRow,
                  leading: Icon(
                    source == PhotoSource.camera
                        ? Icons.photo_camera_outlined
                        : Icons.photo_library_outlined,
                  ),
                  title: Text(label),
                  onTap: () => Navigator.of(sheet).pop(source),
                ),
            ],
          ),
        ),
      ),
    };

const _sources = [
  (PhotoSource.camera, 'Camera'),
  (PhotoSource.gallery, 'Gallery'),
];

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
