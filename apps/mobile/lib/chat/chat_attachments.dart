import 'dart:io';

import 'package:file_selector/file_selector.dart';

import '../api/generated/export.dart';

// Photos and files of the messenger (ADR-0100 p. 6, ADR-0106, ADR-0114). The only entry to
// `file_selector`: «File» of the composer opens the system picker of documents. An architecture
// test keeps other files from importing the plugin.

/// Photos and files in one message, at most (ADR-0100 p. 6).
const maxChatAttachments = 10;

/// A photo is compressed as a photo of a visit and taken up to this size (ADR-0106 p. 4).
const maxChatPhotoBytes = 2 * 1024 * 1024;

/// A file is taken up to this size (ADR-0106 p. 4).
const maxChatFileBytes = 20 * 1024 * 1024;

const chatPhotoType = 'image/jpeg';

/// The types of files a message takes, by the extension of the name (ADR-0106 p. 4).
const chatFileTypes = {
  'pdf': 'application/pdf',
  'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'xls': 'application/vnd.ms-excel',
  'csv': 'text/csv',
};

/// The type of a file named [name], or null when a message does not take it.
String? chatFileType(String name) {
  final dot = name.lastIndexOf('.');
  if (dot < 0) return null;
  return chatFileTypes[name.substring(dot + 1).toLowerCase()];
}

/// A photo or a file on the phone, ready to go with a message: compressed or copied into the
/// messenger's own folder, with the id the server will know it by (ADR-0106 p. 1).
class ChatUpload {
  const ChatUpload({
    required this.id,
    required this.kind,
    required this.contentType,
    required this.fileName,
    required this.path,
    required this.sizeBytes,
  });

  final String id;
  final ChatAttachmentKind kind;
  final String contentType;
  final String fileName;

  /// The copy in the messenger's folder; deleted when the message is on the server.
  final String path;
  final int sizeBytes;

  bool get isPhoto => kind == ChatAttachmentKind.photo;
}

/// Why a picked photo or file cannot go with a message.
enum ChatUploadProblem {
  /// Larger than [maxChatPhotoBytes] or [maxChatFileBytes].
  tooLarge,

  /// Not PDF, Excel or CSV.
  wrongType,

  /// The picture could not be read.
  unreadable,
}

class ChatUploadException implements Exception {
  const ChatUploadException(this.problem, this.fileName);

  final ChatUploadProblem problem;
  final String fileName;

  @override
  String toString() => 'ChatUploadException($problem, $fileName)';
}

/// A file the person picked: where the system put a copy, and its name.
class PickedFile {
  const PickedFile({required this.path, required this.name});

  final String path;
  final String name;
}

/// The system picker of documents.
abstract interface class ChatFileSource {
  /// Files the person picked, none when they closed the picker.
  Future<List<PickedFile>> pick();
}

/// [ChatFileSource] over `file_selector`: the document picker of Android (no storage permission)
/// and the Files app of iOS, limited to the types a message takes.
class PluginChatFileSource implements ChatFileSource {
  const PluginChatFileSource();

  static const _group = XTypeGroup(
    extensions: ['pdf', 'xlsx', 'xls', 'csv'],
    mimeTypes: [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'text/csv',
      'text/comma-separated-values',
    ],
    uniformTypeIdentifiers: [
      'com.adobe.pdf',
      'org.openxmlformats.spreadsheetml.sheet',
      'com.microsoft.excel.xls',
      'public.comma-separated-values-text',
    ],
  );

  @override
  Future<List<PickedFile>> pick() async => [
    for (final f in await openFiles(acceptedTypeGroups: const [_group]))
      PickedFile(path: f.path, name: f.name),
  ];
}

/// Copies [file] into [directory] as [id] with its extension; throws [ChatUploadException] for a
/// type or a size a message does not take.
Future<ChatUpload> copyChatFile(
  PickedFile file,
  Directory directory,
  String id,
) async {
  final type = chatFileType(file.name);
  if (type == null) {
    throw ChatUploadException(ChatUploadProblem.wrongType, file.name);
  }
  final source = File(file.path);
  final size = await source.length();
  if (size > maxChatFileBytes) {
    throw ChatUploadException(ChatUploadProblem.tooLarge, file.name);
  }
  await directory.create(recursive: true);
  final extension = file.name.substring(file.name.lastIndexOf('.') + 1);
  final copy = await source.copy(
    '${directory.path}/$id.${extension.toLowerCase()}',
  );
  return ChatUpload(
    id: id,
    kind: ChatAttachmentKind.file,
    contentType: type,
    fileName: file.name,
    path: copy.path,
    sizeBytes: size,
  );
}
