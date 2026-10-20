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

  /// A session is in progress.
  final bool running;

  SyncStatus copyWith({bool? running}) => SyncStatus(
    pendingVisits: pendingVisits,
    pendingPhotos: pendingPhotos,
    rejectedVisits: rejectedVisits,
    rejectedPhotos: rejectedPhotos,
    lastSuccessAt: lastSuccessAt,
    noAccess: noAccess,
    configUpdateRequired: configUpdateRequired,
    uploadUntil: uploadUntil,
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
    running,
  ];
}
