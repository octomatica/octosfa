/// What the sign-in form of a host app already has when it hands over to OctoSFA (ADR-0145 p. 2,
/// question В2 of the plan): the email, and the password OctoSFA signs in with at once. Kept only in
/// memory, never stored; the password goes with the first sign-in attempt ([takePassword]) and is
/// not kept after it. [toString] never shows either.
class SfaLogin {
  SfaLogin(this.email, {this._password});

  final String email;

  String? _password;

  /// Whether the password is still here (no sign-in attempt took it yet).
  bool get hasPassword => _password != null;

  /// The password, once: later calls get null. Null or empty: the sign-in screen opens with
  /// [email] filled in, the password is typed there.
  String? takePassword() {
    final password = _password;
    _password = null;
    return password;
  }

  @override
  String toString() => 'SfaLogin(password: ${hasPassword ? 'yes' : 'no'})';
}
