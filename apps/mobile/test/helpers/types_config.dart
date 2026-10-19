import 'dart:convert';

/// A config of task 2.12 with every question type but `per_product` and conditions (S2-4, S2-6):
/// «Promo period» only after «Yes» to «Promo present?», block «Hyper» only at `channel = hyper`.
String typesConfig() => jsonEncode({
  'schema_version': 1,
  'config_version': 1,
  'published_at': '2026-10-19T00:00:00Z',
  'currency': 'PLN',
  'templates': [
    {
      'key': 'types_visit',
      'title': 'Types visit',
      'allow_unplanned': true,
      'blocks': [
        {
          'key': 'main',
          'title': 'Main',
          'required': true,
          'repeat': {'mode': 'single'},
          'questions': [
            {
              'key': 'promo_present',
              'type': 'boolean',
              'label': 'Promo present?',
              'required': true,
            },
            {
              'key': 'promo_period',
              'type': 'daterange',
              'label': 'Promo period',
              'required': true,
              'min': '-30d',
              'max_days': 31,
              'visible_if': {'q': 'promo_present', 'op': 'eq', 'value': true},
            },
            {
              'key': 'promo_photo',
              'type': 'photo',
              'label': 'Promo photo',
              'allow_gallery': true,
              'max_count': 2,
              'visible_if': {'q': 'promo_present', 'op': 'eq', 'value': true},
            },
            {
              'key': 'facings',
              'type': 'number',
              'label': 'Facings',
              'required': true,
              'integer': true,
              'min': 0,
              'max': 50,
            },
            {
              'key': 'weight',
              'type': 'number',
              'label': 'Weight',
              'unit': 'kg',
            },
            {
              'key': 'price',
              'type': 'money',
              'label': 'Price',
              'required': true,
              'min': '0.01',
            },
            {'key': 'note', 'type': 'text', 'label': 'Note', 'max_length': 10},
            {
              'key': 'comment',
              'type': 'text',
              'label': 'Comment',
              'multiline': true,
            },
            {
              'key': 'reason',
              'type': 'select',
              'label': 'Reason',
              'options': [
                for (final k in ['a', 'b', 'c'])
                  {'key': k, 'label': 'Reason $k'},
              ],
            },
            {
              'key': 'brand',
              'type': 'select',
              'label': 'Brand',
              'options': [
                for (var i = 1; i <= 7; i++)
                  {'key': 'b$i', 'label': 'Brand $i'},
              ],
            },
            {
              'key': 'features',
              'type': 'multiselect',
              'label': 'Features',
              'required': true,
              'min_selected': 2,
              'options': [
                for (final k in ['x', 'y', 'z'])
                  {'key': k, 'label': 'Feature $k'},
              ],
            },
            {
              'key': 'audit_date',
              'type': 'date',
              'label': 'Audit date',
              'min': '-7d',
              'max': '+0d',
            },
          ],
        },
        {
          'key': 'hyper',
          'title': 'Hyper',
          'required': true,
          'visible_if': {'attr': 'channel', 'op': 'eq', 'value': 'hyper'},
          'repeat': {'mode': 'single'},
          'questions': [
            {
              'key': 'endcap',
              'type': 'boolean',
              'label': 'Endcap?',
              'required': true,
            },
          ],
        },
      ],
    },
  ],
});
