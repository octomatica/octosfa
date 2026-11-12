import 'package:flutter/widgets.dart';

import 'lucide.g.dart';

/// Icons of the app (ADR-0143): Lucide, the set of the admin (ADR-0099), one meaning — one icon.
/// Screens take the names below, never `Icons`, `CupertinoIcons` or [Lucide] directly
/// (`test/ui/icons_test.dart`), so the same action looks the same everywhere and like its
/// counterpart in the admin (`apps/admin/src/components/icons.ts`). Lucide has no filled variants:
/// a selected tab is shown by its capsule, not by another icon.
abstract final class SfaIcons {
  // Sections. The same pictures as the admin's menu.
  static const IconData myDay = Lucide.calendarDays;
  static const IconData outlets = Lucide.store;
  static const IconData orders = Lucide.shoppingCart;
  static const IconData chats = Lucide.messageCircle;
  static const IconData team = Lucide.users;
  static const IconData tasks = Lucide.clipboardList;
  static const IconData announcements = Lucide.megaphone;
  static const IconData settings = Lucide.settings;
  static const IconData visit = Lucide.mapPinCheck;

  // Statuses (RFC-4 principle 5: always with an icon). As the admin's task statuses.
  static const IconData notStarted = Lucide.circleDashed;
  static const IconData inProgress = Lucide.circleEllipsis;
  static const IconData done = Lucide.circleCheck;
  static const IconData cancelled = Lucide.circleX;
  static const IconData error = Lucide.circleAlert;
  static const IconData warning = Lucide.triangleAlert;

  /// Waits for its turn (a photo, a visit or a message not sent yet); `SfaStatus.pending` is the
  /// upload itself ([uploading]).
  static const IconData waiting = Lucide.clock;
  static const IconData outOfStock = Lucide.ban;
  static const IconData locked = Lucide.lock;
  static const IconData draft = Lucide.notebookPen;

  // Sync and network.
  static const IconData synced = Lucide.cloudCheck;
  static const IconData waitingToSend = Lucide.cloud;
  static const IconData uploading = Lucide.cloudUpload;
  static const IconData offline = Lucide.wifiOff;

  // Actions.
  static const IconData add = Lucide.plus;
  static const IconData remove = Lucide.minus;
  static const IconData newTask = Lucide.clipboardPlus;
  static const IconData delete = Lucide.trash2;
  static const IconData newChat = Lucide.squarePen;
  static const IconData undo = Lucide.undo2;
  static const IconData copy = Lucide.copy;
  static const IconData send = Lucide.send;
  static const IconData reply = Lucide.reply;
  static const IconData attach = Lucide.paperclip;
  static const IconData search = Lucide.search;
  static const IconData filter = Lucide.listFilter;
  static const IconData close = Lucide.x;
  static const IconData check = Lucide.check;
  static const IconData signOut = Lucide.logOut;
  static const IconData navigate = Lucide.navigation;
  static const IconData myLocation = Lucide.locateFixed;
  static const IconData appUpdate = Lucide.download;

  // Navigation inside a screen.
  static const IconData next = Lucide.chevronRight;
  static const IconData expand = Lucide.chevronDown;
  static const IconData previousField = Lucide.chevronUp;
  static const IconData nextField = Lucide.chevronDown;

  // Things.
  static const IconData list = Lucide.list;
  static const IconData map = Lucide.map;
  static const IconData location = Lucide.mapPin;
  static const IconData camera = Lucide.camera;
  static const IconData gallery = Lucide.images;
  static const IconData photo = Lucide.image;
  static const IconData photoFailed = Lucide.imageOff;
  static const IconData document = Lucide.fileText;
  static const IconData spreadsheet = Lucide.fileSpreadsheet;
  static const IconData date = Lucide.calendar;
  static const IconData expired = Lucide.clockAlert;
  static const IconData info = Lucide.info;
  static const IconData language = Lucide.languages;
  static const IconData phone = Lucide.smartphone;
  static const IconData notificationsOff = Lucide.bellOff;

  // Chat message status.
  static const IconData delivered = Lucide.check;
  static const IconData read = Lucide.checkCheck;

  /// «Share» as each platform draws it: the box with an arrow on iOS, the three nodes on Android
  /// (what `Icons.adaptive.share` did).
  static IconData share(TargetPlatform platform) => switch (platform) {
    TargetPlatform.iOS || TargetPlatform.macOS => Lucide.share,
    _ => Lucide.share2,
  };

  /// «More» of a menu button (`PopupMenuButton.icon`, which otherwise draws a Material icon):
  /// three dots in a row on iOS, in a column on Android (what `Icons.adaptive.more` did).
  static IconData more(TargetPlatform platform) => switch (platform) {
    TargetPlatform.iOS || TargetPlatform.macOS => Lucide.ellipsis,
    _ => Lucide.ellipsisVertical,
  };

  /// «Back» in the app bar as each platform draws it: a chevron on iOS, an arrow on Android
  /// (`ActionIconThemeData` of the theme).
  static IconData back(TargetPlatform platform) => switch (platform) {
    TargetPlatform.iOS || TargetPlatform.macOS => Lucide.chevronLeft,
    _ => Lucide.arrowLeft,
  };
}
