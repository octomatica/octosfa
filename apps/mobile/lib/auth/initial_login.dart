/// What the sign-in form of a host app already has when it hands over to OctoSFA (ADR-0145 p. 2,
/// question В2 of the plan): the email, and the password when OctoSFA signs in at once with it.
/// Kept only in memory, never stored; [toString] never shows the password.
class SfaLogin {
  const SfaLogin(this.email, {this.password});

  final String email;

  /// Null or empty: the sign-in screen opens with [email] filled in, the password is typed there.
  final String? password;

  @override
  String toString() => 'SfaLogin(password: ${password == null ? 'no' : 'yes'})';
}
