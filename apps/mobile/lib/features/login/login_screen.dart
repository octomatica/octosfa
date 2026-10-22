import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../auth/session.dart';
import '../../session/session_bloc.dart';
import '../../ui/tokens/tokens.dart';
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

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();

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
    return BlocConsumer<LoginBloc, LoginState>(
      listenWhen: (previous, current) => current.status == LoginStatus.success,
      listener: (context, state) {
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
        return Scaffold(
          body: SafeArea(
            child: Column(
              children: [
                Expanded(
                  child: SingleChildScrollView(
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
                                ? 'Sign in to unlock the visits saved on '
                                      'this phone'
                                : 'Sign in to start your day',
                            key: const Key('login.subtitle'),
                            style: text.bodyMedium,
                          ),
                          const SizedBox(height: SfaSpacing.xl),
                          TestId(
                            'login.email',
                            child: TextField(
                              key: const Key('login.email'),
                              controller: _email,
                              enabled: !submitting,
                              keyboardType: TextInputType.emailAddress,
                              autocorrect: false,
                              textInputAction: TextInputAction.next,
                              autofillHints: const [AutofillHints.email],
                              style: text.bodyLarge,
                              decoration: const InputDecoration(
                                labelText: 'Email',
                              ),
                            ),
                          ),
                          const SizedBox(height: SfaSpacing.l),
                          TestId(
                            'login.password',
                            child: TextField(
                              key: const Key('login.password'),
                              controller: _password,
                              enabled: !submitting,
                              obscureText: true,
                              textInputAction: TextInputAction.done,
                              autofillHints: const [AutofillHints.password],
                              onSubmitted: (_) => _submit(),
                              style: text.bodyLarge,
                              decoration: const InputDecoration(
                                labelText: 'Password',
                              ),
                            ),
                          ),
                          if (error != null) ...[
                            const SizedBox(height: SfaSpacing.l),
                            StatusMessage(
                              key: const Key('login.error'),
                              status: loginErrorStatus(error),
                              text: loginErrorText(error),
                            ),
                          ] else if (widget.accessRevoked) ...[
                            const SizedBox(height: SfaSpacing.l),
                            const StatusMessage(
                              key: Key('login.revoked'),
                              status: SfaStatus.warning,
                              text:
                                  'Access from this phone has ended, and its '
                                  'data was deleted. Contact your supervisor.',
                            ),
                          ] else if (widget.sessionExpired) ...[
                            const SizedBox(height: SfaSpacing.l),
                            const StatusMessage(
                              key: Key('login.expired'),
                              status: SfaStatus.warning,
                              text: 'Your session has ended. Sign in again.',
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
                      child: Text(submitting ? 'Signing in…' : 'Sign in'),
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

/// The message for each sign-in error (S0-M1, S0-M4). The interface is in English (task 0.8).
String loginErrorText(LoginError error) => switch (error) {
  LoginError.emptyFields => 'Enter your email and password.',
  LoginError.invalidCredentials => 'Wrong email or password.',
  LoginError.notAllowed => 'This app is for field staff and supervisors. Your account works in the web admin.',
  LoginError.tooManyAttempts =>
    'Too many sign-in attempts. Try again in a few minutes.',
  LoginError.offline => 'No connection. Signing in needs the internet once, then the app works offline.',
  LoginError.otherUserData => 'This phone has visits of another person that are not sent yet. They need to sign in here first. If they cannot, ask your supervisor.',
  LoginError.unexpected => 'Could not sign in right now. Try again later.',
};
