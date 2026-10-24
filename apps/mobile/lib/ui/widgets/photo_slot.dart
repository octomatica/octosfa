import 'dart:io';

import 'package:flutter/material.dart';

import '../../data/db/database.dart';
import '../../l10n/language.dart';
import '../tokens/tokens.dart';

/// A taken photo: its thumbnail and upload state (RFC-4 «Состояние выгрузки»). The file is gone
/// once uploaded; the slot then shows the state only.
class PhotoSlot extends StatelessWidget {
  const PhotoSlot({super.key, required this.photo, required this.onTap});

  final PhotoRow photo;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final file = File(photo.filePath);
    final l10n = context.l10n;
    final (icon, label, color) = switch (photo.status) {
      PhotoStatus.pending => (Icons.schedule, l10n.visitWaiting, c.pending),
      PhotoStatus.uploaded => (
        Icons.check_circle,
        l10n.photoUploaded,
        c.success,
      ),
      PhotoStatus.rejected => (
        Icons.error_outline,
        l10n.visitNotAccepted,
        c.warning,
      ),
    };
    // A node of its own: next to a slot that carries a test id (TestId) it would otherwise merge
    // into the question card.
    return Semantics(
      container: true,
      button: true,
      label: l10n.photoLabel(label),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(SfaRadius.control),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(SfaRadius.control),
          child: SizedBox.square(
            dimension: SfaSize.photoSlot,
            child: Stack(
              fit: StackFit.expand,
              children: [
                if (file.existsSync())
                  Image.file(
                    file,
                    fit: BoxFit.cover,
                    cacheWidth: SfaSize.photoSlot.toInt() * 3,
                  )
                else
                  ColoredBox(color: c.surfaceMuted),
                Positioned(
                  right: SfaSpacing.xs,
                  bottom: SfaSpacing.xs,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: c.surface,
                      shape: BoxShape.circle,
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(SfaSpacing.xs),
                      child: Icon(icon, color: color, size: SfaSize.iconSmall),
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

/// An empty slot: tapping it opens the camera. A soft accent marks it as the next thing to do.
class EmptyPhotoSlot extends StatelessWidget {
  const EmptyPhotoSlot({super.key, required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    return Semantics(
      button: true,
      label: context.l10n.takePhoto,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(SfaRadius.control),
        child: Container(
          width: SfaSize.photoSlot,
          height: SfaSize.photoSlot,
          decoration: BoxDecoration(
            color: c.accentContainer,
            border: Border.all(color: c.accent, width: SfaSize.border),
            borderRadius: BorderRadius.circular(SfaRadius.control),
          ),
          child: Icon(
            Icons.photo_camera_outlined,
            color: c.accent,
            size: SfaSize.iconLarge,
          ),
        ),
      ),
    );
  }
}
