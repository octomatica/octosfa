import 'dart:typed_data';

import 'package:flutter/services.dart' show rootBundle;
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../../app/package_resources.dart';
import 'order_document.dart';

/// The font of the order PDF: Noto Sans (Latin and Cyrillic, SIL OFL 1.1) from the assets of the
/// app, so that the document is built without the network (ADR-0141 p. 2).
class OrderPdfFonts {
  const OrderPdfFonts(this.regular, this.bold);

  final pw.Font regular;
  final pw.Font bold;

  static Future<OrderPdfFonts>? _loaded;

  /// Read once per process.
  static Future<OrderPdfFonts> load() =>
      _loaded ??= _load().catchError((Object e) {
        _loaded = null;
        throw e;
      });

  static Future<OrderPdfFonts> _load() async => OrderPdfFonts(
    pw.Font.ttf(await rootBundle.load(SfaAssets.notoSansRegular)),
    pw.Font.ttf(await rootBundle.load(SfaAssets.notoSansBold)),
  );
}

/// A rendered order PDF and its number of pages.
class OrderPdf {
  const OrderPdf(this.bytes, this.pages);

  final Uint8List bytes;
  final int pages;
}

const _ink = PdfColor.fromInt(0xFF111111);
const _muted = PdfColor.fromInt(0xFF555555);
const _rule = PdfColor.fromInt(0xFF222222);
const _hairline = PdfColor.fromInt(0xFFDDDDDD);

/// [document] as an A4 PDF, always black on white (RFC-4 «PDF»): title and time, the header in two
/// columns, the table of lines over as many pages as needed with its header on each, totals and the
/// note. [compress] off only in tests, which read the text back.
Future<OrderPdf> renderOrderPdf(
  OrderDocument document,
  OrderPdfFonts fonts, {
  bool compress = true,
}) async {
  final pdf = pw.Document(
    compress: compress,
    title: document.title,
    creator: 'OctoSFA',
  );
  const small = 8.0;
  final label = pw.TextStyle(color: _muted, fontSize: small);
  final value = pw.TextStyle(
    color: _ink,
    fontSize: small,
    fontWeight: pw.FontWeight.bold,
  );
  final columns = document.columns;
  final product = columns.indexWhere((c) => !c.numeric);

  pw.Widget cell(
    String text,
    int column, {
    bool bold = false,
    bool header = false,
  }) => pw.Padding(
    padding: const pw.EdgeInsets.symmetric(vertical: 3, horizontal: 2),
    child: pw.Text(
      text,
      textAlign: columns[column].numeric && column != 0
          ? pw.TextAlign.right
          : pw.TextAlign.left,
      style: pw.TextStyle(
        color: _ink,
        fontSize: header ? 7.5 : small,
        fontWeight: bold || header ? pw.FontWeight.bold : null,
      ),
    ),
  );

  final head = document.head;
  final half = (head.length + 1) ~/ 2;
  pw.Widget field((String, String) f) => pw.Padding(
    padding: const pw.EdgeInsets.only(bottom: 3),
    child: pw.RichText(
      text: pw.TextSpan(
        children: [
          pw.TextSpan(text: '${f.$1}: ', style: label),
          pw.TextSpan(text: f.$2, style: value),
        ],
      ),
    ),
  );

  pdf.addPage(
    pw.MultiPage(
      pageFormat: PdfPageFormat.a4,
      margin: const pw.EdgeInsets.all(32),
      theme: pw.ThemeData.withFont(base: fonts.regular, bold: fonts.bold),
      footer: (context) => pw.Align(
        alignment: pw.Alignment.centerRight,
        child: pw.Text(
          '${context.pageNumber} / ${context.pagesCount}',
          style: label,
        ),
      ),
      build: (_) => [
        pw.Row(
          crossAxisAlignment: pw.CrossAxisAlignment.end,
          children: [
            pw.Expanded(
              child: pw.Text(
                document.title,
                style: pw.TextStyle(
                  color: _ink,
                  fontSize: 16,
                  fontWeight: pw.FontWeight.bold,
                ),
              ),
            ),
            pw.Text(document.generated, style: label),
          ],
        ),
        pw.SizedBox(height: 10),
        pw.Row(
          crossAxisAlignment: pw.CrossAxisAlignment.start,
          children: [
            pw.Expanded(
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [for (final f in head.take(half)) field(f)],
              ),
            ),
            pw.SizedBox(width: 12),
            pw.Expanded(
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [for (final f in head.skip(half)) field(f)],
              ),
            ),
          ],
        ),
        pw.SizedBox(height: 10),
        pw.Table(
          columnWidths: {
            for (var i = 0; i < columns.length; i++)
              i: i == product
                  ? const pw.FlexColumnWidth(4)
                  : i == 0
                  ? const pw.FixedColumnWidth(20)
                  : const pw.FlexColumnWidth(),
          },
          // The table header repeats on every page.
          tableWidth: pw.TableWidth.max,
          children: [
            pw.TableRow(
              repeat: true,
              decoration: const pw.BoxDecoration(
                border: pw.Border(bottom: pw.BorderSide(color: _rule)),
              ),
              verticalAlignment: pw.TableCellVerticalAlignment.bottom,
              children: [
                for (var i = 0; i < columns.length; i++)
                  cell(columns[i].label, i, header: true),
              ],
            ),
            for (final row in document.rows)
              pw.TableRow(
                decoration: const pw.BoxDecoration(
                  border: pw.Border(
                    bottom: pw.BorderSide(color: _hairline, width: 0.5),
                  ),
                ),
                children: [
                  for (var i = 0; i < row.length; i++) cell(row[i], i),
                ],
              ),
            pw.TableRow(
              children: [
                for (var i = 0; i < document.totals.length; i++)
                  cell(document.totals[i], i, bold: true),
              ],
            ),
          ],
        ),
        pw.SizedBox(height: 8),
        pw.Text(document.note, style: label),
      ],
    ),
  );
  final bytes = await pdf.save();
  return OrderPdf(bytes, pdf.document.pdfPageList.pages.length);
}
