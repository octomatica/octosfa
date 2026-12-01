/// Why the user of OctoSFA inside a host app is no longer signed in (ADR-0145 p. 2): the host shows
/// its shared sign-in screen with the reason, the email filled in.
enum SfaSignOutReason {
  /// «Sign out» in OctoSFA.
  userRequested,

  /// The server refused the refresh token: signing in again keeps the data on the phone.
  sessionExpired,

  /// The server revoked the device or ended the upload window of a deactivated account: the data
  /// of OctoSFA on the phone is deleted (ADR-0038 p. 4).
  accessRevoked,
}
