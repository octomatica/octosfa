import 'package:equatable/equatable.dart';

/// What the sync indicator shows (RFC-1, RFC-4 `SyncBadge`): what waits to be sent, when the last
/// successful sync ended and what needs the worker's attention.
class SyncStatus extends Equatable {
  const SyncStatus({
    this.pendingVisits = 0,
    this.pendingPhotos = 0,
    this.rejectedVisits = 0,
    this.rejectedPhotos = 0,
    this.lastSuccessAt,
    this.noAccess = false,
    this.configUpdateRequired = false,
    this.uploadUntil,
    this.requiredAppVersion,
    this.installedAppVersion,
    this.availableAppVersion,
    this.visitInProgress = false,
    this.pendingTasks = 0,
    this.pendingOrders = 0,
    this.orderDrafts = 0,
    this.running = false,
  });

  /// Finished visits of the signed-in user still in the outbox.
  final int pendingVisits;
  final int pendingPhotos;

  /// Rejected for good: shown to the worker with the reason (RFC-1).
  final int rejectedVisits;
  final int rejectedPhotos;

  /// End of the last session where every request got a server answer (ADR-0021 p. 7).
  final DateTime? lastSuccessAt;

  /// The last session got 403: «no access to the project».
  final bool noAccess;

  /// The published config is newer than this app understands: «update the app» (ADR-0021 p. 9).
  final bool configUpdateRequired;

  /// The account is deactivated: the outbox is accepted until then, nothing new comes down; after
  /// it the server has the device delete its data (ADR-0038 p. 3–4, ADR-0046).
  final DateTime? uploadUntil;

  /// The minimum app version the API told, set only while this app is older (ADR-0044).
  final String? requiredAppVersion;

  /// Version of this app, set with [requiredAppVersion].
  final String? installedAppVersion;

  /// A released version newer than this app (ADR-0069 p. 6), set only while the update is not
  /// required and the worker has not closed «Update available» for this version.
  final String? availableAppVersion;

  /// A visit of the signed-in user is started and not finished.
  final bool visitInProgress;

  /// Tasks the user set or changed and example photos of them still in the outbox (ADR-0059).
  final int pendingTasks;

  /// Orders of the user «Queued» in the outbox (RFC-4 «Заказы»: counted with the visits).
  final int pendingOrders;

  /// Order drafts of the user not queued (drafts and rejected ones): lost if another person signs
  /// in on this phone (RFC-7 «Выход пользователя»).
  final int orderDrafts;

  /// A session is in progress.
  final bool running;

  /// This app is older than the minimum version: no new visits (RFC-1, ADR-0044).
  bool get appUpdateRequired => requiredAppVersion != null;

  /// «Update the app» takes the whole screen (RFC-4 «Чего нет»: only between visits): the update
  /// is required, no visit is in progress and the outbox is sent.
  bool get appBlocked =>
      appUpdateRequired &&
      !visitInProgress &&
      pendingVisits == 0 &&
      pendingPhotos == 0 &&
      pendingTasks == 0 &&
      pendingOrders == 0;

  SyncStatus copyWith({bool? running}) => SyncStatus(
    pendingVisits: pendingVisits,
    pendingPhotos: pendingPhotos,
    rejectedVisits: rejectedVisits,
    rejectedPhotos: rejectedPhotos,
    lastSuccessAt: lastSuccessAt,
    noAccess: noAccess,
    configUpdateRequired: configUpdateRequired,
    uploadUntil: uploadUntil,
    requiredAppVersion: requiredAppVersion,
    installedAppVersion: installedAppVersion,
    availableAppVersion: availableAppVersion,
    visitInProgress: visitInProgress,
    pendingTasks: pendingTasks,
    pendingOrders: pendingOrders,
    orderDrafts: orderDrafts,
    running: running ?? this.running,
  );

  @override
  List<Object?> get props => [
    pendingVisits,
    pendingPhotos,
    rejectedVisits,
    rejectedPhotos,
    lastSuccessAt,
    noAccess,
    configUpdateRequired,
    uploadUntil,
    requiredAppVersion,
    installedAppVersion,
    availableAppVersion,
    visitInProgress,
    pendingTasks,
    pendingOrders,
    orderDrafts,
    running,
  ];
}
