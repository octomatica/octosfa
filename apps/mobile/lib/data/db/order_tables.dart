import 'package:drift/drift.dart';

// Tables of orders (RFC-7 «Синхронизация вниз» and «Черновик и отправка на телефоне», ADR-0131,
// ADR-0137). The catalog and the outlet data come from the order streams of `POST /sync/pull`; a
// deactivated record is deleted, so the screens see only what the server still has (spec R-DATA-5,
// R-STORE-2). Drafts and their lines live only on the phone.

/// The order streams whose first full fetch makes the catalog available (spec R-DATA-2, RFC-7):
/// until each has reached its last page once, the catalog is «not available».
const orderCatalogStreams = [
  'product_groups',
  'price_lists',
  'prices',
  'warehouses',
  'stock',
];

/// The stream of the outlet data (spec R-STORE-1).
const outletOrderDataStream = 'outlet_order_data';

/// Accepted orders of the user (stream `orders`).
const ordersStream = 'orders';

/// The days the server sends accepted orders for and the phone keeps them (ADR-0131 p. 6).
const orderSyncDays = 90;

/// Groups of products (stream `product_groups`, ADR-0131 p. 3): the tree with the SKU of each
/// group. Active only.
@DataClassName('ProductGroupRow')
class ProductGroups extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  TextColumn get parentId => text().nullable()();
  IntColumn get sortIndex => integer().nullable()();

  /// SKU linked to the group directly, JSON array of ids.
  TextColumn get productIds => text()();

  /// The full fetch of the stream that last delivered this row (see `SyncState.fullFetch`).
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Price lists («price types» of the spec), stream `price_lists`. Active only.
@DataClassName('PriceListRow')
class PriceLists extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Prices of SKU by price list, VAT included (stream `prices`). Active only.
@DataClassName('PriceRow')
@TableIndex(name: 'prices_product', columns: {#productId})
class Prices extends Table {
  TextColumn get id => text()();
  TextColumn get priceListId => text()();
  TextColumn get productId => text()();

  /// Decimal string (`"12.50"`).
  TextColumn get price => text()();
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Warehouses (stream `warehouses`). Active only.
@DataClassName('WarehouseRow')
class Warehouses extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Stock of SKU by warehouse (stream `stock`). Active only: a SKU without a row on a warehouse is
/// not in its catalog (spec §9.3).
@DataClassName('StockRow')
@TableIndex(name: 'stock_warehouse', columns: {#warehouseId})
class Stock extends Table {
  TextColumn get id => text()();
  TextColumn get warehouseId => text()();
  TextColumn get productId => text()();
  IntColumn get quantity => integer()();
  DateTimeColumn get updatedAt => dateTime()();
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Order data of an outlet (stream `outlet_order_data`, ADR-0131 p. 4): one record per outlet,
/// replaced whole by every new one, so what the server removed goes (spec R-STORE-2).
@DataClassName('OutletOrderDataRow')
class OutletOrderData extends Table {
  TextColumn get outletId => text()();

  /// Contracts of the outlet, inactive ones too, JSON array of `SyncContract` in the order of the
  /// picker.
  TextColumn get contracts => text()();

  /// Promotions of the outlet ending yesterday of the project or later, JSON array of `SyncPromo`.
  TextColumn get promos => text()();

  /// Closed days of the outlet from yesterday on, JSON array of `YYYY-MM-DD`.
  TextColumn get closedDays => text()();

  /// Contract and warehouse of the user's last order at the outlet (spec B2): the prefill of
  /// «Details» (spec §7.1).
  TextColumn get lastContractId => text().nullable()();
  TextColumn get lastWarehouseId => text().nullable()();
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {outletId};
}

/// Orders of the user the server accepted in the last [orderSyncDays] days (stream `orders`,
/// ADR-0131 p. 6), replaced whole by every new record. The columns are those the phone looks
/// orders up by; everything else is in [record].
@DataClassName('OrderRow')
@TableIndex(name: 'orders_visit', columns: {#visitId})
class Orders extends Table {
  TextColumn get id => text()();
  IntColumn get number => integer()();
  TextColumn get outletId => text()();

  /// The visit the order was made in, if any (RFC-7 «Отличия от спеки»).
  TextColumn get visitId => text().nullable()();
  DateTimeColumn get acceptedAt => dateTime()();

  /// The record as the server sent it, JSON of `SyncOrder` (the generated model reads it).
  TextColumn get record => text()();
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// State of an order draft (RFC-7 «Состояния»); «Sent» is not a state of a draft: the draft goes
/// and the order comes in the stream `orders`.
enum OrderDraftStatus {
  /// Being filled in.
  draft,

  /// Frozen in the outbox until the server answers (ADR-0139 p. 1).
  queued,

  /// The server refused the last send for good (ADR-0139 p. 4).
  rejected,
}

/// The way of delivery of an order (spec §7, `delivery_method` of the API).
enum DeliveryMethod {
  shipment,
  pickup;

  static DeliveryMethod? of(String? value) =>
      values.where((m) => m.name == value).firstOrNull;
}

/// Order drafts of the phone: one per outlet of the user, not tied to a visit (spec §3.2, §6.1).
/// Every change is stored at once. [userId] and [projectId] are those of the author.
@DataClassName('OrderDraftRow')
class OrderDrafts extends Table {
  TextColumn get userId => text()();
  TextColumn get outletId => text()();

  /// UUID of the order this draft is sent as (`PUT /orders/{uuid}`); a send after a refusal gets
  /// a new one (RFC-7 «Состояния»).
  TextColumn get id => text()();
  TextColumn get projectId => text()();

  /// The visit in progress the draft was last opened from, sent as `visit_id` (RFC-7 «Отправка»,
  /// ADR-0137 p. 4); null — opened outside a visit.
  TextColumn get visitId => text().nullable()();
  TextColumn get contractId => text().nullable()();
  TextColumn get warehouseId => text().nullable()();

  /// Price list of the order: the default of new lines (spec §7.5).
  TextColumn get priceListId => text().nullable()();

  /// `YYYY-MM-DD`.
  TextColumn get deliveryDate => text().nullable()();

  /// [DeliveryMethod] by name; kept while the setting is off, then ignored (spec §4).
  TextColumn get deliveryMethod => text().nullable()();

  /// Canonical discount on the order, % (`parseDiscount`); null — none.
  TextColumn get discount => text().nullable()();
  TextColumn get promoId => text().nullable()();

  /// «Participates in a promotion» while the project has no promotions to choose (spec §7).
  BoolColumn get promoParticipation =>
      boolean().withDefault(const Constant(false))();

  /// Trimmed; null — empty.
  TextColumn get comment => text().nullable()();
  TextColumn get status => textEnum<OrderDraftStatus>().withDefault(
    Constant(OrderDraftStatus.draft.name),
  )();

  /// The last refusal of the server, JSON of `OrderRefusal` (`orders.dart`, ADR-0139 p. 4): its
  /// code and the fields and lines it names; null — none.
  TextColumn get rejection => text().nullable()();

  /// The body of `PUT /orders/{uuid}` frozen by «Send», JSON (schema 13, ADR-0139 p. 1): every
  /// attempt sends the same body, so a repeat after a lost answer is the same order (spec §20
  /// No. 19). Kept on a refusal: its line numbers name the lines of this body.
  TextColumn get body => text().nullable()();

  /// An attempt with [id] may have reached the server: the order was taken back from the queue
  /// after a failed attempt without an answer (schema 13, ADR-0139 p. 3). The draft then says
  /// «This order may already have been received» (spec §12.1).
  BoolColumn get sendAttempted =>
      boolean().withDefault(const Constant(false))();

  /// The prices of the lines as the worker last saw them (`linePrices` of `orders.dart`, schema
  /// 12, ADR-0138 p. 6): another value now means the catalog changed under the lines, and the
  /// draft screen says «Product prices have been updated» (spec R-DATA-3). Null — no lines saved
  /// yet.
  TextColumn get pricesSeen => text().nullable()();
  DateTimeColumn get createdAt => dateTime()();
  DateTimeColumn get updatedAt => dateTime()();

  @override
  Set<Column> get primaryKey => {userId, outletId};
}

/// Lines of an order draft (spec §2 «Строка заказа»): at most one per SKU. A line keeps no price:
/// the price is read from the catalog by its own price list (spec R-DATA-3).
@DataClassName('OrderDraftLineRow')
class OrderDraftLines extends Table {
  TextColumn get userId => text()();
  TextColumn get outletId => text()();
  TextColumn get productId => text()();

  /// Whole number of units, > 0.
  IntColumn get quantity => integer()();
  TextColumn get priceListId => text()();

  /// Canonical discount on the line, %; null — none.
  TextColumn get discount => text().nullable()();

  /// Order of adding.
  IntColumn get position => integer()();

  @override
  Set<Column> get primaryKey => {userId, outletId, productId};
}
