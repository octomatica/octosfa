import 'dart:io';
import 'dart:ui' show PlatformDispatcher;

import 'package:flutter/widgets.dart';

import 'generated/app_localizations.dart';

export 'generated/app_localizations.dart';

/// The language of the interface the user chose in the account menu (ADR-0094 p. 1–2).
enum AppLanguage {
  /// The phone's language when it is Russian or English, otherwise English.
  system(null),
  english('en'),
  russian('ru');

  const AppLanguage(this.code);

  /// The language code kept on the phone; null for [system].
  final String? code;

  /// The locale the app is shown in; null — the phone's (see [resolveLanguage]).
  Locale? get locale => code == null ? null : Locale(code!);

  static AppLanguage fromCode(String? code) => values.firstWhere(
    (l) => l.code != null && l.code == code,
    orElse: () => system,
  );
}

/// The language of the interface for the phone's languages in order of preference: the first that
/// is Russian or English, otherwise English (ADR-0094 p. 1). Also gets the chosen language alone
/// when the user picked one.
Locale resolveLanguage(List<Locale>? preferred, Iterable<Locale> supported) {
  for (final locale in preferred ?? const <Locale>[]) {
    for (final s in supported) {
      if (s.languageCode == locale.languageCode) return s;
    }
  }
  return const Locale('en');
}

/// What `MaterialApp` needs for the strings of the app and of Material (dialogs, date picker).
abstract final class AppLocalization {
  static const delegates = AppLocalizations.localizationsDelegates;
  static const locales = AppLocalizations.supportedLocales;
}

/// Where the choice lives: a small file next to the database, outside it, so it stays for every
/// user of the phone and is there before sign-in and after sign-out (ADR-0094 p. 1). No file — the
/// phone's language. Two bytes: read and written synchronously, before the first frame and on a tap.
class LanguageStore {
  LanguageStore(Directory directory)
    : _file = File('${directory.path}/language');

  final File _file;

  AppLanguage read() => _file.existsSync()
      ? AppLanguage.fromCode(_file.readAsStringSync().trim())
      : AppLanguage.system;

  void write(AppLanguage language) {
    final code = language.code;
    if (code == null) {
      if (_file.existsSync()) _file.deleteSync();
    } else {
      _file.writeAsStringSync(code, flush: true);
    }
  }
}

/// The chosen language for the whole app: the account menu changes it, `MaterialApp` follows it at
/// once, without a restart or network (scenario R-6).
class LanguageController extends ValueNotifier<AppLanguage> {
  LanguageController([
    super.value = AppLanguage.system,
    this._store,
    this._onError,
  ]);

  /// Reads the choice saved on the phone; a file that cannot be read means the phone's language.
  static LanguageController load(
    LanguageStore store, {
    void Function(Object error, StackTrace stack)? onError,
  }) {
    var language = AppLanguage.system;
    try {
      language = store.read();
    } on FileSystemException catch (e, stack) {
      onError?.call(e, stack);
    }
    return LanguageController(language, store, onError);
  }

  /// The strings of the app outside the widgets (the reminder): the chosen language, or with
  /// «System» the phone's [device] languages (default: the OS's now).
  AppLocalizations strings([List<Locale>? device]) {
    final chosen = value.locale;
    return lookupAppLocalizations(
      resolveLanguage(
        chosen == null
            ? device ?? PlatformDispatcher.instance.locales
            : [chosen],
        AppLocalization.locales,
      ),
    );
  }

  final LanguageStore? _store;
  final void Function(Object error, StackTrace stack)? _onError;

  /// Switches the app to [language] and keeps it for the next start. The app switches even if the
  /// file cannot be written.
  void choose(AppLanguage language) {
    value = language;
    try {
      _store?.write(language);
    } on FileSystemException catch (e, stack) {
      _onError?.call(e, stack);
    }
  }
}

/// Gives the screens the [LanguageController] (the account menu, the decimal separator).
class LanguageScope extends InheritedNotifier<LanguageController> {
  const LanguageScope({
    super.key,
    required LanguageController controller,
    required super.child,
  }) : super(notifier: controller);

  static LanguageController? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<LanguageScope>()?.notifier;
}

/// `context.l10n.signOut`: the strings of the current language.
extension AppLocalizationsContext on BuildContext {
  AppLocalizations get l10n => AppLocalizations.of(this);
}
