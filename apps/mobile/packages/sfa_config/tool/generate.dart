// Generates lib/src/generated/*.g.dart from the JSON Schemas in contracts/ (RFC-2, RFC-3 gate 2):
// visit_config.g.dart from visit-config.schema.json, visit_answers.g.dart from
// visit-answers.schema.json (ADR-0017), chat_realtime.g.dart from chat-realtime.schema.json
// (frames of the messenger WebSocket, ADR-0103) and push.g.dart from push.schema.json (the data of
// a push notification, ADR-0118). The result is committed; CI regenerates it and fails on
// any diff (scripts/ci/sfa-config-codegen-check.sh).
//
// Run from the package directory: `fvm dart run tool/generate.dart`.
//
// The generator understands only the JSON Schema subset the contract uses. It fails on the
// constructs it cannot map (`oneOf`, `allOf`, a list in `type`, unknown types), but it ignores
// validation-only keywords (`pattern`, `minimum`, `if`/`then`, a schema in `additionalProperties`):
// those are checked on the server. What it maps:
//   - objects with `properties`, `required` and `default` -> final classes with fromJson/toJson;
//   - `anyOf` of objects that share a `const` property -> a sealed class switched on that property;
//   - `anyOf` of objects that each have their own required key -> a sealed class switched on which
//     key is present;
//   - `enum` of strings -> an enum; `anyOf` of primitives (and arrays of them) -> `Object`;
//   - `$ref` to a string definition -> `String`;
//   - `anyOf` of one schema and `{"type": "null"}` -> that schema, nullable;
//   - a schema without a type (any JSON value) -> `Object?`, read as it is.
// Parsing is lenient about unknown properties: an older app ignores optional fields added later
// (RFC-2 «Эволюция схемы»). Strict checks against the full schema run on the server.
import 'dart:convert';
import 'dart:io';

const _schemas = {
  'visit-config': 'lib/src/generated/visit_config.g.dart',
  'visit-answers': 'lib/src/generated/visit_answers.g.dart',
  'chat-realtime': 'lib/src/generated/chat_realtime.g.dart',
  'push': 'lib/src/generated/push.g.dart',
};

void main() {
  for (final MapEntry(key: name, value: outPath) in _schemas.entries) {
    final schemaFile = File('../../../../contracts/$name.schema.json');
    final schema =
        jsonDecode(schemaFile.readAsStringSync()) as Map<String, dynamic>;
    final out = _Generator(schema, name).run();
    File(outPath)
      ..createSync(recursive: true)
      ..writeAsStringSync(out);
    final format = Process.runSync(Platform.resolvedExecutable, [
      'format',
      outPath,
    ]);
    if (format.exitCode != 0) {
      stderr.write(format.stderr);
      exit(format.exitCode);
    }
  }
}

/// A schema that accepts any JSON value: no type, reference, union or literal.
bool _isAny(Map<String, dynamic> s) => !s.keys.any(
  {r'$ref', 'type', 'anyOf', 'oneOf', 'allOf', 'enum', 'const'}.contains,
);

/// `anyOf: [X, {"type": "null"}]` -> X; any other schema as it is.
Map<String, dynamic> _unwrapNullable(Map<String, dynamic> s) {
  final anyOf = s['anyOf'];
  if (anyOf is! List || anyOf.length != 2) return s;
  final rest = [
    for (final m in anyOf.cast<Map<String, dynamic>>())
      if (m['type'] != 'null') m,
  ];
  if (rest.length != 1) return s;
  return {
    ...rest.single,
    if (s['description'] != null) 'description': s['description'],
  };
}

const _reserved = {
  'in',
  'is',
  'not',
  'default',
  'switch',
  'new',
  'null',
  'true',
  'false',
};

String _camel(String s) {
  final parts = s.split('_');
  final camel =
      parts.first +
      parts
          .skip(1)
          .map((p) => p.isEmpty ? p : p[0].toUpperCase() + p.substring(1))
          .join();
  return _reserved.contains(camel) ? '${camel}Value' : camel;
}

String _doc(Object? description, {String indent = ''}) {
  if (description is! String) return '';
  return description.split('\n').map((l) => '$indent/// $l\n').join();
}

class _Field {
  _Field(this.json, this.schema, {required this.required});

  final String json;
  final Map<String, dynamic> schema;
  final bool required;

  String get name => _camel(json);
  Object? get defaultValue => schema['default'];
  bool get nullable => !required && defaultValue == null;
}

class _Generator {
  _Generator(this.root, this.source)
    : defs = (root[r'$defs'] as Map).cast<String, dynamic>();

  final Map<String, dynamic> root;

  /// Name of the schema file in contracts/, without `.schema.json`.
  final String source;
  final Map<String, dynamic> defs;
  final _out = StringBuffer();

  /// Sealed parents of each variant class: variant name -> (parent name, const prop, const value).
  final _variantOf = <String, (String, String?, String?)>{};

  String run() {
    _out
      ..writeln('// GENERATED CODE - DO NOT MODIFY BY HAND')
      ..writeln('// Source: contracts/$source.schema.json.')
      ..writeln(
        '// Regenerate: fvm dart run tool/generate.dart (in packages/sfa_config).',
      )
      ..writeln()
      // Every file gets all JSON helpers; a schema may not need each of them.
      ..writeln('// ignore_for_file: unused_element')
      ..writeln();
    // Unions first, so variant classes know their parent.
    final unions = defs.entries.where(
      (e) => e.value['anyOf'] != null && _isObjectUnion(e.value),
    );
    for (final e in unions) {
      _registerUnion(e.key, e.value as Map<String, dynamic>);
    }
    // A root that is only a union of definitions (chat-realtime, push) has no class of its own.
    if (root['properties'] != null) _class(root['title'] as String, root);
    for (final e in defs.entries) {
      final s = e.value as Map<String, dynamic>;
      if (s['enum'] != null) {
        _enum(e.key, s);
      } else if (s['anyOf'] != null) {
        if (_isObjectUnion(s)) _union(e.key, s);
      } else if (s['type'] == 'object') {
        _class(e.key, s);
      } else if (s['type'] != 'string') {
        throw UnsupportedError('definition ${e.key}: ${s['type']}');
      }
    }
    _out.write(_helpers);
    return _out.toString();
  }

  Map<String, dynamic> _resolve(Map<String, dynamic> s) {
    final ref = s[r'$ref'];
    if (ref is! String) return s;
    return defs[ref.split('/').last] as Map<String, dynamic>;
  }

  String? _refName(Map<String, dynamic> s) =>
      (s[r'$ref'] as String?)?.split('/').last;

  bool _isObjectUnion(Map<String, dynamic> s) => (s['anyOf'] as List).every(
    (m) =>
        _refName(m as Map<String, dynamic>) != null &&
        _resolve(m)['type'] == 'object',
  );

  List<String> _variants(Map<String, dynamic> union) => [
    for (final m in union['anyOf'] as List)
      _refName(m as Map<String, dynamic>)!,
  ];

  Map<String, dynamic> _props(String name) =>
      ((defs[name] as Map)['properties'] as Map).cast<String, dynamic>();

  /// The `const` property shared by all variants, if any.
  String? _constProp(List<String> variants) {
    final first = _props(variants.first);
    for (final p in first.keys) {
      if (variants.every((v) => (_props(v)[p] as Map?)?['const'] is String)) {
        return p;
      }
    }
    return null;
  }

  void _registerUnion(String name, Map<String, dynamic> s) {
    final variants = _variants(s);
    final constProp = _constProp(variants);
    for (final v in variants) {
      if (constProp != null) {
        _variantOf[v] = (
          name,
          constProp,
          (_props(v)[constProp] as Map)['const'] as String,
        );
      } else {
        _variantOf[v] = (name, _ownKey(v, variants), null);
      }
    }
  }

  /// The required key that only this variant has.
  String _ownKey(String variant, List<String> variants) {
    final required = ((defs[variant] as Map)['required'] as List)
        .cast<String>();
    final own = required.where(
      (k) => variants
          .where((o) => o != variant)
          .every((o) => !_props(o).containsKey(k)),
    );
    if (own.length != 1) {
      throw UnsupportedError('$variant: no single distinguishing key');
    }
    return own.single;
  }

  String _type(Map<String, dynamic> s) {
    if (_isAny(s)) return 'Object?';
    final ref = _refName(s);
    if (ref != null) {
      final target = defs[ref] as Map<String, dynamic>;
      if (target['enum'] != null) return ref;
      if (target['type'] == 'string') return 'String';
      if (target['anyOf'] != null && !_isObjectUnion(target)) return 'Object';
      return ref;
    }
    if (s['const'] != null) return 'String';
    switch (s['type']) {
      case 'string':
        return 'String';
      case 'integer':
        return 'int';
      case 'number':
        return 'num';
      case 'boolean':
        return 'bool';
      case 'array':
        return 'List<${_type(s['items'] as Map<String, dynamic>)}>';
    }
    throw UnsupportedError('type of $s');
  }

  bool _isClass(String type) =>
      defs[type] != null && defs[type]['enum'] == null;
  bool _isEnum(String type) => defs[type]?['enum'] != null;

  /// Dart expression reading [expr] of schema [s]; [path] names the field in error messages.
  String _read(String expr, Map<String, dynamic> s, String path) {
    final type = _type(s);
    if (type.startsWith('List<')) {
      final item = s['items'] as Map<String, dynamic>;
      final element = _read(r'e.$2', item, '$path[\${e.\$1}]');
      return "_list($expr, '$path').indexed.map((e) => $element).toList()";
    }
    if (_isClass(type)) return "$type.fromJson(_map($expr, '$path'))";
    if (_isEnum(type)) return "$type.fromJson(_as<String>($expr, '$path'))";
    if (type == 'Object') return "_literal($expr, '$path')";
    if (type == 'Object?') return expr;
    if (type == 'int') return "_int($expr, '$path')";
    return "_as<$type>($expr, '$path')";
  }

  String _write(String expr, Map<String, dynamic> s) {
    final type = _type(s);
    if (type.startsWith('List<')) {
      final item = s['items'] as Map<String, dynamic>;
      final inner = _write('e', item);
      return inner == 'e' ? expr : '[for (final e in $expr) $inner]';
    }
    if (_isClass(type) || _isEnum(type)) return '$expr.toJson()';
    return expr;
  }

  String _literal(Object? v) => v is String ? "'$v'" : '$v';

  List<_Field> _fields(Map<String, dynamic> s, {String? skip}) {
    final required = ((s['required'] as List?) ?? const [])
        .cast<String>()
        .toSet();
    return [
      for (final e in (s['properties'] as Map).cast<String, dynamic>().entries)
        if (e.key != skip)
          _Field(
            e.key,
            _unwrapNullable(e.value as Map<String, dynamic>),
            required: required.contains(e.key),
          ),
    ];
  }

  void _class(String name, Map<String, dynamic> s) {
    final variant = _variantOf[name];
    final constProp = variant?.$3 != null ? variant!.$2 : null;
    final fields = _fields(s, skip: constProp);
    final common = variant == null
        ? const <String>{}
        : _commonFields(variant.$1);
    _out.write(_doc(s['description']));
    _out.writeln(
      variant == null
          ? 'final class $name {'
          : 'final class $name extends ${variant.$1} {',
    );
    if (fields.isEmpty) {
      _out.writeln('  const $name();');
    } else {
      _out.writeln('  const $name({');
      for (final f in fields) {
        _out.writeln(
          f.nullable
              ? '    this.${f.name},'
              : f.required
              ? '    required this.${f.name},'
              : '    this.${f.name} = ${_literal(f.defaultValue)},',
        );
      }
      _out.writeln('  });');
    }
    _out.writeln();
    _out.writeln(
      fields.isEmpty
          ? '  factory $name.fromJson(Map<String, Object?> json) => const $name('
          : '  factory $name.fromJson(Map<String, Object?> json) => $name(',
    );
    for (final f in fields) {
      final read = _read("json['${f.json}']", f.schema, f.json);
      if (f.required || _type(f.schema) == 'Object?') {
        _out.writeln('    ${f.name}: $read,');
      } else {
        final fallback = f.nullable ? 'null' : _literal(f.defaultValue);
        _out.writeln(
          "    ${f.name}: json['${f.json}'] == null ? $fallback : $read,",
        );
      }
    }
    _out.writeln('  );');
    for (final f in fields) {
      _out.writeln();
      _out.write(_doc(f.schema['description'], indent: '  '));
      if (common.contains(f.json)) _out.writeln('  @override');
      final type = _type(f.schema);
      final optional = f.nullable && !type.endsWith('?') ? '?' : '';
      _out.writeln('  final $type$optional ${f.name};');
    }
    if (constProp != null) {
      _out.writeln();
      _out.writeln('  @override');
      _out.writeln("  String get ${_camel(constProp)} => '${variant!.$3}';");
    }
    _out.writeln();
    if (variant != null) _out.writeln('  @override');
    _out.writeln('  Map<String, Object?> toJson() => {');
    if (constProp != null) {
      _out.writeln("    '$constProp': ${_camel(constProp)},");
    }
    for (final f in fields) {
      if (!f.nullable) {
        _out.writeln("    '${f.json}': ${_write(f.name, f.schema)},");
        continue;
      }
      final type = _type(f.schema);
      if (type.startsWith('List<')) {
        throw UnsupportedError('optional list ${f.json}');
      }
      final value = _isClass(type) || _isEnum(type)
          ? '${f.name}?.toJson()'
          : f.name;
      _out.writeln("    '${f.json}': ?$value,");
    }
    _out.writeln('  };');
    _out.writeln('}');
    _out.writeln();
  }

  /// Properties all variants of a union declare with the same type.
  Set<String> _commonFields(String union) {
    final variants = _variants(defs[union] as Map<String, dynamic>);
    final constProp = _constProp(variants);
    final first = _props(variants.first);
    return {
      for (final p in first.keys)
        if (p != constProp &&
            variants.every((v) {
              final other = _props(v)[p] as Map<String, dynamic>?;
              return other != null &&
                  _type(other) == _type(first[p] as Map<String, dynamic>);
            }))
          p,
    };
  }

  void _union(String name, Map<String, dynamic> s) {
    final variants = _variants(s);
    final constProp = _constProp(variants);
    _out.write(_doc(s['description']));
    _out.writeln('sealed class $name {');
    _out.writeln('  const $name();');
    _out.writeln();
    _out.writeln('  factory $name.fromJson(Map<String, Object?> json) {');
    if (constProp != null) {
      _out.writeln("    return switch (json['$constProp']) {");
      for (final v in variants) {
        _out.writeln("      '${_variantOf[v]!.$3}' => $v.fromJson(json),");
      }
      _out.writeln(
        "      final other => throw FormatException('$constProp: unknown value \$other'),",
      );
      _out.writeln('    };');
    } else {
      final keys = {for (final v in variants) _variantOf[v]!.$2!: v};
      _out.writeln('    final present = [');
      _out.writeln(
        '      for (final k in const [${keys.keys.map((k) => "'$k'").join(', ')}])',
      );
      _out.writeln('        if (json.containsKey(k)) k,');
      _out.writeln('    ];');
      _out.writeln('    if (present.length != 1) {');
      _out.writeln(
        "      throw FormatException('$name: expected exactly one of ${keys.keys.join(', ')}');",
      );
      _out.writeln('    }');
      _out.writeln('    return switch (present.single) {');
      for (final e in keys.entries) {
        _out.writeln("      '${e.key}' => ${e.value}.fromJson(json),");
      }
      _out.writeln("      _ => throw StateError('unreachable'),");
      _out.writeln('    };');
    }
    _out.writeln('  }');
    if (constProp != null) {
      _out.writeln();
      _out.writeln('  String get ${_camel(constProp)};');
    }
    final first = _props(variants.first);
    for (final p in _commonFields(name)) {
      final f = _Field(
        p,
        first[p] as Map<String, dynamic>,
        required: ((defs[variants.first] as Map)['required'] as List).contains(
          p,
        ),
      );
      _out.writeln();
      _out.writeln(
        '  ${_type(f.schema)}${f.nullable ? '?' : ''} get ${f.name};',
      );
    }
    _out.writeln();
    _out.writeln('  Map<String, Object?> toJson();');
    _out.writeln('}');
    _out.writeln();
  }

  void _enum(String name, Map<String, dynamic> s) {
    final values = (s['enum'] as List).cast<String>();
    _out.write(_doc(s['description']));
    _out.writeln('enum $name {');
    _out.writeln(values.map((v) => "  ${_camel(v)}('$v')").join(',\n'));
    _out.writeln('  ;');
    _out.writeln();
    _out.writeln('  const $name(this.json);');
    _out.writeln();
    _out.writeln(
      '  factory $name.fromJson(String value) => values.firstWhere(',
    );
    _out.writeln('    (e) => e.json == value,');
    _out.writeln(
      "    orElse: () => throw FormatException('$name: unknown value \$value'),",
    );
    _out.writeln('  );');
    _out.writeln();
    _out.writeln('  final String json;');
    _out.writeln();
    _out.writeln('  String toJson() => json;');
    _out.writeln('}');
    _out.writeln();
  }
}

const _helpers = r'''
T _as<T>(Object? value, String path) {
  if (value is T) return value;
  throw FormatException('$path: expected $T, got ${value.runtimeType}');
}

// JSON does not tell 150 from 150.0, and the server accepts both, so a whole double is an int.
int _int(Object? value, String path) {
  if (value is double && value.isFinite && value == value.truncateToDouble()) {
    return value.toInt();
  }
  return _as<int>(value, path);
}

Map<String, Object?> _map(Object? value, String path) =>
    _as<Map<String, Object?>>(value, path);

List<Object?> _list(Object? value, String path) => _as<List<Object?>>(value, path);

Object _literal(Object? value, String path) {
  if (value is String || value is num || value is bool) return value!;
  if (value is List && value.every((e) => e is String || e is num || e is bool)) {
    return List<Object>.unmodifiable(value.cast<Object>());
  }
  throw FormatException('$path: expected a string, number, boolean or a list of them');
}
''';
