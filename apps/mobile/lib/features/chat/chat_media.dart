import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../api/generated/export.dart';
import '../../chat/chat_attachments.dart';
import '../../chat/messenger.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import 'chat_cards.dart';
import 'chat_labels.dart';
import 'chat_tools.dart';

/// Width of the photos of a message in its bubble.
const chatMediaWidth = 232.0;
const _gap = SfaSpacing.xs;

/// A picture of an attachment from the storage. Its key is the attachment's id, not the link: a
/// link changes every 15 minutes, the picture does not (ADR-0106 p. 6), so the image cache keeps
/// it across reads of the history.
@immutable
class ChatImageProvider extends ImageProvider<ChatImageProvider> {
  const ChatImageProvider(this.id, {required this.preview, required this.load});

  final String id;

  /// The preview `_400` or the original.
  final bool preview;
  final Future<Uint8List> Function() load;

  @override
  Future<ChatImageProvider> obtainKey(ImageConfiguration configuration) =>
      SynchronousFuture(this);

  @override
  ImageStreamCompleter loadImage(
    ChatImageProvider key,
    ImageDecoderCallback decode,
  ) => MultiFrameImageStreamCompleter(codec: _codec(decode), scale: 1);

  Future<ui.Codec> _codec(ImageDecoderCallback decode) async =>
      decode(await ui.ImmutableBuffer.fromUint8List(await load()));

  @override
  bool operator ==(Object other) =>
      other is ChatImageProvider && other.id == id && other.preview == preview;

  @override
  int get hashCode => Object.hash(id, preview);
}

/// «1.4 MB», «320 KB»; the decimal sign of the language («1,4 МБ»).
String fileSize(AppLocalizations l10n, int bytes) {
  if (bytes >= 1024 * 1024) {
    return l10n.chatSizeMb(
      NumberFormat('0.0', l10n.localeName).format(bytes / (1024 * 1024)),
    );
  }
  return l10n.chatSizeKb((bytes / 1024).ceil().toString());
}

IconData fileIcon(String contentType) => contentType == 'application/pdf'
    ? Icons.picture_as_pdf_outlined
    : Icons.table_chart_outlined;

/// The photos and files of a sent message: photos as a grid of previews (a tap opens them full
/// screen), files as rows with the name and the size (a tap opens the file), and in place of one
/// deleted after the storage period — «Deleted after the storage period» (C-8).
class MessageAttachments extends StatelessWidget {
  const MessageAttachments({
    super.key,
    required this.messenger,
    required this.chatId,
    required this.attachments,
    required this.tools,
    required this.color,
  });

  final Messenger messenger;
  final String chatId;
  final List<ChatAttachment> attachments;

  /// Opens a file; null — files cannot be opened (tests of others).
  final ChatTools? tools;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final photos = attachments
        .where((a) => a.kind == ChatAttachmentKind.photo && !a.deleted)
        .toList();
    final files = attachments
        .where((a) => a.kind != ChatAttachmentKind.photo && !a.deleted)
        .toList();
    final expired = attachments.where((a) => a.deleted).length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (photos.isNotEmpty)
          PhotoGrid(
            count: photos.length,
            tile: (context, i) => GestureDetector(
              key: Key('attachment.${photos[i].id}'),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => ChatPhotoViewer(
                    messenger: messenger,
                    chatId: chatId,
                    photos: photos,
                    initial: i,
                  ),
                ),
              ),
              child: _Preview(
                messenger: messenger,
                chatId: chatId,
                photo: photos[i],
              ),
            ),
          ),
        for (final f in files)
          _FileRow(
            key: Key('attachment.${f.id}'),
            name: f.fileName,
            contentType: f.contentType,
            size: f.sizeBytes,
            color: color,
            onTap: tools == null ? null : () => _openFile(context, f),
          ),
        for (var i = 0; i < expired; i++) _Expired(color: color),
      ],
    );
  }

  Future<void> _openFile(BuildContext context, ChatAttachment file) async {
    final l10n = context.l10n;
    final snack = ScaffoldMessenger.of(context);
    try {
      final opener = tools!.opener;
      if (opener != null) {
        // Android: from the messenger's folder, not through Downloads (ADR-0114 p. 3).
        final local = await messenger.download(chatId, file);
        if (await opener.open(local.path, file.contentType)) return;
      } else {
        final fresh = await messenger.fresh(chatId, file);
        final url = fresh.url;
        if (url != null && await tools!.links.open(Uri.parse(url))) return;
      }
    } on ChatException {
      // Below.
    } on FileSystemException {
      // Below.
    }
    snack.showSnackBar(SnackBar(content: Text(l10n.chatFileOpenFailed)));
  }
}

/// Photos of a message, [chatMediaWidth] wide: one large, more in two columns.
class PhotoGrid extends StatelessWidget {
  const PhotoGrid({super.key, required this.count, required this.tile});

  final int count;
  final Widget Function(BuildContext context, int index) tile;

  @override
  Widget build(BuildContext context) {
    final side = count == 1 ? chatMediaWidth : (chatMediaWidth - _gap) / 2;
    return Padding(
      padding: const EdgeInsets.only(bottom: SfaSpacing.xs),
      child: SizedBox(
        width: chatMediaWidth,
        child: Wrap(
          spacing: _gap,
          runSpacing: _gap,
          children: [
            for (var i = 0; i < count; i++)
              ClipRRect(
                borderRadius: BorderRadius.circular(SfaRadius.card / 2),
                child: SizedBox(
                  width: side,
                  height: side,
                  child: tile(context, i),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _Preview extends StatefulWidget {
  const _Preview({
    required this.messenger,
    required this.chatId,
    required this.photo,
  });

  final Messenger messenger;
  final String chatId;
  final ChatAttachment photo;

  @override
  State<_Preview> createState() => _PreviewState();
}

class _PreviewState extends State<_Preview> {
  /// Bumped by a tap on a failed preview: a new provider loads it again.
  int _attempt = 0;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final provider = ChatImageProvider(
      widget.photo.id,
      preview: true,
      load: () => widget.messenger.imageBytes(widget.chatId, widget.photo),
    );
    return Image(
      key: ValueKey(_attempt),
      image: provider,
      fit: BoxFit.cover,
      frameBuilder: (context, child, frame, sync) =>
          frame == null && !sync ? ColoredBox(color: c.surfaceMuted) : child,
      errorBuilder: (context, error, stack) => Material(
        color: c.surfaceMuted,
        child: InkWell(
          onTap: () {
            unawaited(provider.evict());
            setState(() => _attempt++);
          },
          child: Tooltip(
            message: context.l10n.chatPhotoFailed,
            child: Icon(Icons.broken_image_outlined, color: c.textSecondary),
          ),
        ),
      ),
    );
  }
}

class _FileRow extends StatelessWidget {
  const _FileRow({
    super.key,
    required this.name,
    required this.contentType,
    required this.size,
    required this.color,
    this.onTap,
  });

  final String name;
  final String contentType;
  final int size;
  final Color color;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context).textTheme;
    final l10n = context.l10n;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(SfaRadius.card / 2),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: SfaSpacing.xs),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(fileIcon(contentType), color: color),
            const SizedBox(width: SfaSpacing.s),
            Flexible(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.bodyLarge?.copyWith(
                      color: color,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Text(
                    fileSize(l10n, size),
                    style: theme.bodySmall?.copyWith(color: color),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Expired extends StatelessWidget {
  const _Expired({required this.color});

  final Color color;

  @override
  Widget build(BuildContext context) => Padding(
    key: const Key('attachment.expired'),
    padding: const EdgeInsets.symmetric(vertical: SfaSpacing.xs),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.auto_delete_outlined, size: SfaSize.iconSmall, color: color),
        const SizedBox(width: SfaSpacing.xs),
        Flexible(
          child: Text(
            context.l10n.chatExpired,
            style: Theme.of(context).textTheme.bodyMedium
                ?.copyWith(color: color, fontStyle: FontStyle.italic),
          ),
        ),
      ],
    ),
  );
}

/// Photos and files of a message not on the server yet: from the phone's own copies.
class PendingAttachments extends StatelessWidget {
  const PendingAttachments({
    super.key,
    required this.uploads,
    required this.color,
  });

  final List<ChatUpload> uploads;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final photos = uploads.where((u) => u.isPhoto).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (photos.isNotEmpty)
          PhotoGrid(
            count: photos.length,
            tile: (context, i) => Image.file(
              File(photos[i].path),
              key: Key('attachment.${photos[i].id}'),
              fit: BoxFit.cover,
              cacheWidth: 400,
            ),
          ),
        for (final f in uploads.where((u) => !u.isPhoto))
          _FileRow(
            key: Key('attachment.${f.id}'),
            name: f.fileName,
            contentType: f.contentType,
            size: f.sizeBytes,
            color: color,
          ),
      ],
    );
  }
}

/// Photos and files chosen for the next message, above the input: each with «✕».
class ComposerAttachments extends StatelessWidget {
  const ComposerAttachments({
    super.key,
    required this.uploads,
    required this.preparing,
    required this.onRemove,
  });

  final List<ChatUpload> uploads;

  /// Pictures being compressed now.
  final int preparing;
  final void Function(ChatUpload upload) onRemove;

  static const _side = 64.0;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final l10n = context.l10n;
    return SizedBox(
      height: _side + SfaSpacing.s,
      child: ListView(
        key: const Key('chat.attachments'),
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.only(bottom: SfaSpacing.s),
        children: [
          for (final u in uploads)
            Padding(
              padding: const EdgeInsets.only(right: SfaSpacing.s),
              child: Stack(
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(SfaRadius.card / 2),
                    child: Container(
                      width: u.isPhoto ? _side : _side * 2.5,
                      height: _side,
                      color: c.surfaceMuted,
                      padding: u.isPhoto
                          ? null
                          : const EdgeInsets.fromLTRB(
                              SfaSpacing.s,
                              SfaSpacing.s,
                              SfaSpacing.xl,
                              SfaSpacing.s,
                            ),
                      child: u.isPhoto
                          ? Image.file(
                              File(u.path),
                              fit: BoxFit.cover,
                              cacheWidth: 200,
                            )
                          : Row(
                              children: [
                                Icon(
                                  fileIcon(u.contentType),
                                  color: c.textSecondary,
                                ),
                                const SizedBox(width: SfaSpacing.xs),
                                Expanded(
                                  child: Text(
                                    u.fileName,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: Theme.of(context)
                                        .textTheme
                                        .bodySmall,
                                  ),
                                ),
                              ],
                            ),
                    ),
                  ),
                  Positioned(
                    top: 0,
                    right: 0,
                    child: Material(
                      color: c.inverse.withValues(alpha: 0.7),
                      shape: const CircleBorder(),
                      child: InkWell(
                        key: Key('chat.attachment.${u.id}.remove'),
                        customBorder: const CircleBorder(),
                        onTap: () => onRemove(u),
                        child: Padding(
                          padding: const EdgeInsets.all(2),
                          child: Icon(
                            Icons.close,
                            size: SfaSize.iconSmall,
                            color: c.onInverse,
                            semanticLabel: l10n.chatRemoveAttachment,
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          for (var i = 0; i < preparing; i++)
            Padding(
              padding: const EdgeInsets.only(right: SfaSpacing.s),
              child: Container(
                width: _side,
                height: _side,
                decoration: BoxDecoration(
                  color: c.surfaceMuted,
                  borderRadius: BorderRadius.circular(SfaRadius.card / 2),
                ),
                child: const Center(
                  child: SizedBox.square(
                    dimension: 24,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Photos of a message full screen: swipe between them, pinch to zoom.
class ChatPhotoViewer extends StatefulWidget {
  const ChatPhotoViewer({
    super.key,
    required this.messenger,
    required this.chatId,
    required this.photos,
    this.initial = 0,
  });

  final Messenger messenger;
  final String chatId;
  final List<ChatAttachment> photos;
  final int initial;

  @override
  State<ChatPhotoViewer> createState() => _ChatPhotoViewerState();
}

class _ChatPhotoViewerState extends State<ChatPhotoViewer> {
  late final _pages = PageController(initialPage: widget.initial);
  late int _index = widget.initial;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final total = widget.photos.length;
    return Scaffold(
      backgroundColor: SfaCameraColors.background,
      appBar: AppBar(
        backgroundColor: SfaCameraColors.background,
        foregroundColor: SfaCameraColors.foreground,
        title: Text(
          total > 1
              ? context.l10n.chatPhotoOf(_index + 1, total)
              : context.l10n.chatPhoto,
        ),
      ),
      body: PageView.builder(
        key: const Key('chat.photo.pages'),
        controller: _pages,
        itemCount: total,
        onPageChanged: (i) => setState(() => _index = i),
        itemBuilder: (context, i) => _FullPhoto(
          messenger: widget.messenger,
          chatId: widget.chatId,
          photo: widget.photos[i],
        ),
      ),
    );
  }
}

/// One photo of [ChatPhotoViewer]: the preview until the original comes; when the original
/// fails, the preview with «Tap to try again».
class _FullPhoto extends StatefulWidget {
  const _FullPhoto({
    required this.messenger,
    required this.chatId,
    required this.photo,
  });

  final Messenger messenger;
  final String chatId;
  final ChatAttachment photo;

  @override
  State<_FullPhoto> createState() => _FullPhotoState();
}

class _FullPhotoState extends State<_FullPhoto> {
  /// Bumped by a tap on a failed original: a new provider loads it again.
  int _attempt = 0;

  @override
  Widget build(BuildContext context) {
    final photo = widget.photo;
    final preview = ChatImageProvider(
      photo.id,
      preview: true,
      load: () => widget.messenger.imageBytes(widget.chatId, photo),
    );
    final original = ChatImageProvider(
      photo.id,
      preview: false,
      load: () =>
          widget.messenger.imageBytes(widget.chatId, photo, preview: false),
    );
    return InteractiveViewer(
      child: Center(
        child: Image(
          key: Key('chat.photo.${photo.id}.$_attempt'),
          image: original,
          // The preview, already in the cache, until the original comes.
          frameBuilder: (context, child, frame, sync) =>
              frame == null && !sync ? Image(image: preview) : child,
          errorBuilder: (context, error, stack) => GestureDetector(
            key: Key('chat.photo.${photo.id}.retry'),
            onTap: () {
              unawaited(original.evict());
              setState(() => _attempt++);
            },
            child: Stack(
              alignment: Alignment.bottomCenter,
              children: [
                Image(
                  image: preview,
                  errorBuilder: (context, error, stack) =>
                      const SizedBox.square(dimension: 240),
                ),
                Padding(
                  padding: const EdgeInsets.all(SfaSpacing.m),
                  child: Text(
                    context.l10n.chatPhotoFailed,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      color: SfaCameraColors.foreground,
                      shadows: [Shadow(blurRadius: 4)],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// A card of an outlet, a visit or a task in a message: the kind and, when the phone has it,
/// its name; a tap opens its screen (RFC-4 «Мессенджер»).
class EntityCard extends StatelessWidget {
  const EntityCard({
    super.key,
    required this.entity,
    required this.cards,
    required this.color,
  });

  final ChatEntity entity;
  final ChatCards? cards;
  final Color color;

  Future<void> _open(BuildContext context) async {
    final snack = ScaffoldMessenger.of(context);
    final l10n = context.l10n;
    if (!await cards!.open(context, entity)) {
      snack.showSnackBar(SnackBar(content: Text(l10n.chatCardUnavailable)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final theme = Theme.of(context).textTheme;
    final cards = this.cards;
    final kind = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(
          switch (entity.kind) {
            ChatEntityKind.outlet => Icons.store_outlined,
            ChatEntityKind.visit => Icons.fact_check_outlined,
            _ => Icons.task_alt,
          },
          size: SfaSize.iconSmall,
          color: color,
        ),
        const SizedBox(width: SfaSpacing.xs),
        Text(
          entityName(l10n, entity.kind),
          style: theme.bodyMedium?.copyWith(color: color),
        ),
        if (cards != null) ...[
          const SizedBox(width: SfaSpacing.xs),
          Icon(Icons.chevron_right, size: SfaSize.iconSmall, color: color),
        ],
      ],
    );
    if (cards == null) return kind;
    return InkWell(
      key: Key('entity.${entity.kind.json}.${entity.id}'),
      onTap: () => unawaited(_open(context)),
      borderRadius: BorderRadius.circular(SfaRadius.card / 2),
      child: Container(
        padding: const EdgeInsets.only(left: SfaSpacing.s),
        decoration: BoxDecoration(
          border: Border(
            left: BorderSide(color: color, width: SfaSize.border + 1),
          ),
        ),
        child: FutureBuilder<ChatCard?>(
          future: cards.describe(entity),
          builder: (context, snapshot) {
            final card = snapshot.data;
            final subtitle = switch (card) {
              ChatCard(:final date?) => MaterialLocalizations.of(
                context,
              ).formatMediumDate(date.toLocal()),
              ChatCard(:final subtitle?) => subtitle,
              _ => null,
            };
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                kind,
                if (card != null && card.title.isNotEmpty)
                  Text(
                    card.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: theme.bodyLarge?.copyWith(
                      color: color,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                if (subtitle != null && subtitle.isNotEmpty)
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.bodyMedium?.copyWith(color: color),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}
