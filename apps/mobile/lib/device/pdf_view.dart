import 'dart:typed_data';

import 'package:flutter/widgets.dart';
import 'package:printing/printing.dart';

/// Shows a PDF in the app (RFC-4 «PDF»: viewing before «Share»).
abstract interface class PdfView {
  /// The pages of [bytes]; [background] fills around them, [loading] shows while they render.
  Widget view(
    Uint8List bytes, {
    required Color background,
    required Widget loading,
    required Widget Function(BuildContext context) error,
  });
}

/// [PdfView] through the printing plugin (pages rasterized by the OS: PdfRenderer on Android,
/// PDFKit on iOS), the only file that imports it (`test/architecture_test.dart`). Its own print and
/// share actions are off: «Share» of the screen goes through share_plus.
class PrintingPdfView implements PdfView {
  const PrintingPdfView();

  @override
  Widget view(
    Uint8List bytes, {
    required Color background,
    required Widget loading,
    required Widget Function(BuildContext context) error,
  }) => PdfPreview(
    build: (_) => bytes,
    useActions: false,
    allowPrinting: false,
    allowSharing: false,
    canChangePageFormat: false,
    canChangeOrientation: false,
    canDebug: false,
    dynamicLayout: false,
    loadingWidget: loading,
    onError: (context, _) => error(context),
    scrollViewDecoration: BoxDecoration(color: background),
  );
}
