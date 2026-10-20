// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/visit-config.schema.json.
// Regenerate: fvm dart run tool/generate.dart (in packages/sfa_config).

// ignore_for_file: unused_element

/// Visit configuration of one published project version (RFC-2).
final class VisitConfig {
  const VisitConfig({
    required this.schemaVersion,
    required this.configVersion,
    required this.publishedAt,
    required this.currency,
    required this.templates,
  });

  factory VisitConfig.fromJson(Map<String, Object?> json) => VisitConfig(
    schemaVersion: _int(json['schema_version'], 'schema_version'),
    configVersion: _int(json['config_version'], 'config_version'),
    publishedAt: _as<String>(json['published_at'], 'published_at'),
    currency: _as<String>(json['currency'], 'currency'),
    templates: _list(json['templates'], 'templates').indexed
        .map((e) => Template.fromJson(_map(e.$2, 'templates[${e.$1}]')))
        .toList(),
  );

  /// Format version, see RFC-2 «Эволюция схемы».
  final int schemaVersion;

  /// Published version number of the project.
  final int configVersion;

  final String publishedAt;

  /// ISO 4217 code of money questions.
  final String currency;

  final List<Template> templates;

  Map<String, Object?> toJson() => {
    'schema_version': schemaVersion,
    'config_version': configVersion,
    'published_at': publishedAt,
    'currency': currency,
    'templates': [for (final e in templates) e.toJson()],
  };
}

final class Template {
  const Template({
    required this.key,
    required this.title,
    this.appliesTo,
    this.allowUnplanned = false,
    this.gps,
    this.duration,
    required this.blocks,
  });

  factory Template.fromJson(Map<String, Object?> json) => Template(
    key: _as<String>(json['key'], 'key'),
    title: _as<String>(json['title'], 'title'),
    appliesTo: json['applies_to'] == null
        ? null
        : Condition.fromJson(_map(json['applies_to'], 'applies_to')),
    allowUnplanned: json['allow_unplanned'] == null
        ? false
        : _as<bool>(json['allow_unplanned'], 'allow_unplanned'),
    gps: json['gps'] == null ? null : Gps.fromJson(_map(json['gps'], 'gps')),
    duration: json['duration'] == null
        ? null
        : Duration.fromJson(_map(json['duration'], 'duration')),
    blocks: _list(json['blocks'], 'blocks').indexed
        .map((e) => Block.fromJson(_map(e.$2, 'blocks[${e.$1}]')))
        .toList(),
  );

  final String key;

  final String title;

  final Condition? appliesTo;

  final bool allowUnplanned;

  final Gps? gps;

  final Duration? duration;

  final List<Block> blocks;

  Map<String, Object?> toJson() => {
    'key': key,
    'title': title,
    'applies_to': ?appliesTo?.toJson(),
    'allow_unplanned': allowUnplanned,
    'gps': ?gps?.toJson(),
    'duration': ?duration?.toJson(),
    'blocks': [for (final e in blocks) e.toJson()],
  };
}

final class Gps {
  const Gps({required this.required, this.radiusM});

  factory Gps.fromJson(Map<String, Object?> json) => Gps(
    required: _as<bool>(json['required'], 'required'),
    radiusM: json['radius_m'] == null
        ? null
        : _int(json['radius_m'], 'radius_m'),
  );

  final bool required;

  /// Geofence radius of the template; the outlet's own radius takes precedence, 150 m when neither has one (ADR-0040).
  final int? radiusM;

  Map<String, Object?> toJson() => {'required': required, 'radius_m': ?radiusM};
}

final class Duration {
  const Duration({this.minMinutes, this.maxMinutes});

  factory Duration.fromJson(Map<String, Object?> json) => Duration(
    minMinutes: json['min_minutes'] == null
        ? null
        : _int(json['min_minutes'], 'min_minutes'),
    maxMinutes: json['max_minutes'] == null
        ? null
        : _int(json['max_minutes'], 'max_minutes'),
  );

  final int? minMinutes;

  final int? maxMinutes;

  Map<String, Object?> toJson() => {
    'min_minutes': ?minMinutes,
    'max_minutes': ?maxMinutes,
  };
}

final class Block {
  const Block({
    required this.key,
    required this.title,
    this.required = false,
    this.visibleIf,
    required this.repeat,
    required this.questions,
  });

  factory Block.fromJson(Map<String, Object?> json) => Block(
    key: _as<String>(json['key'], 'key'),
    title: _as<String>(json['title'], 'title'),
    required: json['required'] == null
        ? false
        : _as<bool>(json['required'], 'required'),
    visibleIf: json['visible_if'] == null
        ? null
        : Condition.fromJson(_map(json['visible_if'], 'visible_if')),
    repeat: Repeat.fromJson(_map(json['repeat'], 'repeat')),
    questions: _list(json['questions'], 'questions').indexed
        .map((e) => Question.fromJson(_map(e.$2, 'questions[${e.$1}]')))
        .toList(),
  );

  final String key;

  final String title;

  final bool required;

  final Condition? visibleIf;

  final Repeat repeat;

  final List<Question> questions;

  Map<String, Object?> toJson() => {
    'key': key,
    'title': title,
    'required': required,
    'visible_if': ?visibleIf?.toJson(),
    'repeat': repeat.toJson(),
    'questions': [for (final e in questions) e.toJson()],
  };
}

sealed class Repeat {
  const Repeat();

  factory Repeat.fromJson(Map<String, Object?> json) {
    return switch (json['mode']) {
      'single' => RepeatSingle.fromJson(json),
      'per_product' => RepeatPerProduct.fromJson(json),
      final other => throw FormatException('mode: unknown value $other'),
    };
  }

  String get mode;

  Map<String, Object?> toJson();
}

final class RepeatSingle extends Repeat {
  const RepeatSingle();

  factory RepeatSingle.fromJson(Map<String, Object?> json) =>
      const RepeatSingle();

  @override
  String get mode => 'single';

  @override
  Map<String, Object?> toJson() => {'mode': mode};
}

final class RepeatPerProduct extends Repeat {
  const RepeatPerProduct({required this.productList, this.productFilter});

  factory RepeatPerProduct.fromJson(Map<String, Object?> json) =>
      RepeatPerProduct(
        productList: _as<String>(json['product_list'], 'product_list'),
        productFilter: json['product_filter'] == null
            ? null
            : Condition.fromJson(
                _map(json['product_filter'], 'product_filter'),
              ),
      );

  final String productList;

  final Condition? productFilter;

  @override
  String get mode => 'per_product';

  @override
  Map<String, Object?> toJson() => {
    'mode': mode,
    'product_list': productList,
    'product_filter': ?productFilter?.toJson(),
  };
}

sealed class Question {
  const Question();

  factory Question.fromJson(Map<String, Object?> json) {
    return switch (json['type']) {
      'boolean' => BooleanQuestion.fromJson(json),
      'number' => NumberQuestion.fromJson(json),
      'money' => MoneyQuestion.fromJson(json),
      'text' => TextQuestion.fromJson(json),
      'select' => SelectQuestion.fromJson(json),
      'multiselect' => MultiselectQuestion.fromJson(json),
      'photo' => PhotoQuestion.fromJson(json),
      'date' => DateQuestion.fromJson(json),
      'daterange' => DaterangeQuestion.fromJson(json),
      final other => throw FormatException('type: unknown value $other'),
    };
  }

  String get type;

  String get key;

  String get label;

  String? get hint;

  bool get required;

  Condition? get visibleIf;

  Map<String, Object?> toJson();
}

final class Option {
  const Option({required this.key, required this.label});

  factory Option.fromJson(Map<String, Object?> json) => Option(
    key: _as<String>(json['key'], 'key'),
    label: _as<String>(json['label'], 'label'),
  );

  final String key;

  final String label;

  Map<String, Object?> toJson() => {'key': key, 'label': label};
}

final class BooleanQuestion extends Question {
  const BooleanQuestion({
    required this.key,
    required this.label,
    this.hint,
    this.required = false,
    this.visibleIf,
  });

  factory BooleanQuestion.fromJson(Map<String, Object?> json) =>
      BooleanQuestion(
        key: _as<String>(json['key'], 'key'),
        label: _as<String>(json['label'], 'label'),
        hint: json['hint'] == null ? null : _as<String>(json['hint'], 'hint'),
        required: json['required'] == null
            ? false
            : _as<bool>(json['required'], 'required'),
        visibleIf: json['visible_if'] == null
            ? null
            : Condition.fromJson(_map(json['visible_if'], 'visible_if')),
      );

  @override
  final String key;

  @override
  final String label;

  @override
  final String? hint;

  @override
  final bool required;

  @override
  final Condition? visibleIf;

  @override
  String get type => 'boolean';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'key': key,
    'label': label,
    'hint': ?hint,
    'required': required,
    'visible_if': ?visibleIf?.toJson(),
  };
}

final class NumberQuestion extends Question {
  const NumberQuestion({
    required this.key,
    required this.label,
    this.hint,
    this.required = false,
    this.visibleIf,
    this.min,
    this.max,
    this.integer = false,
    this.unit,
  });

  factory NumberQuestion.fromJson(Map<String, Object?> json) => NumberQuestion(
    key: _as<String>(json['key'], 'key'),
    label: _as<String>(json['label'], 'label'),
    hint: json['hint'] == null ? null : _as<String>(json['hint'], 'hint'),
    required: json['required'] == null
        ? false
        : _as<bool>(json['required'], 'required'),
    visibleIf: json['visible_if'] == null
        ? null
        : Condition.fromJson(_map(json['visible_if'], 'visible_if')),
    min: json['min'] == null ? null : _as<num>(json['min'], 'min'),
    max: json['max'] == null ? null : _as<num>(json['max'], 'max'),
    integer: json['integer'] == null
        ? false
        : _as<bool>(json['integer'], 'integer'),
    unit: json['unit'] == null ? null : _as<String>(json['unit'], 'unit'),
  );

  @override
  final String key;

  @override
  final String label;

  @override
  final String? hint;

  @override
  final bool required;

  @override
  final Condition? visibleIf;

  final num? min;

  final num? max;

  final bool integer;

  final String? unit;

  @override
  String get type => 'number';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'key': key,
    'label': label,
    'hint': ?hint,
    'required': required,
    'visible_if': ?visibleIf?.toJson(),
    'min': ?min,
    'max': ?max,
    'integer': integer,
    'unit': ?unit,
  };
}

final class MoneyQuestion extends Question {
  const MoneyQuestion({
    required this.key,
    required this.label,
    this.hint,
    this.required = false,
    this.visibleIf,
    this.min,
    this.max,
  });

  factory MoneyQuestion.fromJson(Map<String, Object?> json) => MoneyQuestion(
    key: _as<String>(json['key'], 'key'),
    label: _as<String>(json['label'], 'label'),
    hint: json['hint'] == null ? null : _as<String>(json['hint'], 'hint'),
    required: json['required'] == null
        ? false
        : _as<bool>(json['required'], 'required'),
    visibleIf: json['visible_if'] == null
        ? null
        : Condition.fromJson(_map(json['visible_if'], 'visible_if')),
    min: json['min'] == null ? null : _as<String>(json['min'], 'min'),
    max: json['max'] == null ? null : _as<String>(json['max'], 'max'),
  );

  @override
  final String key;

  @override
  final String label;

  @override
  final String? hint;

  @override
  final bool required;

  @override
  final Condition? visibleIf;

  final String? min;

  final String? max;

  @override
  String get type => 'money';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'key': key,
    'label': label,
    'hint': ?hint,
    'required': required,
    'visible_if': ?visibleIf?.toJson(),
    'min': ?min,
    'max': ?max,
  };
}

final class TextQuestion extends Question {
  const TextQuestion({
    required this.key,
    required this.label,
    this.hint,
    this.required = false,
    this.visibleIf,
    this.maxLength,
    this.multiline = false,
  });

  factory TextQuestion.fromJson(Map<String, Object?> json) => TextQuestion(
    key: _as<String>(json['key'], 'key'),
    label: _as<String>(json['label'], 'label'),
    hint: json['hint'] == null ? null : _as<String>(json['hint'], 'hint'),
    required: json['required'] == null
        ? false
        : _as<bool>(json['required'], 'required'),
    visibleIf: json['visible_if'] == null
        ? null
        : Condition.fromJson(_map(json['visible_if'], 'visible_if')),
    maxLength: json['max_length'] == null
        ? null
        : _int(json['max_length'], 'max_length'),
    multiline: json['multiline'] == null
        ? false
        : _as<bool>(json['multiline'], 'multiline'),
  );

  @override
  final String key;

  @override
  final String label;

  @override
  final String? hint;

  @override
  final bool required;

  @override
  final Condition? visibleIf;

  final int? maxLength;

  final bool multiline;

  @override
  String get type => 'text';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'key': key,
    'label': label,
    'hint': ?hint,
    'required': required,
    'visible_if': ?visibleIf?.toJson(),
    'max_length': ?maxLength,
    'multiline': multiline,
  };
}

final class SelectQuestion extends Question {
  const SelectQuestion({
    required this.key,
    required this.label,
    this.hint,
    this.required = false,
    this.visibleIf,
    required this.options,
  });

  factory SelectQuestion.fromJson(Map<String, Object?> json) => SelectQuestion(
    key: _as<String>(json['key'], 'key'),
    label: _as<String>(json['label'], 'label'),
    hint: json['hint'] == null ? null : _as<String>(json['hint'], 'hint'),
    required: json['required'] == null
        ? false
        : _as<bool>(json['required'], 'required'),
    visibleIf: json['visible_if'] == null
        ? null
        : Condition.fromJson(_map(json['visible_if'], 'visible_if')),
    options: _list(json['options'], 'options').indexed
        .map((e) => Option.fromJson(_map(e.$2, 'options[${e.$1}]')))
        .toList(),
  );

  @override
  final String key;

  @override
  final String label;

  @override
  final String? hint;

  @override
  final bool required;

  @override
  final Condition? visibleIf;

  final List<Option> options;

  @override
  String get type => 'select';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'key': key,
    'label': label,
    'hint': ?hint,
    'required': required,
    'visible_if': ?visibleIf?.toJson(),
    'options': [for (final e in options) e.toJson()],
  };
}

final class MultiselectQuestion extends Question {
  const MultiselectQuestion({
    required this.key,
    required this.label,
    this.hint,
    this.required = false,
    this.visibleIf,
    required this.options,
    this.minSelected,
    this.maxSelected,
  });

  factory MultiselectQuestion.fromJson(Map<String, Object?> json) =>
      MultiselectQuestion(
        key: _as<String>(json['key'], 'key'),
        label: _as<String>(json['label'], 'label'),
        hint: json['hint'] == null ? null : _as<String>(json['hint'], 'hint'),
        required: json['required'] == null
            ? false
            : _as<bool>(json['required'], 'required'),
        visibleIf: json['visible_if'] == null
            ? null
            : Condition.fromJson(_map(json['visible_if'], 'visible_if')),
        options: _list(json['options'], 'options').indexed
            .map((e) => Option.fromJson(_map(e.$2, 'options[${e.$1}]')))
            .toList(),
        minSelected: json['min_selected'] == null
            ? null
            : _int(json['min_selected'], 'min_selected'),
        maxSelected: json['max_selected'] == null
            ? null
            : _int(json['max_selected'], 'max_selected'),
      );

  @override
  final String key;

  @override
  final String label;

  @override
  final String? hint;

  @override
  final bool required;

  @override
  final Condition? visibleIf;

  final List<Option> options;

  final int? minSelected;

  final int? maxSelected;

  @override
  String get type => 'multiselect';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'key': key,
    'label': label,
    'hint': ?hint,
    'required': required,
    'visible_if': ?visibleIf?.toJson(),
    'options': [for (final e in options) e.toJson()],
    'min_selected': ?minSelected,
    'max_selected': ?maxSelected,
  };
}

final class PhotoQuestion extends Question {
  const PhotoQuestion({
    required this.key,
    required this.label,
    this.hint,
    this.required = false,
    this.visibleIf,
    this.minCount,
    this.maxCount,
    this.allowGallery = false,
  });

  factory PhotoQuestion.fromJson(Map<String, Object?> json) => PhotoQuestion(
    key: _as<String>(json['key'], 'key'),
    label: _as<String>(json['label'], 'label'),
    hint: json['hint'] == null ? null : _as<String>(json['hint'], 'hint'),
    required: json['required'] == null
        ? false
        : _as<bool>(json['required'], 'required'),
    visibleIf: json['visible_if'] == null
        ? null
        : Condition.fromJson(_map(json['visible_if'], 'visible_if')),
    minCount: json['min_count'] == null
        ? null
        : _int(json['min_count'], 'min_count'),
    maxCount: json['max_count'] == null
        ? null
        : _int(json['max_count'], 'max_count'),
    allowGallery: json['allow_gallery'] == null
        ? false
        : _as<bool>(json['allow_gallery'], 'allow_gallery'),
  );

  @override
  final String key;

  @override
  final String label;

  @override
  final String? hint;

  @override
  final bool required;

  @override
  final Condition? visibleIf;

  final int? minCount;

  final int? maxCount;

  final bool allowGallery;

  @override
  String get type => 'photo';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'key': key,
    'label': label,
    'hint': ?hint,
    'required': required,
    'visible_if': ?visibleIf?.toJson(),
    'min_count': ?minCount,
    'max_count': ?maxCount,
    'allow_gallery': allowGallery,
  };
}

final class DateQuestion extends Question {
  const DateQuestion({
    required this.key,
    required this.label,
    this.hint,
    this.required = false,
    this.visibleIf,
    this.min,
    this.max,
  });

  factory DateQuestion.fromJson(Map<String, Object?> json) => DateQuestion(
    key: _as<String>(json['key'], 'key'),
    label: _as<String>(json['label'], 'label'),
    hint: json['hint'] == null ? null : _as<String>(json['hint'], 'hint'),
    required: json['required'] == null
        ? false
        : _as<bool>(json['required'], 'required'),
    visibleIf: json['visible_if'] == null
        ? null
        : Condition.fromJson(_map(json['visible_if'], 'visible_if')),
    min: json['min'] == null ? null : _as<String>(json['min'], 'min'),
    max: json['max'] == null ? null : _as<String>(json['max'], 'max'),
  );

  @override
  final String key;

  @override
  final String label;

  @override
  final String? hint;

  @override
  final bool required;

  @override
  final Condition? visibleIf;

  final String? min;

  final String? max;

  @override
  String get type => 'date';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'key': key,
    'label': label,
    'hint': ?hint,
    'required': required,
    'visible_if': ?visibleIf?.toJson(),
    'min': ?min,
    'max': ?max,
  };
}

final class DaterangeQuestion extends Question {
  const DaterangeQuestion({
    required this.key,
    required this.label,
    this.hint,
    this.required = false,
    this.visibleIf,
    this.min,
    this.max,
    this.maxDays,
  });

  factory DaterangeQuestion.fromJson(Map<String, Object?> json) =>
      DaterangeQuestion(
        key: _as<String>(json['key'], 'key'),
        label: _as<String>(json['label'], 'label'),
        hint: json['hint'] == null ? null : _as<String>(json['hint'], 'hint'),
        required: json['required'] == null
            ? false
            : _as<bool>(json['required'], 'required'),
        visibleIf: json['visible_if'] == null
            ? null
            : Condition.fromJson(_map(json['visible_if'], 'visible_if')),
        min: json['min'] == null ? null : _as<String>(json['min'], 'min'),
        max: json['max'] == null ? null : _as<String>(json['max'], 'max'),
        maxDays: json['max_days'] == null
            ? null
            : _int(json['max_days'], 'max_days'),
      );

  @override
  final String key;

  @override
  final String label;

  @override
  final String? hint;

  @override
  final bool required;

  @override
  final Condition? visibleIf;

  final String? min;

  final String? max;

  final int? maxDays;

  @override
  String get type => 'daterange';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'key': key,
    'label': label,
    'hint': ?hint,
    'required': required,
    'visible_if': ?visibleIf?.toJson(),
    'min': ?min,
    'max': ?max,
    'max_days': ?maxDays,
  };
}

sealed class Condition {
  const Condition();

  factory Condition.fromJson(Map<String, Object?> json) {
    final present = [
      for (final k in const ['q', 'attr', 'product_attr', 'all', 'any', 'not'])
        if (json.containsKey(k)) k,
    ];
    if (present.length != 1) {
      throw FormatException(
        'Condition: expected exactly one of q, attr, product_attr, all, any, not',
      );
    }
    return switch (present.single) {
      'q' => QuestionCompare.fromJson(json),
      'attr' => OutletAttrCompare.fromJson(json),
      'product_attr' => ProductAttrCompare.fromJson(json),
      'all' => AllCondition.fromJson(json),
      'any' => AnyCondition.fromJson(json),
      'not' => NotCondition.fromJson(json),
      _ => throw StateError('unreachable'),
    };
  }

  Map<String, Object?> toJson();
}

enum Op {
  eq('eq'),
  neq('neq'),
  inValue('in'),
  nin('nin'),
  gt('gt'),
  gte('gte'),
  lt('lt'),
  lte('lte'),
  contains('contains'),
  answered('answered'),
  notAnswered('not_answered');

  const Op(this.json);

  factory Op.fromJson(String value) => values.firstWhere(
    (e) => e.json == value,
    orElse: () => throw FormatException('Op: unknown value $value'),
  );

  final String json;

  String toJson() => json;
}

final class QuestionCompare extends Condition {
  const QuestionCompare({required this.q, required this.op, this.value});

  factory QuestionCompare.fromJson(Map<String, Object?> json) =>
      QuestionCompare(
        q: _as<String>(json['q'], 'q'),
        op: Op.fromJson(_as<String>(json['op'], 'op')),
        value: json['value'] == null ? null : _literal(json['value'], 'value'),
      );

  final String q;

  final Op op;

  final Object? value;

  @override
  Map<String, Object?> toJson() => {'q': q, 'op': op.toJson(), 'value': ?value};
}

final class OutletAttrCompare extends Condition {
  const OutletAttrCompare({required this.attr, required this.op, this.value});

  factory OutletAttrCompare.fromJson(Map<String, Object?> json) =>
      OutletAttrCompare(
        attr: _as<String>(json['attr'], 'attr'),
        op: Op.fromJson(_as<String>(json['op'], 'op')),
        value: json['value'] == null ? null : _literal(json['value'], 'value'),
      );

  final String attr;

  final Op op;

  final Object? value;

  @override
  Map<String, Object?> toJson() => {
    'attr': attr,
    'op': op.toJson(),
    'value': ?value,
  };
}

final class ProductAttrCompare extends Condition {
  const ProductAttrCompare({
    required this.productAttr,
    required this.op,
    this.value,
  });

  factory ProductAttrCompare.fromJson(Map<String, Object?> json) =>
      ProductAttrCompare(
        productAttr: _as<String>(json['product_attr'], 'product_attr'),
        op: Op.fromJson(_as<String>(json['op'], 'op')),
        value: json['value'] == null ? null : _literal(json['value'], 'value'),
      );

  final String productAttr;

  final Op op;

  final Object? value;

  @override
  Map<String, Object?> toJson() => {
    'product_attr': productAttr,
    'op': op.toJson(),
    'value': ?value,
  };
}

final class AllCondition extends Condition {
  const AllCondition({required this.all});

  factory AllCondition.fromJson(Map<String, Object?> json) => AllCondition(
    all: _list(json['all'], 'all').indexed
        .map((e) => Condition.fromJson(_map(e.$2, 'all[${e.$1}]')))
        .toList(),
  );

  final List<Condition> all;

  @override
  Map<String, Object?> toJson() => {
    'all': [for (final e in all) e.toJson()],
  };
}

final class AnyCondition extends Condition {
  const AnyCondition({required this.any});

  factory AnyCondition.fromJson(Map<String, Object?> json) => AnyCondition(
    any: _list(json['any'], 'any').indexed
        .map((e) => Condition.fromJson(_map(e.$2, 'any[${e.$1}]')))
        .toList(),
  );

  final List<Condition> any;

  @override
  Map<String, Object?> toJson() => {
    'any': [for (final e in any) e.toJson()],
  };
}

final class NotCondition extends Condition {
  const NotCondition({required this.notValue});

  factory NotCondition.fromJson(Map<String, Object?> json) =>
      NotCondition(notValue: Condition.fromJson(_map(json['not'], 'not')));

  final Condition notValue;

  @override
  Map<String, Object?> toJson() => {'not': notValue.toJson()};
}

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

List<Object?> _list(Object? value, String path) =>
    _as<List<Object?>>(value, path);

Object _literal(Object? value, String path) {
  if (value is String || value is num || value is bool) return value!;
  if (value is List &&
      value.every((e) => e is String || e is num || e is bool)) {
    return List<Object>.unmodifiable(value.cast<Object>());
  }
  throw FormatException(
    '$path: expected a string, number, boolean or a list of them',
  );
}
