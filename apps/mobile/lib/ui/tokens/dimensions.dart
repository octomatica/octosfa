/// Spacing, radius and size tokens (RFC-4 «Визуальный стиль мобилки»).
abstract final class SfaSpacing {
  static const double xs = 4;
  static const double s = 8;
  static const double m = 12;
  static const double l = 16;
  static const double xl = 24;
  static const double xxl = 32;
}

abstract final class SfaRadius {
  /// Fields and buttons.
  static const double control = 8;

  /// Cards.
  static const double card = 12;

  /// Bottom sheets.
  static const double sheet = 16;
}

abstract final class SfaSize {
  /// Smallest tap target on any platform (RFC-4 principle 4).
  static const double minTouchTarget = 48;

  /// Width of an outline that marks a target, such as an empty photo slot.
  static const double border = 2;

  /// Ring around the shutter button.
  static const double shutterRing = 4;

  /// Status and inline icons.
  static const double icon = 24;

  /// Icons inside small badges and slots.
  static const double iconSmall = 18;

  /// The icon of an empty photo slot.
  static const double iconLarge = 32;

  /// A photo slot with its thumbnail.
  static const double photoSlot = 88;

  /// The shutter button of the camera.
  static const double shutter = 72;
  static const double listRow = 56;
  static const double button = 48;

  /// Bottom action bar, without the safe area.
  static const double bottomBar = 72;

  /// Bottom panel of the iOS date wheel: its toolbar and the wheel.
  static const double pickerPanel = 320;
}

/// The day map (RFC-4 «Карта дня»).
abstract final class SfaMapSize {
  /// The circle of a marker with its number; its tap target is [SfaSize.minTouchTarget].
  static const double marker = 36;

  /// The worker's own position with its ring.
  static const double position = 22;
  static const double positionRing = 3;

  /// The line through the planned outlets.
  static const double route = 3;

  /// Space around the outlets when the map fits them.
  static const double fitPadding = 56;
}
