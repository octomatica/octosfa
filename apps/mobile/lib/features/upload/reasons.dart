// Why the server did not accept a visit or a photo, in plain words for the worker (RFC-4
// «Отклонённые»). Codes: `VisitRejected.error` of the mobile API, the photo responses of
// ADR-0018 and ADR-0020, and the client's own (ADR-0021). The supervisor can look into it.

import '../../l10n/language.dart';

String visitRejectionText(String? code, AppLocalizations l10n) =>
    switch (code) {
      'invalid_answers' => l10n.rejectInvalidAnswers,
      'invalid_photos' => l10n.rejectInvalidPhotos,
      'outlet_not_assigned' => l10n.rejectOutletNotAssigned,
      'unknown_outlet' => l10n.rejectUnknownOutlet,
      'unknown_config_version' ||
      'unknown_template' => l10n.rejectUnknownTemplate,
      'conflict' => l10n.rejectVisitConflict,
      'correction_not_supported' => l10n.rejectCorrectionNotSupported,
      'edit_window_closed' => l10n.rejectEditWindowClosed,
      'invalid_cancellation' => l10n.rejectInvalidCancellation,
      'unknown_cancel_reason' => l10n.rejectUnknownCancelReason,
      'unknown_task' => l10n.rejectUnknownTask,
      'invalid_task_results' => l10n.rejectInvalidTaskResults,
      _ => l10n.rejectVisit,
    };

String photoRejectionText(String? code, AppLocalizations l10n) =>
    switch (code) {
      'visit_rejected' => l10n.rejectPhotoVisitRejected,
      'too_large' => l10n.rejectPhotoTooLarge,
      'file_missing' => l10n.rejectPhotoFileMissing,
      'not_uploaded' || 'size_mismatch' => l10n.rejectPhotoUploadFailed,
      'photo_not_found' => l10n.rejectPhotoNotFound,
      'conflict' => l10n.rejectPhotoConflict,
      _ => l10n.rejectPhoto,
    };
