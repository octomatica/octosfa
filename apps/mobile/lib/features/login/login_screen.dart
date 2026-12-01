import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../auth/initial_login.dart';
import '../../auth/session.dart';
import '../../l10n/language.dart';
import '../../session/session_bloc.dart';
import '../../ui/octopus/octopus_view.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/keyboard_scope.dart';
import '../../ui/widgets/status_message.dart';
import '../../ui/widgets/test_id.dart';
import 'login_bloc.dart';

/// Sign-in with email and password. The action stays at the bottom, within reach of one hand
/// (RFC-4 principle 3).
class LoginScreen extends StatefulWidget {
  const LoginScreen({
    super.key,
    this.sessionExpired = false,
    this.accessRevoked = false,
    this.unlock = false,
    this.onSignedIn,
    this.initialLogin,
    this.onInitialLoginFailed,
  });

  /// Came here because the refresh token was rejected.
  final bool sessionExpired;

  /// The server revoked the device or ended the deactivated account's upload window: the local data
  /// is deleted (ADR-0038 p. 4).
  final bool accessRevoked;

  /// The phone lost the key of its data: signing in brings it back (ADR-0042 p. 8).
  final bool unlock;

  /// Called on success instead of telling the [SessionBloc] (there is none before the data opens).
  final void Function(Session session)? onSignedIn;

  /// What the host app's sign-in form had (ADR-0145 p. 2): the email goes in its field; with a
  /// password the screen signs in at once, and a failure shows here with the email filled in.
  final SfaLogin? initialLogin;

  /// The sign-in made at once with [initialLogin]'s password failed (the error is on this screen).
  final void Function(LoginError error)? onInitialLoginFailed;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();

  /// The attempt with the host's password is running: its failure is told once.
  bool _initialAttempt = false;

  @override
  void initState() {
    super.initState();
    final login = widget.initialLogin;
    if (login == null) return;
    _email.text = login.email;
    // Taken from the login: one attempt only, then it is gone from memory. It does not go in its
    // field: after a failure it is typed again.
    final password = login.takePassword();
    if (password != null && password.isNotEmpty) {
      _initialAttempt = true;
      context.read<LoginBloc>().add(
        LoginSubmitted(email: login.email, password: password),
      );
    }
  }

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  void _submit() {
    context.read<LoginBloc>().add(
      LoginSubmitted(email: _email.text, password: _password.text),
    );
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final l10n = context.l10n;
    return BlocConsumer<LoginBloc, LoginState>(
      listenWhen: (previous, current) =>
          current.status == LoginStatus.success ||
          current.status == LoginStatus.failure,
      listener: (context, state) {
        final initial = _initialAttempt;
        _initialAttempt = false;
        if (state.status == LoginStatus.failure) {
          final error = state.error;
          if (initial && error != null) {
            widget.onInitialLoginFailed?.call(error);
          }
          return;
        }
        final signedIn = widget.onSignedIn;
        if (signedIn != null) {
          signedIn(state.session!);
        } else {
          context.read<SessionBloc>().add(SessionLoggedIn(state.session!));
        }
      },
      builder: (context, state) {
        final submitting =
            state.status == LoginStatus.submitting ||
            state.status == LoginStatus.success;
        final error = state.error;
        final media = MediaQuery.of(context);
        // The octopus gives way to the keyboard: the form and the button stay in sight.
        final octopusHeight = media.viewInsets.bottom > 0
            ? 0.0
            : media.size.height * 0.4;
        return Scaffold(
          body: AnnotatedRegion<SystemUiOverlayStyle>(
            value: Theme.of(context).brightness == Brightness.dark
                ? SystemUiOverlayStyle.light
                : SystemUiOverlayStyle.dark,
            child: Column(
              children: [
                AnimatedSize(
                  duration: const Duration(milliseconds: 200),
                  child: SizedBox(
                    height: octopusHeight,
                    width: double.infinity,
                    child: octopusHeight == 0 ? null : const OctopusView(),
                  ),
                ),
                Expanded(
                  child: SafeArea(
                    top: octopusHeight == 0,
                    child: Column(
                      children: [
                        Expanded(
                          child: SingleChildScrollView(
                            keyboardDismissBehavior:
                                ScrollViewKeyboardDismissBehavior.onDrag,
                            padding: const EdgeInsets.all(SfaSpacing.l),
                            child: AutofillGroup(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  const SizedBox(height: SfaSpacing.xxl),
                                  Text('OctoSFA', style: text.headlineSmall),
                                  const SizedBox(height: SfaSpacing.s),
                                  Text(
                                    widget.unlock
                                        ? l10n.loginSubtitleUnlock
                                        : l10n.loginSubtitle,
                                    key: const Key('login.subtitle'),
                                    style: text.bodyMedium,
                                  ),
                                  const SizedBox(height: SfaSpacing.xl),
                                  TestId(
                                    'login.email',
                                    child: TextField(
                                      key: const Key('login.email'),
                                      onTapOutside: dismissKeyboardOnTapOutside,
                                      controller: _email,
                                      enabled: !submitting,
                                      keyboardType: TextInputType.emailAddress,
                                      autocorrect: false,
                                      textInputAction: TextInputAction.next,
                                      autofillHints: const [
                                        AutofillHints.email,
                                      ],
                                      style: text.bodyLarge,
                                      decoration: InputDecoration(
                                        labelText: l10n.loginEmail,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: SfaSpacing.l),
                                  TestId(
                                    'login.password',
                                    child: TextField(
                                      key: const Key('login.password'),
                                      onTapOutside: dismissKeyboardOnTapOutside,
                                      controller: _password,
                                      enabled: !submitting,
                                      obscureText: true,
                                      textInputAction: TextInputAction.done,
                                      autofillHints: const [
                                        AutofillHints.password,
                                      ],
                                      onSubmitted: (_) => _submit(),
                                      style: text.bodyLarge,
                                      decoration: InputDecoration(
                                        labelText: l10n.loginPassword,
                                      ),
                                    ),
                                  ),
                                  if (error != null) ...[
                                    const SizedBox(height: SfaSpacing.l),
                                    StatusMessage(
                                      key: const Key('login.error'),
                                      status: loginErrorStatus(error),
                                      text: loginErrorText(error, l10n),
                                    ),
                                  ] else if (widget.accessRevoked) ...[
                                    const SizedBox(height: SfaSpacing.l),
                                    StatusMessage(
                                      key: const Key('login.revoked'),
                                      status: SfaStatus.warning,
                                      text: l10n.loginRevoked,
                                    ),
                                  ] else if (widget.sessionExpired) ...[
                                    const SizedBox(height: SfaSpacing.l),
                                    StatusMessage(
                                      key: const Key('login.expired'),
                                      status: SfaStatus.warning,
                                      text: l10n.loginExpired,
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.all(SfaSpacing.l),
                          child: TestId(
                            'login.submit',
                            child: FilledButton(
                              key: const Key('login.submit'),
                              onPressed: submitting ? null : _submit,
                              child: Text(
                                submitting
                                    ? l10n.loginSubmitting
                                    : l10n.loginSubmit,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// No network is not an error (RFC-4 principle 1): a calm warning, not red.
SfaStatus loginErrorStatus(LoginError error) =>
    error == LoginError.offline ? SfaStatus.warning : SfaStatus.error;

/// The message for each sign-in error (S0-M1, S0-M4).
String loginErrorText(LoginError error, AppLocalizations l10n) =>
    switch (error) {
      LoginError.emptyFields => l10n.loginErrorEmptyFields,
      LoginError.invalidCredentials => l10n.loginErrorInvalidCredentials,
      LoginError.notAllowed => l10n.loginErrorNotAllowed,
      LoginError.tooManyAttempts => l10n.loginErrorTooManyAttempts,
      LoginError.offline => l10n.loginErrorOffline,
      LoginError.otherUserData => l10n.loginErrorOtherUserData,
      LoginError.unexpected => l10n.loginErrorUnexpected,
    };
