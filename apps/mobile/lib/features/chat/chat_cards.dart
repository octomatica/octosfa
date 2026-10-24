import 'package:flutter/material.dart';

import '../../api/generated/export.dart';
import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../home/outlets_tab.dart';
import '../team/set_task_screen.dart';
import '../visit/visit_screen.dart';

/// What a card of an outlet, a visit or a task shows in a chat: the names from the phone's own
/// data (ADR-0114 p. 4).
class ChatCard {
  const ChatCard({required this.title, this.subtitle, this.date});

  final String title;
  final String? subtitle;

  /// The day of a visit, written in the phone's language by the chat.
  final DateTime? date;
}

/// Cards in the chat (RFC-4 «Мессенджер»): a tap opens the screen of the outlet, the visit or the
/// task. The messenger reads no outlets, visits or tasks of its own: the phone already has those
/// the user works with.
abstract interface class ChatCards {
  /// The names of [entity], or null when the phone does not have it (the card shows the kind).
  Future<ChatCard?> describe(ChatEntity entity);

  /// Opens the screen of [entity]; false when the phone does not have it.
  Future<bool> open(BuildContext context, ChatEntity entity);
}

/// [ChatCards] over the field data of the signed-in user: an outlet opens its card (with «Start
/// visit»), an own visit opens the visit, a task the supervisor sees in the team opens that task,
/// the user's own task opens the card of its outlet, where it is done in a visit.
class FieldChatCards implements ChatCards {
  FieldChatCards({
    required this.session,
    required this.work,
    this.onCompleted,
    this.onVisitClosed,
    this.onTaskSaved,
  });

  final Session session;
  final FieldWork work;
  final Future<void> Function()? onCompleted;
  final Future<void> Function()? onVisitClosed;
  final Future<void> Function()? onTaskSaved;

  /// Cards are drawn again with every message: their names are read once a session.
  final _names = <String, Future<ChatCard?>>{};

  @override
  Future<ChatCard?> describe(ChatEntity entity) {
    final key = '${entity.kind.json}:${entity.id}';
    return _names[key] ??= _describe(entity).then((card) {
      // Not on the phone yet: the next pull may bring it.
      if (card == null) _names.remove(key);
      return card;
    });
  }

  Future<ChatCard?> _describe(ChatEntity entity) async {
    final data = work.data;
    switch (entity.kind) {
      case ChatEntityKind.outlet:
        final outlet = await data.outlet(entity.id);
        if (outlet == null) return null;
        return ChatCard(title: outlet.name, subtitle: outlet.address);
      case ChatEntityKind.visit:
        final visit = await data.ownVisit(entity.id, session.user.id);
        if (visit == null) return null;
        final outlet = await data.outlet(visit.outletId);
        return ChatCard(title: outlet?.name ?? '', date: visit.startedAt);
      case ChatEntityKind.task:
        final task = await data.task(entity.id);
        if (task == null) return null;
        final outlet = await data.outlet(task.outletId);
        return ChatCard(title: task.description, subtitle: outlet?.name);
      case ChatEntityKind.$unknown:
        return null;
    }
  }

  @override
  Future<bool> open(BuildContext context, ChatEntity entity) async {
    final data = work.data;
    final me = session.user.id;
    switch (entity.kind) {
      case ChatEntityKind.outlet:
        return _openOutlet(context, entity.id);
      case ChatEntityKind.visit:
        if (await data.ownVisit(entity.id, me) == null || !context.mounted) {
          return false;
        }
        await openVisit(context, work, entity.id, onCompleted: onCompleted);
        await onVisitClosed?.call();
        return true;
      case ChatEntityKind.task:
        final team = work.team;
        if (team != null) {
          final set = await team.watchSetTasks(me).first;
          if (set.any((t) => t.id == entity.id) && context.mounted) {
            await Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => SetTaskScreen(
                  session: session,
                  work: work,
                  taskId: entity.id,
                  onSaved: onTaskSaved,
                ),
              ),
            );
            return true;
          }
        }
        final task = await data.task(entity.id);
        if (task == null || task.assigneeId != me || !context.mounted) {
          return false;
        }
        return _openOutlet(context, task.outletId);
      case ChatEntityKind.$unknown:
        return false;
    }
  }

  Future<bool> _openOutlet(BuildContext context, String id) async {
    final outlet = await work.data.outlet(id);
    if (outlet == null || !context.mounted) return false;
    await openOutlet(
      context,
      session: session,
      work: work,
      outlet: outlet,
      onCompleted: onCompleted,
      onVisitClosed: onVisitClosed,
      onTaskSaved: onTaskSaved,
    );
    return true;
  }
}
