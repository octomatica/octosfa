import 'dart:async';

import 'package:flutter/material.dart';

import '../../device/pdf_view.dart';
import '../../device/share.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/bottom_action_bar.dart';
import '../../ui/widgets/status_message.dart';
import '../../ui/widgets/test_id.dart';
import 'order_document.dart';
import 'order_pdf.dart';

/// Renders a document: the fonts of the app and [renderOrderPdf].
typedef OrderPdfRenderer = Future<OrderPdf> Function(OrderDocument document);

Future<OrderPdf> _render(OrderDocument document) async =>
    renderOrderPdf(document, await OrderPdfFonts.load());

/// The order PDF (RFC-4 «PDF», spec §14): built on the phone without the network, shown in the
/// app on its own background, «Share» in the bar and at the bottom (print, save, mail, a
/// messenger). Its title is the file name, under it the pages. A document that fails to build says
/// «Failed to generate the document» instead of a spinner (spec K23).
class OrderPdfScreen extends StatefulWidget {
  const OrderPdfScreen({
    super.key,
    required this.responsible,
    required this.document,
    required this.share,
    required this.view,
    this.render = _render,
  });

  /// «Responsible» of the document: the signed-in worker (spec §14, ADR-0141 p. 4).
  final Future<String?> Function() responsible;

  /// The content in the language of the interface with [responsible], made once when the screen
  /// opens.
  final OrderDocument Function(BuildContext context, String responsible)
  document;
  final FileShare share;
  final PdfView view;
  final OrderPdfRenderer render;

  @override
  State<OrderPdfScreen> createState() => _OrderPdfScreenState();
}

class _OrderPdfScreenState extends State<OrderPdfScreen> {
  OrderDocument? _document;
  Future<OrderPdf>? _pdf;
  final _shareButton = GlobalKey();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _pdf ??= _build();
  }

  /// Any failure — reading the name, the content, the layout — ends in «Failed to generate the
  /// document» (spec K23).
  Future<OrderPdf> _build() async {
    final responsible = await widget.responsible() ?? '';
    if (!mounted) throw StateError('The PDF screen is closed');
    final document = _document = widget.document(context, responsible);
    return widget.render(document);
  }

  Future<void> _share(OrderPdf pdf) async {
    final box = _shareButton.currentContext?.findRenderObject() as RenderBox?;
    await widget.share.shareFile(
      pdf.bytes,
      name: _document!.fileName,
      mimeType: 'application/pdf',
      origin: box == null || !box.hasSize
          ? null
          : box.localToGlobal(Offset.zero) & box.size,
    );
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<OrderPdf>(
    future: _pdf,
    builder: (context, snapshot) {
      final l10n = context.l10n;
      final colors = SfaColors.of(context);
      final pdf = snapshot.data;
      final failed = snapshot.hasError;
      final failure = Padding(
        padding: const EdgeInsets.all(SfaSpacing.l),
        child: StatusMessage(
          key: const Key('order.pdf_failed'),
          status: SfaStatus.error,
          text: l10n.orderPdfFailed,
        ),
      );
      final share = pdf == null ? null : () => unawaited(_share(pdf));
      return Scaffold(
        backgroundColor: colors.surfaceMuted,
        appBar: AppBar(
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                _document?.fileName ?? l10n.orderPdfOpen,
                key: const Key('order.pdf_title'),
                overflow: TextOverflow.ellipsis,
              ),
              if (pdf != null)
                Text(
                  l10n.orderPdfPages(pdf.pages),
                  key: const Key('order.pdf_pages'),
                  style: Theme.of(context).textTheme.bodySmall,
                ),
            ],
          ),
          actions: [
            IconButton(
              key: _shareButton,
              tooltip: l10n.orderPdfShare,
              onPressed: share,
              icon: Icon(SfaIcons.share(Theme.of(context).platform)),
            ),
          ],
        ),
        body: failed
            ? failure
            : pdf == null
            ? const Center(child: CircularProgressIndicator())
            : widget.view.view(
                pdf.bytes,
                background: colors.surfaceMuted,
                loading: const Center(child: CircularProgressIndicator()),
                error: (_) => failure,
              ),
        bottomNavigationBar: failed
            ? null
            : BottomActionBar(
                child: TestId(
                  'order.pdf_share',
                  child: FilledButton.icon(
                    key: const Key('order.pdf_share'),
                    onPressed: share,
                    icon: Icon(SfaIcons.share(Theme.of(context).platform)),
                    label: Text(l10n.orderPdfShareAll),
                  ),
                ),
              ),
      );
    },
  );
}
