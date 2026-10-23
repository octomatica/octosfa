import 'package:flutter/material.dart';
import 'package:sfa_config/sfa_config.dart' show Template;

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart';
import '../../data/field_data.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/task_badge.dart';
import '../../ui/widgets/test_id.dart';
import '../team/task_form_screen.dart';
import '../visit/start_visit.dart';
import '../visit/visit_screen.dart';

/// «Outlets» (RFC-4): the outlets assigned to the worker with a search and the mark of open tasks;
/// an outlet's card starts a visit outside the plan (S1-4). A supervisor switches between their own
/// outlets and the team's: a visit starts only at an own one, a task at any (ADR-0059 p. 3).
class OutletsTab extends StatefulWidget {
  const OutletsTab({
    super.key,
    required this.session,
    required this.work,
    required this.onRefresh,
    this.onCompleted,
    this.onVisitClosed,
    this.supervisor = false,
    this.onTaskSaved,
  });

  final Session session;
  final FieldWork work;
  final Future<void> Function() onRefresh;
  final Future<void> Function()? onCompleted;

  /// The visit screen closed (after [onCompleted], if it finished).
  final Future<void> Function()? onVisitClosed;

  /// The user is a supervisor: «Mine / Team» and «New task» on the cards.
  final bool supervisor;

  /// A task was set from an outlet's card: send it now.
  final Future<void> Function()? onTaskSaved;

  @override
  State<OutletsTab> createState() => _OutletsTabState();
}

class _OutletsTabState extends State<OutletsTab> {
  late final Stream<List<OutletRow>> _outlets = widget.work.data.watchOutlets();

  /// A supervisor sees the team's outlets instead of their own.
  bool _team = false;
  late final Stream<Map<String, List<DateTime>>> _tasks = widget.work.data
      .watchOpenTasks(widget.session.user.id);
  String _query = '';

  bool _matches(OutletRow o) {
    final q = _query.trim().toLowerCase();
    if (q.isEmpty) return true;
    return [
      o.name,
      o.externalCode,
      o.address,
      o.city,
    ].any((f) => f != null && f.toLowerCase().contains(q));
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<List<OutletRow>>(
    stream: _outlets,
    builder: (context, snapshot) => StreamBuilder<Map<String, List<DateTime>>>(
      stream: _tasks,
      builder: (context, tasks) => _list(context, snapshot.data, tasks.data),
    ),
  );

  Widget _list(
    BuildContext context,
    List<OutletRow>? all,
    Map<String, List<DateTime>>? tasks,
  ) {
    final now = widget.work.clock();
    final team = widget.supervisor && _team;
    final shown = all?.where((o) => o.own != team && _matches(o)).toList();
    return RefreshIndicator.adaptive(
      onRefresh: widget.onRefresh,
      child: ListView(
        key: const Key('outlets.list'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(SfaSpacing.l),
        children: [
          TextField(
            key: const Key('outlets.search'),
            decoration: const InputDecoration(
              prefixIcon: Icon(Icons.search),
              hintText: 'Name, code or address',
            ),
            textInputAction: TextInputAction.search,
            onChanged: (v) => setState(() => _query = v),
          ),
          const SizedBox(height: SfaSpacing.m),
          if (widget.supervisor) ...[
            SegmentedButton<bool>(
              key: const Key('outlets.scope'),
              segments: const [
                ButtonSegment(value: false, label: Text('My outlets')),
                ButtonSegment(value: true, label: Text('Team')),
              ],
              selected: {_team},
              onSelectionChanged: (s) => setState(() => _team = s.first),
            ),
            const SizedBox(height: SfaSpacing.m),
          ],
          if (all != null && all.isEmpty)
            const Text(
              'No outlets yet. They arrive with the next sync: pull down '
              'to sync now.',
            )
          else if (shown != null && shown.isEmpty)
            const Text('No outlet matches the search.'),
          for (final o in shown ?? const <OutletRow>[])
            Padding(
              padding: const EdgeInsets.only(bottom: SfaSpacing.s),
              child: Card(
                child: TestId(
                  'outlet.${o.id}',
                  child: ListTile(
                    key: Key('outlet.${o.id}'),
                    minTileHeight: SfaSize.listRow,
                    title: Text(o.name),
                    subtitle: _subtitle(
                      [
                        o.address,
                        o.city,
                      ].whereType<String>().join(', ').ifEmpty(o.externalCode),
                      openTaskCount(tasks?[o.id], now),
                      Key('outlet.${o.id}.tasks'),
                    ),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => openOutlet(
                      context,
                      session: widget.session,
                      work: widget.work,
                      outlet: o,
                      onCompleted: widget.onCompleted,
                      onVisitClosed: widget.onVisitClosed,
                      onTaskSaved: widget.supervisor
                          ? widget.onTaskSaved
                          : null,
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _subtitle(String line, int tasks, Key badge) => tasks == 0
      ? Text(line)
      : Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(line),
            TaskBadge(key: badge, count: tasks),
          ],
        );
}

/// Opens the card of [outlet] and then the visit it starts or continues (RFC-4 «Начало визита»):
/// from «Outlets», from a planned visit of «My day» and from a marker of the day map, whose card
/// also has «Navigate» ([navigate], RFC-4 «Карта дня»).
Future<void> openOutlet(
  BuildContext context, {
  required Session session,
  required FieldWork work,
  required OutletRow outlet,
  Future<void> Function()? onCompleted,
  Future<void> Function()? onVisitClosed,
  Future<void> Function()? onTaskSaved,
  bool navigate = false,
}) async {
  final draft = await work.data.draftOf(session.user.id);
  final config = await work.data.currentConfig(session.project.id);
  final plan = await todaysPlan(
    work.data,
    session.user.id,
    outlet,
    work.clock(),
  );
  final templates = config == null
      ? const <Template>[]
      : availableTemplates(config, outlet, plan: plan);
  final notReady = <String>{
    for (final t in templates)
      if (!await skuReady(work.data, config!, t, outlet)) t.key,
  };
  final updateRequired = await work.data.appUpdateRequired();
  final supervisor = await work.team?.isSupervisor() ?? false;
  if (!context.mounted) return;
  final visitId = await showModalBottomSheet<String>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (_) => OutletSheet(
      session: session,
      work: work,
      outlet: outlet,
      draft: draft,
      config: config,
      templates: templates,
      notReady: notReady,
      planned: plan != null,
      updateRequired: updateRequired,
      navigate: navigate,
      newTask: supervisor
          ? () => openTaskForm(
              context,
              session: session,
              work: work,
              outletId: outlet.id,
              onSaved: onTaskSaved,
            )
          : null,
    ),
  );
  if (visitId != null && context.mounted) {
    await openVisit(context, work, visitId, onCompleted: onCompleted);
    await onVisitClosed?.call();
  }
}

extension on String {
  String ifEmpty(String other) => isEmpty ? other : this;
}

/// The card of an outlet with «Start visit» (RFC-4 «Начало визита»). Pops with the id of the visit
/// to open: a new one, or the one in progress.
class OutletSheet extends StatefulWidget {
  const OutletSheet({
    super.key,
    required this.session,
    required this.work,
    required this.outlet,
    required this.draft,
    required this.config,
    this.templates = const [],
    this.notReady = const {},
    this.planned = false,
    this.updateRequired = false,
    this.navigate = false,
    this.newTask,
  });

  final Session session;
  final FieldWork work;
  final OutletRow outlet;

  /// The visit in progress, if any; one at a time.
  final VisitRow? draft;
  final CurrentConfig? config;

  /// Templates available at the outlet ([availableTemplates]), in config order.
  final List<Template> templates;

  /// Keys of [templates] whose SKU data is not fully on the phone yet ([skuReady]).
  final Set<String> notReady;

  /// The outlet is in today's plan: the card says so (ADR-0045).
  final bool planned;

  /// This app is older than the minimum version: the visit in progress goes on, no new one starts
  /// (RFC-4 «Чего нет», ADR-0044).
  final bool updateRequired;

  /// «Navigate» under the actions: the phone's maps app with the way to the outlet (the day map,
  /// RFC-4 «Карта дня»). Only for an outlet with coordinates.
  final bool navigate;

  /// «New task» at this outlet (a supervisor, RFC-4 «Задачи»); null — not offered.
  final VoidCallback? newTask;

  @override
  State<OutletSheet> createState() => _OutletSheetState();
}

class _OutletSheetState extends State<OutletSheet> {
  bool _starting = false;
  late final Set<String> _notReady = {...widget.notReady};

  /// The start outside the geofence waiting for «Start anyway» (RFC-4, Г3).
  (Template, VisitStart)? _outside;

  Future<void> _start(Template template) async {
    setState(() => _starting = true);
    // A warning, not a stop: the camera keeps working (RFC-4 «Нехватка места»).
    final unsent = await widget.work.lowStorage(widget.session.user.id);
    if (unsent != null && mounted) await showLowStorageWarning(context, unsent);
    if (!mounted) return;
    final start = await locateStart(widget.work, widget.outlet, template);
    if (!mounted) return;
    if (start.warn) {
      setState(() {
        _starting = false;
        _outside = (template, start);
      });
      return;
    }
    await _create(template, start);
  }

  Future<void> _navigate() async {
    final outlet = widget.outlet;
    final opened = await widget.work.maps.navigate(
      outlet.latitude!,
      outlet.longitude!,
      outlet.name,
    );
    if (!opened && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          key: Key('outlet.navigate_failed'),
          content: Text('No maps app on the phone could open the way.'),
        ),
      );
    }
  }

  Future<void> _create(Template template, VisitStart start) async {
    setState(() {
      _starting = true;
      _outside = null;
    });
    final String id;
    try {
      id = await startVisit(
        widget.work,
        session: widget.session,
        outlet: widget.outlet,
        config: widget.config!,
        template: template,
        start: start,
      );
    } on SkuNotReady {
      // A sync changed the SKU data since the card opened (ADR-0033 p. 5).
      if (mounted) {
        setState(() {
          _starting = false;
          _notReady.add(template.key);
        });
      }
      return;
    }
    if (mounted) Navigator.of(context).pop(id);
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final outlet = widget.outlet;
    final draft = widget.draft;
    final config = widget.config;
    final templates = widget.templates;
    final List<Widget> actions;
    if (!outlet.own) {
      // A team outlet: the supervisor sets tasks here, visits are the team's (ADR-0056 p. 3).
      actions = const [
        Text(
          'An outlet of your team: visits here are done by your team.',
          key: Key('outlet.team'),
        ),
      ];
    } else if (draft != null) {
      final here = draft.outletId == outlet.id;
      actions = [
        if (!here)
          const Text('Finish the visit in progress before starting another.'),
        const SizedBox(height: SfaSpacing.m),
        FilledButton(
          key: const Key('outlet.continue'),
          onPressed: () => Navigator.of(context).pop(draft.id),
          child: Text(here ? 'Continue visit' : 'Open the visit in progress'),
        ),
      ];
    } else if (widget.updateRequired) {
      actions = const [
        Text(
          'Update the app to start new visits. This version is no longer '
          'supported.',
          key: Key('outlet.update_required'),
        ),
      ];
    } else if (config == null) {
      actions = const [
        Text(
          'The visit form has not reached the phone yet. Connect to the '
          'network and pull down to sync.',
          key: Key('outlet.no_config'),
        ),
      ];
    } else if (templates.isEmpty) {
      actions = const [
        Text('No visit form for this outlet.', key: Key('outlet.no_template')),
      ];
    } else if (_outside case (final template, final start)?) {
      final zone = start.geofence!;
      actions = [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(SfaStatus.warning.icon, color: SfaColors.of(context).warning),
            const SizedBox(width: SfaSpacing.s),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'You are ${formatDistance(zone.distanceM)} from the outlet',
                    key: const Key('outlet.outside'),
                    style: text.titleMedium,
                  ),
                  Text(
                    'The visit form expects you within '
                    '${formatDistance(zone.radiusM)}. Check that this is the '
                    'right outlet.',
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: SfaSpacing.l),
        FilledButton(
          key: const Key('outlet.start_anyway'),
          onPressed: () => _create(template, start),
          child: const Text('Start anyway'),
        ),
        const SizedBox(height: SfaSpacing.s),
        OutlinedButton(
          key: const Key('outlet.outside_cancel'),
          onPressed: () => setState(() => _outside = null),
          child: const Text('Not now'),
        ),
      ];
    } else if (_starting) {
      actions = const [
        FilledButton(
          key: Key('outlet.starting'),
          onPressed: null,
          child: Text('Getting location…'),
        ),
      ];
    } else {
      // One form starts at once; several are listed by name (ADR-0033 p. 1). A form with an SKU
      // block waits for the product list to reach the phone in full (p. 5).
      final single = templates.length == 1;
      actions = [
        if (!single)
          Padding(
            padding: const EdgeInsets.only(bottom: SfaSpacing.s),
            child: Text('Choose the visit form', style: text.titleMedium),
          ),
        for (final t in templates)
          // A single form that cannot start shows only the text below, not a button.
          if (!single || !_notReady.contains(t.key))
            Padding(
              padding: const EdgeInsets.only(bottom: SfaSpacing.s),
              child: TestId(
                'outlet.start.${t.key}',
                child: FilledButton(
                  key: Key('outlet.start.${t.key}'),
                  onPressed: _notReady.contains(t.key) ? null : () => _start(t),
                  child: Text(single ? 'Start visit' : t.title),
                ),
              ),
            ),
        if (_notReady.isNotEmpty)
          const Text(
            'The product list has not fully reached the phone yet. '
            'Connect to the network and sync.',
            key: Key('outlet.sku_not_ready'),
          ),
      ];
    }
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          SfaSpacing.l,
          0,
          SfaSpacing.l,
          SfaSpacing.l,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (widget.planned)
              Text(
                'In today\'s plan',
                key: const Key('outlet.planned'),
                style: text.bodyMedium,
              ),
            Text(outlet.name, style: text.titleLarge),
            if (outlet.address != null) Text(outlet.address!),
            if (outlet.city != null) Text(outlet.city!, style: text.bodyMedium),
            Text('Code ${outlet.externalCode}', style: text.bodyMedium),
            const SizedBox(height: SfaSpacing.l),
            ...actions,
            if (widget.newTask case final newTask?) ...[
              const SizedBox(height: SfaSpacing.s),
              OutlinedButton.icon(
                key: const Key('outlet.new_task'),
                onPressed: newTask,
                icon: const Icon(Icons.add_task),
                label: const Text('New task'),
              ),
            ],
            if (widget.navigate &&
                outlet.latitude != null &&
                outlet.longitude != null) ...[
              const SizedBox(height: SfaSpacing.s),
              OutlinedButton.icon(
                key: const Key('outlet.navigate'),
                onPressed: _navigate,
                icon: const Icon(Icons.directions_outlined),
                label: const Text('Navigate'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// The phone is almost full (RFC-4 «Нехватка места»): how many photos are not sent and what helps.
/// The visit starts after it whatever the answer.
Future<void> showLowStorageWarning(
  BuildContext context,
  int unsentPhotos,
) => showAdaptiveDialog<void>(
  context: context,
  builder: (context) => AlertDialog.adaptive(
    key: const Key('visit.low_storage'),
    title: const Text('The phone is almost full'),
    content: Text(
      'Less than 500 MB is free. '
      '${unsentPhotos == 0 ? 'Free some space on the phone.' : '$unsentPhotos photo${unsentPhotos == 1 ? ' is' : 's are'} not uploaded yet: connect to the network to send them and free the space.'}',
    ),
    actions: [
      TestId(
        'visit.low_storage.ok',
        child: TextButton(
          key: const Key('visit.low_storage.ok'),
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Start visit'),
        ),
      ),
    ],
  ),
);

/// A distance for people: metres up to a kilometre, then kilometres with one decimal.
String formatDistance(int metres) =>
    metres < 1000 ? '$metres m' : '${(metres / 1000).toStringAsFixed(1)} km';
