import '../../chat/chat_attachments.dart';
import '../../device/links.dart';
import '../../photos/camera.dart';
import '../../photos/gallery.dart';
import 'chat_cards.dart';

/// What the chat screens use besides the messenger: the camera, the gallery and the document
/// picker for attachments, the opener of files and the cards of outlets, visits and tasks
/// (ADR-0114). Platform parts are replaced in tests; without it a chat has no «Attach» and cards
/// show only their kind.
class ChatTools {
  const ChatTools({
    required this.camera,
    this.gallery = const PluginMultiGallerySource(),
    this.files = const PluginChatFileSource(),
    this.links = const PluginLinkOpener(),
    this.cards,
  });

  final CameraSource camera;
  final MultiGallerySource gallery;
  final ChatFileSource files;
  final LinkOpener links;
  final ChatCards? cards;
}
