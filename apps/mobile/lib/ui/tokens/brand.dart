import 'package:flutter/painting.dart';

/// Colours of the product icon (`assets/brand/octosfa.svg`), for the sign-in octopus. The screen opens
/// before sign-in, so it is always OctoSFA's own brand, whatever the client's branding (#41), and
/// always dark, whatever the phone's theme. Update together with the icon.
abstract final class OctoBrand {
  /// Background of the icon.
  static const background = Color(0xFF09103E);

  /// Body of the octopus: digits and dots.
  static const ink = Color(0xFFFFFFFF);

  /// Mark on the icon: flashes, waves and the swarm. Low contrast on [background]: decoration only,
  /// never text.
  static const accent = Color(0xFF484BF2);
}
