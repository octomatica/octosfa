/// Which chat is open on the screen (ADR-0116 p. 9, 10): the app does not show a push of that
/// chat. Chat screens stack (a chat over a chat), so the one on top is open.
class ChatPresence {
  final _open = <String>[];

  /// The chat on top, or null when no chat is open.
  String? get current => _open.isEmpty ? null : _open.last;

  bool isOpen(String chatId) => current == chatId;

  void opened(String chatId) => _open.add(chatId);

  void closed(String chatId) {
    final i = _open.lastIndexOf(chatId);
    if (i >= 0) _open.removeAt(i);
  }
}
