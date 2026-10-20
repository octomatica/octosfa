import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../auth/auth_errors.dart';
import '../../auth/auth_repository.dart';
import '../../auth/session.dart';

sealed class LoginEvent {
  const LoginEvent();
}

final class LoginSubmitted extends LoginEvent {
  const LoginSubmitted({required this.email, required this.password});

  final String email;
  final String password;
}

enum LoginStatus { editing, submitting, success, failure }

/// What went wrong, for the message on the login screen.
enum LoginError {
  emptyFields,
  invalidCredentials,
  notAllowed,
  tooManyAttempts,
  offline,
  otherUserData,
  unexpected,
}

class LoginState extends Equatable {
  const LoginState({
    this.status = LoginStatus.editing,
    this.error,
    this.session,
  });

  final LoginStatus status;
  final LoginError? error;

  /// Set on success.
  final Session? session;

  @override
  List<Object?> get props => [status, error, session];
}

class LoginBloc extends Bloc<LoginEvent, LoginState> {
  LoginBloc(AuthRepository auth) : this.using(auth.login);

  /// Signs in with [signIn]: the key recovery uses its own (ADR-0042 p. 8).
  LoginBloc.using(this._signIn) : super(const LoginState()) {
    on<LoginSubmitted>(_onSubmitted);
  }

  final Future<Session> Function(String email, String password) _signIn;

  Future<void> _onSubmitted(
    LoginSubmitted event,
    Emitter<LoginState> emit,
  ) async {
    if (state.status == LoginStatus.submitting) return;
    if (event.email.trim().isEmpty || event.password.isEmpty) {
      emit(
        const LoginState(
          status: LoginStatus.failure,
          error: LoginError.emptyFields,
        ),
      );
      return;
    }
    emit(const LoginState(status: LoginStatus.submitting));
    try {
      final session = await _signIn(event.email, event.password);
      emit(LoginState(status: LoginStatus.success, session: session));
    } on LoginException catch (e) {
      emit(LoginState(status: LoginStatus.failure, error: _errorOf(e.failure)));
    } catch (_) {
      // Secure storage or database failed: the form must not stay locked.
      emit(
        const LoginState(
          status: LoginStatus.failure,
          error: LoginError.unexpected,
        ),
      );
    }
  }

  static LoginError _errorOf(LoginFailure failure) => switch (failure) {
    LoginFailure.invalidCredentials => LoginError.invalidCredentials,
    LoginFailure.notAllowed => LoginError.notAllowed,
    LoginFailure.tooManyAttempts => LoginError.tooManyAttempts,
    LoginFailure.offline => LoginError.offline,
    LoginFailure.otherUserData => LoginError.otherUserData,
    LoginFailure.unexpected => LoginError.unexpected,
  };
}
