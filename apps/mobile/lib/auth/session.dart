import 'package:equatable/equatable.dart';

import '../data/db/database.dart';

/// The signed-in user and their project, as stored on the device.
class Session extends Equatable {
  const Session({required this.user, required this.project});

  final UserRow user;
  final ProjectRow project;

  @override
  List<Object?> get props => [user, project];
}
