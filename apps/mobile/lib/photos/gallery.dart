import 'package:image_picker/image_picker.dart';

import '../api/generated/models/photo_metadata_input_source.dart';
import 'photo_processing.dart' show maxPhotoSide;

export '../api/generated/models/photo_metadata_input_source.dart'
    show PhotoMetadataInputSource;

// Pictures from the phone's gallery (RFC-4 «Фото»): only for a `photo` question with
// `allow_gallery`. The screen talks to [GallerySource]; [PluginGallerySource] is the
// `image_picker` plugin, tests use a fake.

/// Where a photo of a visit comes from: the contract's `PhotoMetadataInput.source`.
typedef PhotoSource = PhotoMetadataInputSource;

/// Picks one picture from the gallery.
abstract interface class GallerySource {
  /// Path of a copy of the picked picture the app may delete; null when the worker picked none.
  Future<String?> pick();
}

/// [GallerySource] over the `image_picker` plugin: the system photo picker, which needs no
/// storage permission.
class PluginGallerySource implements GallerySource {
  const PluginGallerySource();

  @override
  Future<String?> pick() async {
    // The plugin scales the copy down and writes it as JPEG (HEIC on iPhones too) with its EXIF,
    // so the shooting time survives until photo processing reads it and removes the EXIF.
    final picked = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: maxPhotoSide.toDouble(),
      maxHeight: maxPhotoSide.toDouble(),
      imageQuality: 95,
      requestFullMetadata: true,
    );
    return picked?.path;
  }
}
