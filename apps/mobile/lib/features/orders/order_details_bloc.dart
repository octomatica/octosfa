import 'dart:async';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:sfa_config/sfa_config.dart'
    show
        ContractNotice,
        DeliveryDateIssue,
        OrderContract,
        OrderHeader,
        applyContractRules,
        checkDeliveryDate,
        deliveryWindow,
        parseDiscount;

import '../../api/generated/models/sync_contract.dart';
import '../../api/generated/models/sync_promo.dart';
import '../../data/db/database.dart';
import '../../data/orders.dart';
import '../../ui/widgets/date_fields.dart' show isoDay;
import '../visit/visit_context.dart' show localDate;

sealed class OrderDetailsEvent {
  const OrderDetailsEvent();
}

/// «Details» opened: the draft is created if there is none, empty fields are prefilled (spec
/// §6.2, §7.1) and the contract rules applied (§7.3).
final class DetailsOpened extends OrderDetailsEvent {
  const DetailsOpened();
}

/// The settings, the catalog, the outlet data or the draft changed: the rules again (spec §7.2).
final class _SourcesChanged extends OrderDetailsEvent {
  const _SourcesChanged();
}

final class ContractPicked extends OrderDetailsEvent {
  const ContractPicked(this.contractId);

  final String contractId;
}

final class WarehousePicked extends OrderDetailsEvent {
  const WarehousePicked(this.warehouseId);

  final String warehouseId;
}

final class PriceListPicked extends OrderDetailsEvent {
  const PriceListPicked(this.priceListId);

  final String priceListId;
}

/// `YYYY-MM-DD`.
final class DeliveryDatePicked extends OrderDetailsEvent {
  const DeliveryDatePicked(this.date);

  final String date;
}

final class DeliveryMethodPicked extends OrderDetailsEvent {
  const DeliveryMethodPicked(this.method);

  final DeliveryMethod method;
}

/// The text of the order discount as typed (spec §11.3).
final class DiscountTyped extends OrderDetailsEvent {
  const DiscountTyped(this.text);

  final String text;
}

/// A promotion of the outlet, or null — none.
final class PromoPicked extends OrderDetailsEvent {
  const PromoPicked(this.promoId);

  final String? promoId;
}

final class PromoParticipationSet extends OrderDetailsEvent {
  const PromoParticipationSet(this.participates);

  final bool participates;
}

final class CommentTyped extends OrderDetailsEvent {
  const CommentTyped(this.text);

  final String text;
}

/// «To products»: the catalog opens only for complete details (spec §6.3).
final class ToProductsTapped extends OrderDetailsEvent {
  const ToProductsTapped();
}

enum DetailsStage {
  loading,

  /// The first sync of the catalog streams is not finished (spec R-DATA-2).
  catalogUnavailable,

  /// The first sync of the outlet data is not finished (spec R-STORE-1).
  outletUnavailable,
  ready,
}

class OrderDetailsState {
  const OrderDetailsState({
    this.stage = DetailsStage.loading,
    this.settings = OrderSettings.off,
    this.draft,
    this.outlet,
    this.data = const OutletOrderInfo(),
    this.catalog = const OrderCatalog(),
    this.today = '',
    this.lines = 0,
    this.discountInvalid = false,
    this.contractGone = 0,
    this.saveFailed = 0,
    this.notFilled = 0,
    this.toProducts = 0,
  });

  final DetailsStage stage;
  final OrderSettings settings;
  final OrderDraftRow? draft;
  final OutletRow? outlet;
  final OutletOrderInfo data;
  final OrderCatalog catalog;

  /// `YYYY-MM-DD` in the zone of the project (ADR-0127 p. 6).
  final String today;

  /// Lines of the draft.
  final int lines;

  /// The discount typed last is not a valid one: it is not stored (spec §11.3).
  final bool discountInvalid;

  /// Counters of one-off messages: «The selected contract is no longer available» (spec §7.3),
  /// «Failed to save changes» (§7), «Order details are not filled in» (§6.3), the catalog to open.
  final int contractGone;
  final int saveFailed;
  final int notFilled;
  final int toProducts;

  /// The outlet has no active contract: no order can be made (spec §7.3).
  bool get noContracts =>
      stage == DetailsStage.ready && data.activeContracts.isEmpty;

  /// Every field can be changed: the data is there and the outlet has a contract.
  bool get editable => stage == DetailsStage.ready && !noContracts;

  /// The fields that do not need the outlet data can be changed: also while it is not on the
  /// phone, when only the contract, the delivery date and the promotion cannot (spec R-STORE-1).
  bool get freeEditable =>
      draft != null && (editable || stage == DetailsStage.outletUnavailable);

  SyncContract? get contract =>
      data.activeContracts.where((c) => c.id == draft?.contractId).firstOrNull;

  PriceListRow? get priceList =>
      catalog.priceLists.where((p) => p.id == draft?.priceListId).firstOrNull;

  WarehouseRow? get warehouse =>
      catalog.warehouses.where((w) => w.id == draft?.warehouseId).firstOrNull;

  ({String earliest, String latest}) get window => deliveryWindow(today);

  /// The stored delivery date is now in the past or became a closed day of the outlet: «Details»
  /// highlights it (spec §6.3), the draft cannot be sent.
  DeliveryDateIssue? get dateIssue {
    final date = draft?.deliveryDate;
    if (date == null) return null;
    return switch (checkDeliveryDate(date, today, data.closedDays)) {
      final issue? &&
          (DeliveryDateIssue.notFuture || DeliveryDateIssue.closed) =>
        issue,
      _ => null,
    };
  }

  /// Promotions to choose from (spec §7: those running today).
  List<SyncPromo> get promos => data.promosOn(today);

  /// Complete details (spec §6.3).
  bool get complete =>
      draft != null &&
      stage == DetailsStage.ready &&
      detailsComplete(draft!, settings);

  /// The draft can be sent (spec §6.3); «Send» comes with the draft screen (task O.14).
  bool get sendable =>
      draft != null &&
      stage == DetailsStage.ready &&
      draftSendable(
        draft!,
        settings,
        today: today,
        closedDays: data.closedDays,
        lines: lines,
      );

  OrderDetailsState copyWith({
    DetailsStage? stage,
    OrderSettings? settings,
    OrderDraftRow? draft,
    OutletRow? outlet,
    OutletOrderInfo? data,
    OrderCatalog? catalog,
    String? today,
    int? lines,
    bool? discountInvalid,
    int? contractGone,
    int? saveFailed,
    int? notFilled,
    int? toProducts,
  }) => OrderDetailsState(
    stage: stage ?? this.stage,
    settings: settings ?? this.settings,
    draft: draft ?? this.draft,
    outlet: outlet ?? this.outlet,
    data: data ?? this.data,
    catalog: catalog ?? this.catalog,
    today: today ?? this.today,
    lines: lines ?? this.lines,
    discountInvalid: discountInvalid ?? this.discountInvalid,
    contractGone: contractGone ?? this.contractGone,
    saveFailed: saveFailed ?? this.saveFailed,
    notFilled: notFilled ?? this.notFilled,
    toProducts: toProducts ?? this.toProducts,
  );
}

/// «Details» of the order draft of an outlet (spec §7, RFC-4 «Заказы» «Реквизиты»). Every change
/// is stored at once; a failed write keeps the stored value and says so.
class OrderDetailsBloc extends Bloc<OrderDetailsEvent, OrderDetailsState> {
  OrderDetailsBloc({
    required this._orders,
    required this._outlet,
    required this.userId,
    required this.projectId,
    required this.outletId,
    required this._newId,
    DateTime Function()? clock,
    this.visitId,
  }) : _clock = clock ?? DateTime.now,
       super(const OrderDetailsState()) {
    on<DetailsOpened>(_opened);
    // One reload at a time: two reading the same draft would both apply the rules, and the
    // later would undo what the earlier stored (the prefill of spec §7.1 among it).
    on<_SourcesChanged>((_, emit) {
      final next = _reloads.then((_) => emit.isDone ? null : _reload(emit));
      _reloads = next.catchError((Object _) {});
      return next;
    });
    on<ContractPicked>(_contractPicked);
    on<WarehousePicked>((e, emit) async {
      if (state.settings.allowWarehouseEdit) {
        await _saveFree(
          emit,
          OrderDraftsCompanion(warehouseId: Value(e.warehouseId)),
        );
      }
    });
    on<PriceListPicked>((e, emit) async {
      // Lines keep their own price lists (spec §7.5).
      if (state.settings.allowPriceListEdit) {
        await _saveFree(
          emit,
          OrderDraftsCompanion(priceListId: Value(e.priceListId)),
        );
      }
    });
    on<DeliveryDatePicked>(
      (e, emit) =>
          _save(emit, OrderDraftsCompanion(deliveryDate: Value(e.date))),
    );
    on<DeliveryMethodPicked>(
      (e, emit) => _saveFree(
        emit,
        OrderDraftsCompanion(deliveryMethod: Value(e.method.name)),
      ),
    );
    on<DiscountTyped>(_discountTyped);
    on<PromoPicked>(
      (e, emit) => _save(emit, OrderDraftsCompanion(promoId: Value(e.promoId))),
    );
    on<PromoParticipationSet>(
      (e, emit) => _save(
        emit,
        OrderDraftsCompanion(promoParticipation: Value(e.participates)),
      ),
    );
    on<CommentTyped>((e, emit) {
      final text = trimComment(e.text);
      return _saveFree(emit, OrderDraftsCompanion(comment: Value(text)));
    });
    on<ToProductsTapped>((_, emit) {
      emit(
        state.complete
            ? state.copyWith(toProducts: state.toProducts + 1)
            : state.copyWith(notFilled: state.notFilled + 1),
      );
    });
  }

  final OrderData _orders;
  final Future<OutletRow?> Function(String id) _outlet;
  final String userId;
  final String projectId;
  final String outletId;
  final String Function() _newId;
  final DateTime Function() _clock;

  /// The visit in progress «Create order» was tapped in (ADR-0137 p. 4).
  final String? visitId;

  StreamSubscription<void>? _sources;

  Future<void> _opened(DetailsOpened _, Emitter<OrderDetailsState> emit) async {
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
    _sources = _orders.watchDetailsSources().skip(1).listen((_) {
      if (!isClosed) add(const _SourcesChanged());
    });
  }

  @override
  Future<void> close() async {
    await _sources?.cancel();
    return super.close();
  }

  String _today(OrderSettings settings) {
    final now = _clock();
    return settings.timezone.isEmpty
        ? isoDay(now.toLocal())
        : localDate(now, settings.timezone);
  }

  /// The empty fields were prefilled (spec §7.1): once, as soon as the data is on the phone — also
  /// when the screen was opened before the first sync of the order streams finished.
  bool _prefilled = false;

  /// The reload running, if any.
  Future<void> _reloads = Future.value();

  /// Reads everything again; with the data on the phone, prefills (the first time) and applies the
  /// contract rules, storing what they change (spec §7.1–§7.3).
  Future<void> _reload(Emitter<OrderDetailsState> emit) async {
    final settings = await _orders.settings();
    final outlet = await _outlet(outletId);
    var draft = await _orders.draft(userId, outletId);
    final catalog = await _orders.catalog();
    final data = await _orders.outletData(outletId);
    final lines = draft == null
        ? 0
        : (await _orders.lines(userId, outletId)).length;
    final stage = !await _orders.catalogReady()
        ? DetailsStage.catalogUnavailable
        : !await _orders.outletDataReady()
        ? DetailsStage.outletUnavailable
        : DetailsStage.ready;
    var gone = state.contractGone;
    if (draft != null && stage == DetailsStage.ready) {
      final prefill = !_prefilled;
      _prefilled = true;
      final changes = _rules(draft, settings, data, catalog, prefill: prefill);
      if (changes != null) {
        if (changes.$2 == ContractNotice.contractGone) gone++;
        try {
          await _orders.updateDraft(userId, outletId, changes.$1);
          draft = await _orders.draft(userId, outletId) ?? draft;
        } on Object {
          emit(state.copyWith(saveFailed: state.saveFailed + 1));
        }
      }
    }
    emit(
      OrderDetailsState(
        stage: stage,
        settings: settings,
        draft: draft,
        outlet: outlet,
        data: data,
        catalog: catalog,
        today: _today(settings),
        lines: lines,
        discountInvalid: state.discountInvalid,
        contractGone: gone,
        saveFailed: state.saveFailed,
        notFilled: state.notFilled,
        toProducts: state.toProducts,
      ),
    );
  }

  /// What prefill and the contract rules change in [draft], with the notice of the rules; null —
  /// nothing.
  (OrderDraftsCompanion, ContractNotice?)? _rules(
    OrderDraftRow draft,
    OrderSettings settings,
    OutletOrderInfo data,
    OrderCatalog catalog, {
    required bool prefill,
  }) {
    final active = data.activeContracts;
    var contract = draft.contractId;
    var priceList = draft.priceListId;
    var warehouse = draft.warehouseId;
    var method = draft.deliveryMethod;
    if (prefill) {
      // Only empty fields (spec §7.1).
      if (contract == null && active.any((c) => c.id == data.lastContractId)) {
        contract = data.lastContractId;
      }
      final chosen = active.where((c) => c.id == contract).firstOrNull;
      if (priceList == null &&
          chosen != null &&
          catalog.priceListIds.contains(chosen.priceListId)) {
        priceList = chosen.priceListId;
      }
      if (warehouse == null &&
          catalog.warehouseIds.contains(data.lastWarehouseId)) {
        warehouse = data.lastWarehouseId;
      }
      if (method == null && settings.deliveryTypeEnabled) {
        method = DeliveryMethod.shipment.name;
      }
    }
    final result = applyContractRules(
      allowPriceListEdit: settings.allowPriceListEdit,
      allowWarehouseEdit: settings.allowWarehouseEdit,
      header: OrderHeader(
        contract: contract,
        priceList: priceList,
        warehouse: warehouse,
      ),
      contracts: _contracts(data),
      priceLists: catalog.priceListIds,
      warehouses: catalog.warehouseIds,
    );
    final changes = OrderDraftsCompanion(
      contractId: result.contract == draft.contractId
          ? const Value.absent()
          : Value(result.contract),
      priceListId: result.priceList == draft.priceListId
          ? const Value.absent()
          : Value(result.priceList),
      warehouseId: result.warehouse == draft.warehouseId
          ? const Value.absent()
          : Value(result.warehouse),
      deliveryMethod: method == draft.deliveryMethod
          ? const Value.absent()
          : Value(method),
    );
    final changed =
        changes.contractId.present ||
        changes.priceListId.present ||
        changes.warehouseId.present ||
        changes.deliveryMethod.present;
    return changed || result.notice == ContractNotice.contractGone
        ? (changes, result.notice)
        : null;
  }

  static List<OrderContract> _contracts(OutletOrderInfo data) => [
    for (final c in data.contracts)
      OrderContract(
        id: c.id,
        active: c.active,
        priceList: c.priceListId,
        warehouse: c.warehouseId,
      ),
  ];

  Future<void> _contractPicked(
    ContractPicked e,
    Emitter<OrderDetailsState> emit,
  ) async {
    final draft = state.draft;
    if (draft == null || !state.editable) return;
    final result = applyContractRules(
      allowPriceListEdit: state.settings.allowPriceListEdit,
      allowWarehouseEdit: state.settings.allowWarehouseEdit,
      header: OrderHeader(
        contract: draft.contractId,
        priceList: draft.priceListId,
        warehouse: draft.warehouseId,
      ),
      contracts: _contracts(state.data),
      priceLists: state.catalog.priceListIds,
      warehouses: state.catalog.warehouseIds,
      select: e.contractId,
    );
    // Lines are never changed by a contract (spec §7.3).
    await _save(
      emit,
      OrderDraftsCompanion(
        contractId: Value(result.contract),
        priceListId: Value(result.priceList),
        warehouseId: Value(result.warehouse),
      ),
    );
  }

  Future<void> _discountTyped(
    DiscountTyped e,
    Emitter<OrderDetailsState> emit,
  ) async {
    final parsed = parseDiscount(e.text);
    if (!parsed.valid) {
      emit(state.copyWith(discountInvalid: true));
      return;
    }
    emit(state.copyWith(discountInvalid: false));
    await _saveFree(emit, OrderDraftsCompanion(discount: Value(parsed.value)));
  }

  /// Stores [changes] of a field that needs the outlet data.
  Future<void> _save(
    Emitter<OrderDetailsState> emit,
    OrderDraftsCompanion changes,
  ) => _store(emit, changes, allowed: state.editable);

  /// Stores [changes] of a field that does not need the outlet data (spec R-STORE-1).
  Future<void> _saveFree(
    Emitter<OrderDetailsState> emit,
    OrderDraftsCompanion changes,
  ) => _store(emit, changes, allowed: state.freeEditable);

  /// Stores [changes] and reads the draft back; a failure keeps the stored value (spec §7).
  Future<void> _store(
    Emitter<OrderDetailsState> emit,
    OrderDraftsCompanion changes, {
    required bool allowed,
  }) async {
    if (state.draft == null || !allowed) return;
    try {
      await _orders.updateDraft(userId, outletId, changes);
    } on Object {
      emit(state.copyWith(saveFailed: state.saveFailed + 1));
      return;
    }
    final draft = await _orders.draft(userId, outletId);
    if (draft != null) emit(state.copyWith(draft: draft));
  }
}

/// A comment as stored (spec §7): trimmed, whitespace only is none.
String? trimComment(String text) {
  final trimmed = text.trim();
  return trimmed.isEmpty ? null : trimmed;
}
