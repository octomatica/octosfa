import 'dart:convert';
import 'dart:io';

import 'package:analyzer/dart/analysis/utilities.dart';
import 'package:analyzer/dart/ast/ast.dart';
import 'package:analyzer/dart/ast/visitor.dart';
import 'package:flutter_test/flutter_test.dart';

/// Screens whose texts R.7 moves to the catalogue (docs/scenarios/i18n-ru.md). The list only
/// shrinks: a listed file without bare strings fails the test too.
const _notYetTranslated = {
  'lib/features/team/member_screen.dart',
  'lib/features/team/set_task_screen.dart',
  'lib/features/team/task_form_screen.dart',
  'lib/features/team/team_tab.dart',
  'lib/features/update/update_app_screen.dart',
  'lib/features/update/update_available_banner.dart',
  'lib/features/upload/upload_screen.dart',
  'lib/features/visit/block_screen.dart',
  'lib/features/visit/camera_screen.dart',
  'lib/features/visit/product_block_screen.dart',
  'lib/features/visit/tasks_block.dart',
  'lib/features/visit/visit_screen.dart',
  'lib/ui/widgets/block_header.dart',
  'lib/ui/widgets/choice_chips.dart',
  'lib/ui/widgets/date_fields.dart',
  'lib/ui/widgets/number_field.dart',
  'lib/ui/widgets/photo_slot.dart',
  'lib/ui/widgets/task_badge.dart',
};

/// The product name is the same in every language.
const _names = {'OctoSFA'};

/// Arguments that people read or hear (ADR-0094 p. 5).
const _textArguments = {
  'labelText',
  'hintText',
  'helperText',
  'errorText',
  'tooltip',
  'title',
  'label',
  'semanticLabel',
};

final _letter = RegExp(r'\p{L}', unicode: true);

/// String literals with letters inside [node], the parts of interpolations included.
List<StringLiteral> _wordy(AstNode node) {
  final found = <StringLiteral>[];
  node.accept(_Literals(found));
  return found;
}

class _Literals extends RecursiveAstVisitor<void> {
  _Literals(this.found);

  final List<StringLiteral> found;

  @override
  void visitSimpleStringLiteral(SimpleStringLiteral node) {
    if (_letter.hasMatch(node.value) && !_names.contains(node.value)) {
      found.add(node);
    }
  }

  @override
  void visitStringInterpolation(StringInterpolation node) {
    if (node.elements.whereType<InterpolationString>().any(
      (e) => _letter.hasMatch(e.value),
    )) {
      found.add(node);
    }
    super.visitStringInterpolation(node);
  }

  // Keys and test ids are not shown.
  @override
  void visitMethodInvocation(MethodInvocation node) {
    if (!_keys.contains(node.methodName.name)) {
      super.visitMethodInvocation(node);
    }
  }

  @override
  void visitInstanceCreationExpression(InstanceCreationExpression node) {
    if (!_keys.contains(node.constructorName.type.name.lexeme)) {
      super.visitInstanceCreationExpression(node);
    }
  }
}

const _keys = {'Key', 'ValueKey', 'TestId'};

/// `Text('…')` and `tooltip: '…'`-like arguments with words in [source].
List<String> bareStrings(String source, String path) {
  final unit = parseString(content: source, path: path).unit;
  final found = <String>[];
  unit.accept(_Finder(found, unit.lineInfo.getLocation));
  return found;
}

class _Finder extends RecursiveAstVisitor<void> {
  _Finder(this.found, this.location);

  final List<String> found;
  final Object Function(int offset) location;

  void _check(Expression? text) {
    if (text == null) return;
    for (final literal in _wordy(text)) {
      found.add('${location(literal.offset)}: ${literal.toSource()}');
    }
  }

  Expression? _first(ArgumentList args) =>
      args.arguments.whereType<Expression>().firstOrNull;

  // `Text('…')` without `const` or `new` parses as a call: the parser does not resolve types.
  @override
  void visitMethodInvocation(MethodInvocation node) {
    if (node.target == null && node.methodName.name == 'Text') {
      _check(_first(node.argumentList));
    }
    super.visitMethodInvocation(node);
  }

  @override
  void visitInstanceCreationExpression(InstanceCreationExpression node) {
    final constructor = node.constructorName;
    if (constructor.type.name.lexeme == 'Text' && constructor.name == null) {
      _check(_first(node.argumentList));
    }
    super.visitInstanceCreationExpression(node);
  }

  @override
  void visitNamedArgument(NamedArgument node) {
    if (_textArguments.contains(node.name.lexeme)) {
      _check(node.argumentExpression);
    }
    super.visitNamedArgument(node);
  }
}

void main() {
  test('texts of the interface come from the catalogue (ADR-0094 p. 5)', () {
    final offenders = <String, List<String>>{};
    for (final file in Directory('lib').listSync(recursive: true)) {
      final path = file.path.replaceAll(r'\', '/');
      if (file is! File ||
          !path.endsWith('.dart') ||
          path.endsWith('.g.dart') ||
          path.startsWith('lib/l10n/') ||
          path.startsWith('lib/api/generated/')) {
        continue;
      }
      final found = bareStrings(file.readAsStringSync(), path);
      if (found.isNotEmpty) offenders[path] = found;
    }
    final unexpected = {
      for (final MapEntry(:key, :value) in offenders.entries)
        if (!_notYetTranslated.contains(key)) key: value,
    };
    expect(
      unexpected,
      isEmpty,
      reason: 'move these texts to lib/l10n/app_en.arb and app_ru.arb',
    );
    expect(
      _notYetTranslated.difference(offenders.keys.toSet()),
      isEmpty,
      reason: 'translated: remove these files from _notYetTranslated',
    );
  });

  test('the finder sees calls, constructors, interpolations and arguments', () {
    const source = '''
      Widget a() => Text('Hello');
      Widget b() => const Text('Bye', key: Key('b.key'));
      Widget c(int n) => Text(n > 1 ? '\$n items' : 'one');
      Widget d() => IconButton(tooltip: 'Back', onPressed: null, icon: x);
      Widget e(String s) => Text(s, key: Key('ok'));
      Widget f(int n) => Text('\$n');
      Widget g() => Text('OctoSFA');
      Widget h() => TestId('login.email', child: Text(l10n.loginEmail));
    ''';
    final found = bareStrings(source, 'x.dart');
    expect(found, hasLength(5));
    expect(found.join('\n'), isNot(contains('Key')));
  });

  test('Russian has every string of English, and nothing else', () {
    Set<String> keys(String file) => (jsonDecode(
      File('lib/l10n/$file').readAsStringSync(),
    ) as Map<String, dynamic>).keys.where((k) => !k.startsWith('@')).toSet();
    expect(keys('app_ru.arb'), keys('app_en.arb'));
  });
}
