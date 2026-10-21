import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../data/team.dart';

sealed class TeamEvent {
  const TeamEvent();
}

/// The «Team» tab opened: follow the team and the tasks until it closes.
final class TeamOpened extends TeamEvent {
  const TeamOpened();
}

class TeamState extends Equatable {
  const TeamState({this.loaded = false, this.team, this.tasks = const []});

  /// The first read of the team is done: before it, the tab cannot tell a supervisor.
  final bool loaded;

  /// Null for a user who is not a supervisor (yet): the tab is not shown then.
  final TeamView? team;

  /// Tasks the user set or sees in the team ([TeamData.watchSetTasks]).
  final List<SetTask> tasks;

  TeamState copyWith({TeamView? team, List<SetTask>? tasks}) => TeamState(
    loaded: loaded,
    team: team ?? this.team,
    tasks: tasks ?? this.tasks,
  );

  @override
  List<Object?> get props => [loaded, team, tasks];
}

/// The «Team» tab (RFC-4 «Режим супервайзера»): the team's today as of the last sync and the tasks
/// set, from the local database only — it works offline.
class TeamBloc extends Bloc<TeamEvent, TeamState> {
  TeamBloc(this._data, this._userId) : super(const TeamState()) {
    on<TeamOpened>(_onOpened);
  }

  final TeamData _data;
  final String _userId;

  Future<void> _onOpened(TeamOpened event, Emitter<TeamState> emit) =>
      Future.wait([
        emit.forEach<TeamView?>(
          _data.watchTeam(),
          onData: (team) =>
              TeamState(loaded: true, team: team, tasks: state.tasks),
        ),
        emit.forEach<List<SetTask>>(
          _data.watchSetTasks(_userId),
          onData: (tasks) => state.copyWith(tasks: tasks),
        ),
      ]);
}
