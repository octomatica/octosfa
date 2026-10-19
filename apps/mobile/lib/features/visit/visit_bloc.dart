import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../../app/field_work.dart';
import '../../data/db/database.dart';
import '../../data/field_data.dart';
import '../../data/visits.dart';
import '../../location/geolocation.dart';
import '../../photos/gallery.dart';
import 'visit_context.dart';

sealed class VisitEvent {
  const VisitEvent();
}

/// Opens the visit: loads it and follows its changes, the sync's included (RFC-4 principle 2).
final class VisitOpened extends VisitEvent {
  const VisitOpened();
}

final class _ContentChanged extends VisitEvent {
  const _ContentChanged(this.content);

  final VisitContent? content;
}

final class AnswerChanged extends VisitEvent {
  const AnswerChanged(this.questionKey, this.value);

  final String questionKey;

  /// JSON value of the answer.
  final Object? value;
}

/// A shot the worker kept with «Done», or a picture picked from the gallery: processed and added
/// to the question.
final class PhotoTaken extends VisitEvent {
  const PhotoTaken(
    this.questionKey,
    this.shotPath, {
    this.source = PhotoSource.camera,
  });

  final String questionKey;
  final String shotPath;
  final PhotoSource source;
}

final class PhotoRemoved extends VisitEvent {
  const PhotoRemoved(this.photoId);

  final String photoId;
}

/// «Finish visit»: the check of the whole visit (RFC-4 «Завершение»).
final class FinishRequested extends VisitEvent {
  const FinishRequested();
}

/// The worker confirmed finishing a visit without gaps.
final class FinishConfirmed extends VisitEvent {
  const FinishConfirmed();
}

/// The worker closed the confirmation without finishing.
final class FinishCancelled extends VisitEvent {
  const FinishCancelled();
}

/// A question or block the finish check found unanswered or wrong.
class Gap extends Equatable {
  const Gap({required this.block, required this.code, this.question});

  final Block block;

  /// Null when the block itself is required and not started.
  final Question? question;
  final AnswerErrorCode code;

  @override
  List<Object?> get props => [block.key, question?.key, code];
}

enum VisitStage {
  loading,

  /// The visit or its config is not on the device.
  missing,
  open,

  /// The check passed: the screen asks to confirm.
  confirming,

  /// Taking the finish coordinates and closing the visit.
  finishing,

  /// In the outbox; the screen closes.
  finished,
}

class VisitState extends Equatable {
  const VisitState({
    this.stage = VisitStage.loading,
    this.content,
    this.template,
    this.currency = '',
    this.context = const AnswerContext(),
    this.visibility = const {},
    this.errors = const [],
    this.gaps,
    this.checks = 0,
    this.processing = const {},
    this.photoFailed = 0,
    this.finishFailed = 0,
  });

  final VisitStage stage;
  final VisitContent? content;
  final Template? template;

  /// Currency of `money` questions, one per project (RFC-2).
  final String currency;

  /// Outlet attributes and visit date for conditions and the validator.
  final AnswerContext context;

  /// Visibility of blocks and questions by `visibilityKey`, after every answer (RFC-2 «Язык
  /// условий»).
  final Map<String, bool> visibility;

  /// What the validator finds in the answers now; the screens show the wrong values at once and
  /// the missing ones after a finish check ([gaps]).
  final List<AnswerError> errors;

  /// Gaps of the last finish check; null before the first one. Kept up to date while the worker
  /// fills them in.
  final List<Gap>? gaps;

  /// Grows each time a finish check finds gaps: the screen lists them then, not on every change.
  final int checks;

  /// Shots being processed, by question key.
  final Map<String, int> processing;

  /// Grows each time a shot could not be saved; the screen says so.
  final int photoFailed;

  /// Grows each time the visit could not be closed; it stays open.
  final int finishFailed;

  bool get isProcessing => processing.values.any((n) => n > 0);

  VisitState copyWith({
    VisitStage? stage,
    VisitContent? content,
    Template? template,
    String? currency,
    AnswerContext? context,
    Map<String, bool>? visibility,
    List<AnswerError>? errors,
    List<Gap>? Function()? gaps,
    int? checks,
    Map<String, int>? processing,
    int? photoFailed,
    int? finishFailed,
  }) => VisitState(
    stage: stage ?? this.stage,
    content: content ?? this.content,
    template: template ?? this.template,
    currency: currency ?? this.currency,
    context: context ?? this.context,
    visibility: visibility ?? this.visibility,
    errors: errors ?? this.errors,
    gaps: gaps == null ? this.gaps : gaps(),
    checks: checks ?? this.checks,
    processing: processing ?? this.processing,
    photoFailed: photoFailed ?? this.photoFailed,
    finishFailed: finishFailed ?? this.finishFailed,
  );

  @override
  List<Object?> get props => [
    stage,
    content,
    template,
    currency,
    visibility,
    errors,
    gaps,
    checks,
    processing,
    photoFailed,
    finishFailed,
  ];
}

/// One visit on the device (RFC-4 «Экран визита»): every answer and photo is written to the local
/// database at once, and the state follows the database, so a killed app reopens the visit as it
/// was (S1-8). Finishing runs the validator of `sfa_config`, the server's algorithm (S1-7).
class VisitBloc extends Bloc<VisitEvent, VisitState> {
  VisitBloc(this._work, this.visitId, {this.onCompleted})
    : super(const VisitState()) {
    on<VisitOpened>(_onOpened);
    on<_ContentChanged>(_onContent);
    on<AnswerChanged>(_onAnswer);
    on<PhotoTaken>(_onPhoto);
    on<PhotoRemoved>(_onPhotoRemoved);
    on<FinishRequested>(_onFinishRequested);
    on<FinishConfirmed>(_onFinishConfirmed);
    on<FinishCancelled>(
      (_, emit) => emit(state.copyWith(stage: VisitStage.open)),
    );
  }

  final FieldWork _work;
  final String visitId;

  /// The visit went to the outbox: send it now (RFC-1).
  final Future<void> Function()? onCompleted;

  StreamSubscription<VisitContent?>? _content;

  /// How long a processed photo waits for its own position.
  static const photoFixWait = Duration(seconds: 2);

  Future<void> _onOpened(VisitOpened event, Emitter<VisitState> emit) async {
    await _content?.cancel();
    _content = _work.data
        .watchVisit(visitId)
        .listen((c) => add(_ContentChanged(c)));
  }

  Future<void> _onContent(
    _ContentChanged event,
    Emitter<VisitState> emit,
  ) async {
    final content = event.content;
    if (content == null) {
      emit(const VisitState(stage: VisitStage.missing));
      return;
    }
    var template = state.template;
    var currency = state.currency;
    if (template == null) {
      final config = await _work.data.config(
        content.visit.projectId,
        content.visit.configVersion,
      );
      currency = config?.currency ?? '';
      template = config?.templates
          .where((t) => t.key == content.visit.templateKey)
          .firstOrNull;
      if (template == null) {
        emit(const VisitState(stage: VisitStage.missing));
        return;
      }
    }
    final stage = switch (content.visit.status) {
      VisitStatus.draft =>
        state.stage == VisitStage.loading || state.stage == VisitStage.missing
            ? VisitStage.open
            : state.stage,
      _ => VisitStage.finished,
    };
    final context = answerContextOf(template, content);
    final answers = answersOf(content);
    final errors = validateAnswers(template, answers, context);
    emit(
      state.copyWith(
        stage: stage,
        content: content,
        template: template,
        currency: currency,
        context: context,
        visibility: computeVisibility(
          template,
          outlet: context.outlet,
          snapshots: context.snapshots,
          answers: answers,
        ),
        errors: errors,
        gaps: state.gaps == null ? null : () => gapsOf(template!, errors),
      ),
    );
  }

  bool get _editable =>
      state.stage == VisitStage.open || state.stage == VisitStage.confirming;

  Future<void> _onAnswer(AnswerChanged event, Emitter<VisitState> emit) async {
    if (!_editable) return;
    await _work.visits.saveAnswer(visitId, event.questionKey, event.value);
  }

  Future<void> _onPhoto(PhotoTaken event, Emitter<VisitState> emit) async {
    final key = event.questionKey;
    _count(emit, key, 1);
    final id = _work.newId();
    final path = _work.photoPath(id);
    try {
      final now = _work.clock();
      final camera = event.source == PhotoSource.camera;
      // The position is taken next to the processing: the EXIF one is removed, and RFC-1 keeps
      // the coordinates in the photo's metadata. A gallery picture was taken elsewhere: it keeps
      // its EXIF time and no position (RFC-4 «Фото»).
      final located = camera ? _work.location.current() : null;
      final exifTime = await _work.processPhoto(event.shotPath, path);
      await _work.visits.attachPhoto(
        id: id,
        visitId: visitId,
        questionKey: key,
        filePath: path,
        takenAt: camera ? now : exifTime ?? now,
        source: event.source,
        location: located == null ? null : await _photoPoint(located),
      );
    } on Object catch (error, stack) {
      _work.onError?.call(error, stack);
      deleteFiles([event.shotPath, path, '$path.part']);
      emit(state.copyWith(photoFailed: state.photoFailed + 1));
    } finally {
      _count(emit, key, -1);
    }
  }

  /// The photo's own fix if it comes within [photoFixWait] after processing, else none: like the
  /// start of a visit (S1-6), a photo without a fix has no coordinates rather than borrowed ones.
  Future<GeoPoint?> _photoPoint(Future<LocationResult> located) async {
    final result = await located.timeout(
      photoFixWait,
      onTimeout: () => const LocationUnavailable(LocationFailure.timeout),
    );
    return result is LocationFix ? result.point : null;
  }

  void _count(Emitter<VisitState> emit, String key, int delta) {
    final processing = {...state.processing};
    processing[key] = (processing[key] ?? 0) + delta;
    emit(state.copyWith(processing: processing));
  }

  Future<void> _onPhotoRemoved(
    PhotoRemoved event,
    Emitter<VisitState> emit,
  ) async {
    if (!_editable) return;
    final file = await _work.visits.detachPhoto(visitId, event.photoId);
    if (file != null) deleteFiles([file]);
  }

  void _onFinishRequested(FinishRequested event, Emitter<VisitState> emit) {
    final content = state.content;
    final template = state.template;
    if (content == null || template == null || state.stage != VisitStage.open) {
      return;
    }
    final gaps = gapsOf(template, state.errors);
    emit(
      state.copyWith(
        gaps: () => gaps,
        checks: gaps.isEmpty ? null : state.checks + 1,
        stage: gaps.isEmpty ? VisitStage.confirming : VisitStage.open,
      ),
    );
  }

  Future<void> _onFinishConfirmed(
    FinishConfirmed event,
    Emitter<VisitState> emit,
  ) async {
    if (state.stage != VisitStage.confirming) return;
    final content = state.content!;
    final answers = answersOf(content);
    final kept = {
      for (final a in withoutHidden(state.template!, answers, state.context))
        a.key,
    };
    final hidden = {
      for (final a in answers)
        if (!kept.contains(a.key)) a.key,
    };
    emit(state.copyWith(stage: VisitStage.finishing));
    final finishedAt = _work.clock();
    final location = await _work.location.current();
    try {
      final dropped = await _work.visits.complete(
        visitId,
        finishedAt: finishedAt,
        finish: location is LocationFix ? location.point : null,
        hidden: hidden,
      );
      deleteFiles(dropped);
    } on Object catch (error, stack) {
      _work.onError?.call(error, stack);
      emit(
        state.copyWith(
          stage: VisitStage.open,
          finishFailed: state.finishFailed + 1,
        ),
      );
      return;
    }
    emit(state.copyWith(stage: VisitStage.finished));
    await onCompleted?.call();
  }

  @override
  Future<void> close() async {
    await _content?.cancel();
    return super.close();
  }
}

/// Answers of [content] as the validator and the server see them.
List<Answer> answersOf(VisitContent content) => [
  for (final MapEntry(:key, :value) in content.answers.entries)
    Answer(key: key, value: value),
];

/// [errors] of the validator of `sfa_config` with their block and question for the screen.
List<Gap> gapsOf(Template template, List<AnswerError> errors) {
  final gaps = <Gap>[];
  for (final e in errors) {
    for (final block in template.blocks) {
      if (block.key == e.key) {
        gaps.add(Gap(block: block, code: e.code));
        break;
      }
      final question = block.questions.where((q) => q.key == e.key).firstOrNull;
      if (question != null) {
        gaps.add(Gap(block: block, question: question, code: e.code));
        break;
      }
    }
  }
  return gaps;
}
