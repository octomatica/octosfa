// Why the server did not accept a visit or a photo, in plain words for the worker (RFC-4
// «Отклонённые»). Codes: `VisitRejected.error` of the mobile API, the photo responses of
// ADR-0018 and ADR-0020, and the client's own (ADR-0021). The supervisor can look into it.

String visitRejectionText(String? code) => switch (code) {
  'invalid_answers' => 'Some answers do not match the visit form.',
  'invalid_photos' => 'The photos do not match the answers of the visit.',
  'outlet_not_assigned' => 'The outlet is not assigned to you any more.',
  'unknown_outlet' => 'The outlet is no longer in the project.',
  'unknown_config_version' ||
  'unknown_template' => 'The server does not know this visit form.',
  'conflict' => 'The server already has a different copy of this visit.',
  'correction_not_supported' => 'The visit cannot be changed after sending.',
  'edit_window_closed' => 'The time to correct this visit is over.',
  'invalid_cancellation' => 'The cancelled visit could not be recorded.',
  'unknown_cancel_reason' => 'The server does not know this cancel reason.',
  'unknown_task' => 'A task of the visit is not yours or not for this outlet.',
  'invalid_task_results' => 'The task results do not match the tasks.',
  _ => 'The server did not accept the visit.',
};

String photoRejectionText(String? code) => switch (code) {
  'visit_rejected' => 'Its visit was not accepted.',
  'too_large' => 'The photo file is too large.',
  'file_missing' => 'The photo file is missing on this phone.',
  'not_uploaded' || 'size_mismatch' => 'The upload kept failing.',
  'photo_not_found' => 'The server does not expect this photo.',
  'conflict' => 'The server already has a different photo with this id.',
  _ => 'The server did not accept the photo.',
};

/// What the worker can do about any rejection (RFC-4).
const rejectionAdvice = 'Contact your supervisor.';
