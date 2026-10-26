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
import '../../l10n/language.dart';
import '../../photos/gallery.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/bottom_action_bar.dart';
import '../../ui/widgets/date_fields.dart' show isoDay;
import '../../ui/widgets/keyboard_scope.dart';
import '../../ui/widgets/photo_slot.dart';
import '../../ui/widgets/test_id.dart';
import 'answer_errors.dart';
import 'answer_field.dart';
import 'camera_screen.dart';
import 'product_block_screen.dart';
import 'visit_bloc.dart';

/// Opens block [index] of the visit in [context]'s [VisitBloc]; a per_product block opens on
/// its rows with gaps when [gapsOnly] is set.
Future<void> openBlock(
  BuildContext context,
  FieldWork work,
  int index, {
  bool gapsOnly = false,
}) => Navigator.of(
  context,
).push(blockRoute(context.read<VisitBloc>(), work, index, gapsOnly: gapsOnly));

/// The screen of block [index]: [ProductBlockScreen] for a per_product block, else
/// [BlockScreen].
Route<void> blockRoute(
  VisitBloc bloc,
  FieldWork work,
  int index, {
  bool gapsOnly = false,
}) => MaterialPageRoute<void>(
  builder: (_) => BlocProvider.value(
    value: bloc,
    child: bloc.state.template?.blocks[index].repeat is RepeatPerProduct
        ? ProductBlockScreen(work: work, index: index, gapsOnly: gapsOnly)
        : BlockScreen(work: work, index: index),
  ),
);

/// The answer errors [state] shows at a question (for SKU [product] in a per_product block), by
/// question key: a wrong value at once, what is not filled in yet (no answer, too few photos or
/// options) after a finish check lists it (RFC-4 «Завершение»).
Map<String, AnswerErrorCode> shownErrors(VisitState state, {String? product}) {
  final listed = {
    for (final g in state.gaps ?? <Gap>[])
      if (g.question != null && g.product == product) g.question!.key,
  };
  final errors = <String, AnswerErrorCode>{};
  for (final e in state.errors) {
    if (e.product != product) continue;
    final unfinished =
        e.code == AnswerErrorCode.required || e.code == AnswerErrorCode.tooFew;
    if (!unfinished || listed.contains(e.key)) {
      errors.putIfAbsent(e.key, () => e.code);
    }
  }
  return errors;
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
      final next = nextVisibleBlock(template, visible, index);
      final errors = shownErrors(state);
      final date = state.context.date ?? isoDay(work.clock());
      final Widget body;
      if (visible[block.key] == false) {
        body = BlockNotice(
          key: const Key('block.hidden'),
          text: context.l10n.blockNotApplicable,
        );
      } else {
        body = ListView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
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
                            final code => errorText(
                              q,
                              code,
                              context.l10n,
                              visitDate: date,
                            ),
                          },
                          child: q is PhotoQuestion
                              ? PhotoAnswer(
                                  work: work,
                                  question: q,
                                  photos: content.photos[q.key] ?? const [],
                                  processing: state.processing[q.key] ?? 0,
                                  readOnly: !state.isEditable,
                                )
                              // A finished visit is read, not changed (RFC-4 «Завершение»).
                              : IgnorePointer(
                                  ignoring: !state.isEditable,
                                  child: answerField(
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
              ),
          ],
        );
      }
      return KeyboardScope(
        child: Scaffold(
          appBar: AppBar(title: Text(block.title)),
          body: body,
          bottomNavigationBar: BottomActionBar(
            child: NextBlockButton(work: work, next: next),
          ),
        ),
      );
    },
  );
}

/// «Next block» at the bottom of a block: the next block the conditions show, or back to the
/// visit after the last one.
class NextBlockButton extends StatelessWidget {
  const NextBlockButton({super.key, required this.work, required this.next});

  final FieldWork work;

  /// Index of the next visible block; null after the last one.
  final int? next;

  @override
  Widget build(BuildContext context) => FilledButton.tonal(
    key: const Key('block.next'),
    onPressed: () {
      final navigator = Navigator.of(context);
      final next = this.next;
      if (next == null) {
        navigator.pop();
      } else {
        navigator.pushReplacement(
          blockRoute(context.read<VisitBloc>(), work, next),
        );
      }
    },
    child: Text(next == null ? context.l10n.blockBack : context.l10n.blockNext),
  );
}

/// Index of the block after [index] that the conditions show; null after the last one.
int? nextVisibleBlock(
  Template template,
  Map<String, bool> visible,
  int index,
) => [
  for (var i = index + 1; i < template.blocks.length; i++)
    if (visible[template.blocks[i].key] != false) i,
].firstOrNull;

/// A line of text in place of a block's questions.
class BlockNotice extends StatelessWidget {
  const BlockNotice({super.key, required this.text});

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
    return TestId(
      'question.${question.key}',
      child: Card(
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
              if (question.required)
                Text(context.l10n.questionRequired, style: text.bodyMedium),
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
      ),
    );
  }
}

/// Photo slots of a question (for SKU [product] in a per_product block): the photos taken, the
/// ones being saved, and an empty slot while the limit of the config is not reached (RFC-4
/// «Фото»). [readOnly]: the photos open without «Delete» and no slot is empty.
class PhotoAnswer extends StatelessWidget {
  const PhotoAnswer({
    super.key,
    required this.work,
    required this.question,
    required this.photos,
    required this.processing,
    this.product,
    this.readOnly = false,
  });

  final FieldWork work;
  final PhotoQuestion question;
  final String? product;
  final List<PhotoRow> photos;
  final int processing;
  final bool readOnly;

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
            if (!readOnly && (left == null || left > 0))
              TestId(
                'photo.add.${visibilityKey(question.key, product)}',
                child: EmptyPhotoSlot(
                  key: Key('photo.add.${visibilityKey(question.key, product)}'),
                  onTap: () => _add(context, left),
                ),
              ),
          ],
        ),
        if (min != null || max != null) ...[
          const SizedBox(height: SfaSpacing.s),
          Text(switch ((min, max)) {
            (final min?, final max?) => context.l10n.photoLimitMinMax(min, max),
            (final min?, null) => context.l10n.photoLimitMin(min),
            (null, final max?) => context.l10n.photoLimitMax(max),
            (null, null) => '',
          }, style: Theme.of(context).textTheme.bodyMedium),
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
    final l10n = context.l10n;
    try {
      final path = await work.gallery.pick();
      if (path != null) {
        bloc.add(
          PhotoTaken(
            question.key,
            path,
            source: PhotoSource.gallery,
            product: product,
          ),
        );
      }
    } on Object catch (error, stack) {
      work.onError?.call(error, stack);
      messenger
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(l10n.galleryFailed)));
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
          onDone: (shot) =>
              bloc.add(PhotoTaken(question.key, shot, product: product)),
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
          onDelete: readOnly ? null : () => bloc.add(PhotoRemoved(photo.id)),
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
            for (final (source, label) in _sources(context))
              TestId(
                'photo.source.${source.name}',
                child: CupertinoActionSheetAction(
                  key: Key('photo.source.${source.name}'),
                  onPressed: () => Navigator.of(sheet).pop(source),
                  child: Text(label),
                ),
              ),
          ],
          cancelButton: CupertinoActionSheetAction(
            onPressed: () => Navigator.of(sheet).pop(),
            child: Text(context.l10n.cancel),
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
              for (final (source, label) in _sources(context))
                TestId(
                  'photo.source.${source.name}',
                  child: ListTile(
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
                ),
            ],
          ),
        ),
      ),
    };

List<(PhotoSource, String)> _sources(BuildContext context) => [
  (PhotoSource.camera, context.l10n.photoSourceCamera),
  (PhotoSource.gallery, context.l10n.photoSourceGallery),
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
      appBar: AppBar(title: Text(context.l10n.photoTitle)),
      body: Center(
        child: file.existsSync()
            ? InteractiveViewer(child: Image.file(file))
            : Text(context.l10n.photoGone),
      ),
      bottomNavigationBar: delete == null
          ? null
          : BottomActionBar(
              child: OutlinedButton.icon(
                key: const Key('photo.delete'),
                icon: const Icon(Icons.delete_outline),
                label: Text(context.l10n.photoDelete),
                onPressed: () {
                  delete();
                  Navigator.of(context).pop();
                },
              ),
            ),
    );
  }
}
