import 'dart:async';

import 'package:flutter_bloc/flutter_bloc.dart';

import '../../data/db/database.dart';
import '../../data/orders.dart';
import 'order_send.dart';
import 'order_snapshot.dart';

sealed class OrderDraftEvent {
  const OrderDraftEvent();
}

/// The draft screen opened: the draft is created if there is none (spec §6.2).
final class DraftOpened extends OrderDraftEvent {
  const DraftOpened();
}

/// The catalog, the outlet data, the settings or the draft changed.
final class _DraftChanged extends OrderDraftEvent {
  const _DraftChanged();
}

/// «+ Products»: the catalog opens only for complete details (spec §6.3).
final class AddProductsTapped extends OrderDraftEvent {
  const AddProductsTapped();
}

/// A line swiped away (spec §10); «Undo» puts it back.
final class LineRemoved extends OrderDraftEvent {
  const LineRemoved(this.productId);

  final String productId;
}

final class LineRestored extends OrderDraftEvent {
  const LineRestored();
}

/// «Save» of «Quantity» for a line of the draft (spec §9.6).
final class DraftLinesSaved extends OrderDraftEvent {
  const DraftLinesSaved(this.changes);

  final List<LineChange> changes;
}

/// «Send» (RFC-7 «Состояния»): the order freezes and goes to the outbox; also «Send again» of a
/// rejected one.
final class SendTapped extends OrderDraftEvent {
  const SendTapped();
}

/// «Back to draft» of a queued order.
final class UnqueueTapped extends OrderDraftEvent {
  const UnqueueTapped();
}

/// «Delete draft», confirmed (spec §6.4).
final class DeleteConfirmed extends OrderDraftEvent {
  const DeleteConfirmed();
}

enum DraftStage {
  loading,

  /// The first sync of the catalog streams is not finished (spec R-DATA-2).
  catalogUnavailable,
  ready,

  /// The draft is gone: sent and accepted, or deleted elsewhere.
  gone,
}

class OrderDraftState {
  const OrderDraftState({
    this.stage = DraftStage.loading,
    this.snapshot = const OrderSnapshot(),
    this.removed,
    this.hidden = const {},
    this.pricesChanged = 0,
    this.notFilled = 0,
    this.toCatalog = 0,
    this.toDetails = 0,
    this.lineRemoved = 0,
    this.saveFailed = 0,
    this.queued = 0,
    this.deleted = 0,
    this.sent = 0,
    this.sentNumber,
  });

  final DraftStage stage;
  final OrderSnapshot snapshot;

  /// The line swiped away last, for «Undo».
  final OrderDraftLineRow? removed;

  /// Lines swiped away whose removal is being stored: not shown meanwhile.
  final Set<String> hidden;

  /// Counters of one-off events: «Product prices have been updated» (spec R-DATA-3), «Order details
  /// are not filled in» (§6.3), the catalog and «Details» to open, a line removed, «Failed to save
  /// changes».
  final int pricesChanged;
  final int notFilled;
  final int toCatalog;
  final int toDetails;
  final int lineRemoved;
  final int saveFailed;

  /// «Send» queued the order: «The order is saved and will be sent automatically» (spec §19).
  final int queued;

  /// The draft was deleted: the screen closes with «Order draft deleted».
  final int deleted;

  /// The server accepted the order while the screen was open: it closes with «Order sent (No.
  /// N)» (spec §12.2).
  final int sent;
  final int? sentNumber;

  DraftView? get view => snapshot.view;

  /// The lines of [group], in the order of adding.
  List<DraftLine> linesOf(StockGroup group) => [
    for (final l in view?.lines ?? const <DraftLine>[])
      if (l.group == group && !hidden.contains(l.productId)) l,
  ];

  OrderDraftState copyWith({
    DraftStage? stage,
    OrderSnapshot? snapshot,
    OrderDraftLineRow? removed,
    bool clearRemoved = false,
    Set<String>? hidden,
    int? pricesChanged,
    int? notFilled,
    int? toCatalog,
    int? toDetails,
    int? lineRemoved,
    int? saveFailed,
    int? queued,
    int? deleted,
    int? sent,
    int? sentNumber,
  }) => OrderDraftState(
    stage: stage ?? this.stage,
    snapshot: snapshot ?? this.snapshot,
    removed: clearRemoved ? null : removed ?? this.removed,
    hidden: hidden ?? this.hidden,
    pricesChanged: pricesChanged ?? this.pricesChanged,
    notFilled: notFilled ?? this.notFilled,
    toCatalog: toCatalog ?? this.toCatalog,
    toDetails: toDetails ?? this.toDetails,
    lineRemoved: lineRemoved ?? this.lineRemoved,
    saveFailed: saveFailed ?? this.saveFailed,
    queued: queued ?? this.queued,
    deleted: deleted ?? this.deleted,
    sent: sent ?? this.sent,
    sentNumber: sentNumber ?? this.sentNumber,
  );
}

/// The draft screen of an outlet (spec §10, RFC-4 «Заказы» «Черновик»): lines grouped by stock,
/// totals through `sfa_config`, «Product prices have been updated» when the catalog changed under
/// the lines (spec R-DATA-3).
class OrderDraftBloc extends Bloc<OrderDraftEvent, OrderDraftState> {
  OrderDraftBloc({
    required this._orders,
    required this._outlet,
    required this.userId,
    required this.projectId,
    required this.outletId,
    required this._newId,
    DateTime Function()? clock,
    this.visitId,
  }) : _clock = clock ?? DateTime.now,
       super(const OrderDraftState()) {
    on<DraftOpened>(_opened);
    // One reload at a time, so the price check of one does not race another.
    on<_DraftChanged>((_, emit) {
      final next = _reloads.then((_) => emit.isDone ? null : _reload(emit));
      _reloads = next.catchError((Object _) {});
      return next;
    });
    on<AddProductsTapped>((_, emit) {
      final ready =
          state.stage == DraftStage.ready &&
          state.snapshot.complete &&
          !state.snapshot.queued;
      emit(
        ready
            ? state.copyWith(toCatalog: state.toCatalog + 1)
            : state.copyWith(notFilled: state.notFilled + 1),
      );
    });
    on<LineRemoved>(_removed);
    on<LineRestored>(_restored);
    on<SendTapped>(_send);
    on<UnqueueTapped>((_, emit) async {
      try {
        await _orders.unqueue(userId, outletId);
      } on Object {
        emit(state.copyWith(saveFailed: state.saveFailed + 1));
      }
    });
    on<DeleteConfirmed>((_, emit) async {
      try {
        if (await _orders.deleteDraft(userId, outletId)) {
          _deletedHere = true;
          emit(state.copyWith(deleted: state.deleted + 1));
        }
      } on Object {
        emit(state.copyWith(saveFailed: state.saveFailed + 1));
      }
    });
    on<DraftLinesSaved>((e, emit) async {
      try {
        await _orders.saveLines(userId, outletId, e.changes);
      } on Object {
        emit(state.copyWith(saveFailed: state.saveFailed + 1));
      }
    });
  }

  final OrderData _orders;
  final Future<OutletRow?> Function(String id) _outlet;
  final String userId;
  final String projectId;
  final String outletId;
  final String Function() _newId;
  final DateTime Function() _clock;

  /// The visit in progress the draft is opened from (ADR-0137 p. 4).
  final String? visitId;

  StreamSubscription<void>? _sources;

  /// The UUID the draft had when last read: an accepted order is found by it.
  String? _lastId;
  bool _deletedHere = false;
  Future<void> _reloads = Future.value();
  bool _first = true;

  Future<void> _opened(DraftOpened _, Emitter<OrderDraftState> emit) async {
    try {
      await _orders.openDraft(
        userId: userId,
        projectId: projectId,
        outletId: outletId,
        newId: _newId,
        visitId: visitId,
      );
    } on Object {
      emit(state.copyWith(saveFailed: state.saveFailed + 1));
    }
    await _reload(emit);
    await _sources?.cancel();
    _sources = _orders.watchDraftSources().skip(1).listen((_) {
      if (!isClosed) add(const _DraftChanged());
    });
  }

  Future<void> _reload(Emitter<OrderDraftState> emit) async {
    final snapshot = await OrderSnapshot.load(
      _orders,
      _outlet,
      userId: userId,
      projectId: projectId,
      outletId: outletId,
      now: _clock(),
    );
    // Gone stays gone: the screen is closing.
    if (state.stage == DraftStage.gone) return;
    if (snapshot.view == null && _lastId != null) {
      // The draft went: the server accepted it (spec §12.2), or it was deleted.
      final number = _deletedHere
          ? null
          : await _orders.acceptedNumber(_lastId!);
      _lastId = null;
      emit(
        state.copyWith(
          stage: DraftStage.gone,
          snapshot: snapshot,
          sent: number == null ? null : state.sent + 1,
          sentNumber: number,
        ),
      );
      return;
    }
    _lastId = snapshot.draft?.id ?? _lastId;
    final stage = snapshot.catalogReady
        ? DraftStage.ready
        : DraftStage.catalogUnavailable;
    var changed = false;
    // A queued order is frozen (RFC-7): its prices are looked at again once it is a draft.
    if (stage == DraftStage.ready && !snapshot.queued) {
      try {
        changed = await _orders.takePriceChange(userId, outletId);
      } on Object {
        // The check comes again with the next change.
      }
    }
    // A new or incomplete draft opens on its details (RFC-4 «Реквизиты»: «To products» below).
    final details = _first && stage == DraftStage.ready && !snapshot.complete;
    if (stage == DraftStage.ready) _first = false;
    emit(
      state.copyWith(
        stage: stage,
        snapshot: snapshot,
        // A removed line stays hidden until the read no longer has it.
        hidden: {
          for (final id in state.hidden)
            if (snapshot.line(id) != null) id,
        },
        pricesChanged: changed ? state.pricesChanged + 1 : null,
        toDetails: details ? state.toDetails + 1 : null,
      ),
    );
  }

  /// Freezes what the worker sees and queues it (RFC-7 «Отправить»): the check «can be sent» is
  /// done now (spec §6.3); the queued order the server checks itself.
  Future<void> _send(SendTapped _, Emitter<OrderDraftState> emit) async {
    final snapshot = state.snapshot;
    final view = snapshot.view;
    if (state.stage != DraftStage.ready || view == null || !snapshot.sendable) {
      return;
    }
    try {
      final draft = view.draft;
      final visitId = draft.visitId;
      final visit = visitId == null ? null : await _orders.visit(visitId);
      final body = orderUploadBody(
        snapshot,
        now: _clock(),
        visitId: visitTakesOrder(visit, snapshot.settings, snapshot.today)
            ? visitId
            : null,
      );
      final queued = await _orders.queue(
        seen: draft,
        seenLines: [for (final l in view.lines) l.line],
        body: body,
        newId: _newId,
      );
      // Not queued: the draft changed meanwhile, the next read shows it as it is.
      if (queued) emit(state.copyWith(queued: state.queued + 1));
    } on Object {
      emit(state.copyWith(saveFailed: state.saveFailed + 1));
    }
  }

  Future<void> _removed(LineRemoved e, Emitter<OrderDraftState> emit) async {
    final line = state.snapshot.line(e.productId)?.line;
    if (line == null) return;
    emit(state.copyWith(hidden: {...state.hidden, e.productId}));
    try {
      await _orders.removeLine(userId, outletId, e.productId);
    } on Object {
      emit(
        state.copyWith(
          hidden: {...state.hidden}..remove(e.productId),
          saveFailed: state.saveFailed + 1,
        ),
      );
      return;
    }
    emit(state.copyWith(removed: line, lineRemoved: state.lineRemoved + 1));
  }

  Future<void> _restored(LineRestored _, Emitter<OrderDraftState> emit) async {
    final line = state.removed;
    if (line == null) return;
    emit(
      state.copyWith(
        clearRemoved: true,
        hidden: {...state.hidden}..remove(line.productId),
      ),
    );
    try {
      await _orders.restoreLine(line);
    } on Object {
      emit(state.copyWith(saveFailed: state.saveFailed + 1));
    }
  }

  @override
  Future<void> close() async {
    await _sources?.cancel();
    return super.close();
  }
}
