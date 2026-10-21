import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../auth/auth_errors.dart';
import '../auth/auth_repository.dart';
import '../auth/session.dart';

sealed class SessionEvent {
  const SessionEvent();
}

/// App start: restore the stored session.
final class SessionStarted extends SessionEvent {
  const SessionStarted();
}

final class SessionLoggedIn extends SessionEvent {
  const SessionLoggedIn(this.session);

  final Session session;
}

/// «Sign out» in the menu (ADR-0060).
final class SessionLoggedOut extends SessionEvent {
  const SessionLoggedOut();
}

final class _SessionExpired extends SessionEvent {
  const _SessionExpired({this.revoked = false});

  final bool revoked;
}

sealed class SessionState extends Equatable {
  const SessionState();

  @override
  List<Object?> get props => [];
}

/// Not known yet: the stored session is being read.
final class SessionUnknown extends SessionState {
  const SessionUnknown();
}

final class SessionSignedOut extends SessionState {
  const SessionSignedOut({this.expired = false, this.revoked = false});

  /// The refresh token was rejected: the login screen says the session has ended.
  final bool expired;

  /// The server had the local data deleted (ADR-0038 p. 4): the login screen says so.
  final bool revoked;

  @override
  List<Object?> get props => [expired, revoked];
}

final class SessionSignedIn extends SessionState {
  const SessionSignedIn(this.session);

  final Session session;

  @override
  List<Object?> get props => [session];
}

/// Who is signed in. The app opens from the local database, without waiting for the network (RFC-4
/// principle 1); with network it then renews the tokens in the background, and a rejected refresh
/// token sends the user to sign in again (S0-M3).
class SessionBloc extends Bloc<SessionEvent, SessionState> {
  SessionBloc(this._auth) : super(const SessionUnknown()) {
    on<SessionStarted>(_onStarted);
    on<SessionLoggedIn>((event, emit) => emit(SessionSignedIn(event.session)));
    on<SessionLoggedOut>(_onLoggedOut);
    on<_SessionExpired>(
      (event, emit) =>
          emit(SessionSignedOut(expired: true, revoked: event.revoked)),
    );
    _expired = _auth.sessionExpired.listen((_) => add(const _SessionExpired()));
    _revoked = _auth.accessRevoked.listen(
      (_) => add(const _SessionExpired(revoked: true)),
    );
  }

  final AuthRepository _auth;
  late final StreamSubscription<void> _expired;
  late final StreamSubscription<String> _revoked;

  Future<void> _onStarted(
    SessionStarted event,
    Emitter<SessionState> emit,
  ) async {
    Session? session;
    try {
      session = await _auth.restore();
    } catch (_) {
      // Secure storage unreadable: ask to sign in rather than hang on a blank screen.
      session = null;
    }
    if (session == null) {
      // Deleted by the server's order, maybe while the app was closed: the sign-in screen says why.
      emit(SessionSignedOut(revoked: await _wasRevoked()));
      return;
    }
    emit(SessionSignedIn(session));
    unawaited(_renewTokens());
  }

  Future<void> _onLoggedOut(
    SessionLoggedOut event,
    Emitter<SessionState> emit,
  ) async {
    try {
      await _auth.logout();
    } catch (_) {
      // Secure storage failed: the screen still goes to sign-in, as the user asked.
    }
    emit(const SessionSignedOut());
  }

  Future<bool> _wasRevoked() async {
    try {
      return await _auth.wasRevoked();
    } catch (_) {
      return false;
    }
  }

  Future<void> _renewTokens() async {
    try {
      await _auth.accessToken();
    } on SessionExpiredException {
      // Handled through AuthRepository.sessionExpired.
    } catch (_) {
      // No network or the API is down: the app keeps working offline, no error is shown (S0-6).
    }
  }

  @override
  Future<void> close() async {
    await _expired.cancel();
    await _revoked.cancel();
    return super.close();
  }
}
