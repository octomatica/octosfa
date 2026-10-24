import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/chat/messenger.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/chat/chat_screen.dart';
import 'package:sfa/features/chat/chats_tab.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/features/home/outlets_tab.dart' show OutletSheet;
import 'package:sfa/push/push_data.dart';
import 'package:sfa/sync/sync_status.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/ui/tokens/tokens.dart';

import '../helpers/chat.dart';
import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/l10n.dart';
import '../helpers/push.dart' show FakeTaps;
import '../helpers/tasks.dart' show insertTask;
import '../helpers/team.dart';

/// The «Chats» tab and a chat (RFC-4 «Мессенджер», scenarios C-1, C-4, C-5 of messenger.md).
void main() {
  late FakeChatServer server;
  late FakeSockets sockets;
  late Messenger messenger;

  setUp(() {
    server = FakeChatServer()..seed();
    sockets = FakeSockets();
    messenger = fakeMessenger(server, sockets);
  });

  Widget app(Widget home, {Locale? locale}) => MaterialApp(
    locale: locale,
    localizationsDelegates: AppLocalization.delegates,
    supportedLocales: AppLocalization.locales,
    theme: SfaTheme.light(),
    home: home,
  );

  Future<void> show(WidgetTester tester, Widget home, {Locale? locale}) async {
    await tester.pumpWidget(app(home, locale: locale));
    await tester.pump();
    await tester.pump();
  }

  /// [testWidgets] that closes the screens and the messenger at the end: no timer stays.
  void chatTest(String description, Future<void> Function(WidgetTester) body) =>
      testWidgets(description, (tester) async {
        try {
          await body(tester);
        } finally {
          await tester.pumpWidget(const SizedBox());
          await tester.runAsync(messenger.dispose);
          await tester.pump(const Duration(seconds: 1));
        }
      });

  Future<void> openChat(WidgetTester tester, String chatId) {
    // As the main screen does in the foreground.
    messenger.resume();
    return show(
      tester,
      ChatScreen(messenger: messenger, chatId: chatId, clock: server.clock),
    );
  }

  /// Lets requests and timers of the messenger run.
  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 10; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
  }

  Finder bubble(String id) => find.byKey(Key('message.$id'));

  group('list', () {
    chatTest('«Announcements» first, then by the last message; counters, '
        'previews and search', (tester) async {
      server.write(
        directChat,
        userId,
        'On my way',
        at: DateTime.utc(2026, 10, 24, 9, 5),
      );
      server.write(
        teamChat,
        colleagueId,
        'Photo sent',
        at: DateTime.utc(2026, 10, 24, 9, 41),
      );
      server.write(
        announcementsChat,
        adminId,
        'New layout',
        at: DateTime.utc(2026, 10, 23, 17),
      );
      await tester.runAsync(messenger.refreshChats);
      await show(
        tester,
        Scaffold(
          body: ChatsTab(messenger: messenger, clock: server.clock),
        ),
      );

      final rows = tester
          .widgetList<InkWell>(
            find.byWidgetPredicate(
              (w) => w is InkWell && '${w.key}'.contains('aaaaaaaa'),
            ),
          )
          .map((w) => '${w.key}')
          .toList();
      expect(rows, [
        "[<'chat.$announcementsChat'>]",
        "[<'chat.$teamChat'>]",
        "[<'chat.$directChat'>]",
      ]);
      expect(find.text('Announcements'), findsOneWidget);
      expect(find.text('Team · Irina Kovaleva'), findsOneWidget);
      expect(find.text('Anna Lavrova: Photo sent'), findsOneWidget);
      expect(find.text('You: On my way'), findsOneWidget);
      expect(find.text('Yesterday'), findsOneWidget);
      expect(
        tester
            .widget<Text>(
              find.descendant(
                of: find.byKey(const Key('chat.$teamChat.unread')),
                matching: find.byType(Text),
              ),
            )
            .data,
        '1',
      );

      await tester.enterText(find.byKey(const Key('chats.search')), 'irina');
      await tester.pump();
      expect(find.byKey(const Key('chat.$announcementsChat')), findsNothing);
      expect(find.byKey(const Key('chat.$teamChat')), findsOneWidget);
      expect(find.byKey(const Key('chat.$directChat')), findsOneWidget);
    });

    chatTest('without network and nothing read yet: a calm message', (
      tester,
    ) async {
      server.offline = true;
      await tester.runAsync(messenger.refreshChats);
      await show(tester, Scaffold(body: ChatsTab(messenger: messenger)));
      expect(find.text(en.chatsOffline), findsOneWidget);
      expect(find.byKey(const Key('chat.offline')), findsOneWidget);
    });

    chatTest('«New chat» opens the direct chat with a contact', (tester) async {
      await tester.runAsync(messenger.refreshChats);
      await show(
        tester,
        Scaffold(
          body: ChatsTab(messenger: messenger, clock: server.clock),
        ),
      );
      await tester.tap(find.byKey(const Key('chats.new')));
      await settle(tester);
      expect(find.text('Project admin'), findsOneWidget);
      await tester.tap(find.byKey(const Key('contact.$adminId')));
      await settle(tester);
      expect(find.byKey(const Key('chat.title')), findsOneWidget);
      expect(
        tester.widget<Text>(find.byKey(const Key('chat.title'))).data,
        'Maria Novik',
      );
      expect(find.byKey(const Key('chat.input')), findsOneWidget);
    });
  });

  group('chat', () {
    chatTest('C-1: authors in a team, «read by N of M» of own messages, '
        'live by events', (tester) async {
      server.write(teamChat, supervisorId, 'New planogram at Sosedi');
      final mine = server.write(teamChat, userId, 'Will be there at 12');
      await openChat(tester, teamChat);
      await settle(tester);

      expect(find.text('Team · Irina Kovaleva'), findsOneWidget);
      expect(find.text('3 members'), findsOneWidget);
      expect(find.text('Irina Kovaleva'), findsOneWidget);
      expect(find.text('Read by 0 of 2'), findsOneWidget);
      expect(find.byKey(const Key('message.status.delivered')), findsOneWidget);
      // The chat is read while open.
      expect(server.chats[teamChat]!.members[userId], 2);

      // The supervisor read it, then the colleague: by events, no reading of messages.
      final reads = server.count('GET', '/messages');
      sockets.ready();
      await settle(tester);
      for (final reader in [supervisorId, colleagueId]) {
        sockets.current.push({
          'type': 'chat.read',
          'chat_id': teamChat,
          'user_id': reader,
          'read_seq': mine['seq'],
        });
        await settle(tester);
      }
      expect(find.text('Read by 2 of 2'), findsOneWidget);
      expect(find.byKey(const Key('message.status.read')), findsOneWidget);

      // A new message: read over REST after the last number, once even if the event repeats.
      final before = server.count('GET', '/messages');
      final reply = server.write(teamChat, colleagueId, 'Same here');
      for (var i = 0; i < 2; i++) {
        sockets.current.push({
          'type': 'message.created',
          'chat_id': teamChat,
          'message_id': reply['id'],
          'seq': reply['seq'],
          'author_id': colleagueId,
        });
      }
      await settle(tester);
      expect(find.text('Same here'), findsOneWidget);
      expect(bubble(reply['id']! as String), findsOneWidget);
      expect(server.count('GET', '/messages') - before, lessThanOrEqualTo(2));
      expect(reads, greaterThan(0));
    });

    chatTest('send: «Sending», then one tick; a swipe quotes a message', (
      tester,
    ) async {
      final question = server.write(
        directChat,
        supervisorId,
        'How is Euroopt?',
      );
      await openChat(tester, directChat);
      await settle(tester);
      expect(find.text('Supervisor'), findsOneWidget);

      await tester.drag(
        find.byKey(Key('swipe.${question['id']}')),
        const Offset(120, 0),
      );
      await tester.pump();
      expect(find.byKey(const Key('chat.replyPreview')), findsOneWidget);
      expect(find.text('Reply: Irina Kovaleva'), findsOneWidget);

      await tester.enterText(
        find.byKey(const Key('chat.input')),
        'Already there',
      );
      await tester.tap(find.byKey(const Key('chat.send')));
      await tester.pump();
      expect(find.text('Sending'), findsOneWidget);
      expect(find.byKey(const Key('chat.replyPreview')), findsNothing);
      await settle(tester);
      expect(find.text('Sending'), findsNothing);
      expect(find.byKey(const Key('message.status.delivered')), findsOneWidget);
      final sent = server.chats[directChat]!.messages.last;
      expect(sent['text'], 'Already there');
      expect((sent['reply_to']! as Map)['id'], question['id']);
      // The quote in the sent message.
      expect(find.text('How is Euroopt?'), findsNWidgets(2));
    });

    chatTest('C-4: no network — «No connection», «Not sent» and «Retry», '
        'then one message', (tester) async {
      await openChat(tester, teamChat);
      await settle(tester);
      server.offline = true;
      await tester.enterText(
        find.byKey(const Key('chat.input')),
        'Empty stock',
      );
      await tester.tap(find.byKey(const Key('chat.send')));
      await settle(tester);
      expect(find.byKey(const Key('chat.offline')), findsOneWidget);
      expect(find.text(en.chatOfflineBody), findsOneWidget);
      expect(find.text('Not sent'), findsOneWidget);
      // The text field is not lost with the message.
      expect(find.text('Empty stock'), findsOneWidget);

      server.offline = false;
      await tester.tap(find.byKey(const Key('message.retry')));
      await settle(tester);
      expect(find.text('Not sent'), findsNothing);
      expect(find.byKey(const Key('chat.offline')), findsNothing);
      expect(server.chats[teamChat]!.messages, hasLength(1));
      expect(server.puts.values.single, 1);
    });

    chatTest('long press: copy, delete own — «Message deleted»', (
      tester,
    ) async {
      final other = server.write(teamChat, supervisorId, 'Check the shelf');
      final mine = server.write(teamChat, userId, 'Typo');
      await openChat(tester, teamChat);
      await settle(tester);

      await tester.longPress(find.text('Check the shelf'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('message.menu.reply')), findsOneWidget);
      expect(find.byKey(const Key('message.menu.copy')), findsOneWidget);
      expect(find.byKey(const Key('message.menu.delete')), findsNothing);
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();

      await tester.longPress(find.text('Typo'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('message.menu.delete')));
      await settle(tester);
      expect(find.text('Typo'), findsNothing);
      expect(find.text('Message deleted'), findsOneWidget);
      expect(server.chats[teamChat]!.messages.last['deleted_at'], isNotNull);
      expect(bubble(other['id']! as String), findsOneWidget);
      expect(bubble(mine['id']! as String), findsOneWidget);
    });

    chatTest('C-3: «Announcements» without input; «Message the office»', (
      tester,
    ) async {
      server.write(announcementsChat, adminId, 'Inventory on Friday');
      await openChat(tester, announcementsChat);
      await settle(tester);
      expect(find.byKey(const Key('chat.input')), findsNothing);
      expect(find.text(en.chatOnlyOffice), findsOneWidget);
      expect(find.text(en.chatAnnouncementsSubtitle), findsOneWidget);

      await tester.tap(find.byKey(const Key('chat.writeOffice')));
      await settle(tester);
      await tester.pump(const Duration(seconds: 1));
      expect(
        tester.widget<Text>(find.byKey(const Key('chat.title'))).data,
        'Maria Novik',
      );
      expect(find.byKey(const Key('chat.input')), findsOneWidget);
    });

    chatTest('В2: a direct chat that became read-only, in Russian', (
      tester,
    ) async {
      server.chats[directChat]!.canWrite = false;
      server.write(directChat, supervisorId, 'Bye');
      await show(
        tester,
        ChatScreen(
          messenger: messenger,
          chatId: directChat,
          clock: server.clock,
        ),
        locale: const Locale('ru'),
      );
      await settle(tester);
      expect(find.text(ru.chatClosed), findsOneWidget);
      expect(find.byKey(const Key('chat.input')), findsNothing);
      expect(find.text(ru.chatToday), findsOneWidget);
    });

    chatTest('C-5: after a reconnect the missed messages come, in order, no '
        'duplicates', (tester) async {
      server.write(teamChat, supervisorId, 'one');
      await openChat(tester, teamChat);
      await settle(tester);
      for (final t in ['two', 'three', 'four']) {
        server.write(teamChat, colleagueId, t);
      }
      sockets.ready();
      await settle(tester);
      final tops = [
        for (final t in ['one', 'two', 'three', 'four'])
          tester.getTopLeft(find.text(t)).dy,
      ];
      expect(tops, orderedEquals([...tops]..sort()));
      expect(find.text('four'), findsOneWidget);
      expect(server.chats[teamChat]!.members[userId], 4);
    });

    chatTest('a chat the user is not in any more', (tester) async {
      await openChat(tester, 'aaaaaaaa-0000-4000-8000-00000000ffff');
      await settle(tester);
      expect(find.text(en.chatNotFound), findsOneWidget);
    });
  });

  group('home', () {
    late Directory dir;
    late AppDatabase db;
    const session = Session(
      user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
      project: ProjectRow(id: projectId, name: 'Demo Merch'),
    );

    setUp(() async {
      dir = Directory.systemTemp.createTempSync('sfa_chats_test');
      db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c9' * 32);
    });

    tearDown(() async {
      await db.close();
      dir.deleteSync(recursive: true);
    });

    Future<void> messengerSwitch(bool on) => db
        .into(db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.settings,
            value: Value(jsonEncode({'messenger_enabled': on})),
          ),
        );

    testScreens('«Chats» is the last tab while the project has the messenger '
        'on, with the counter', (tester) async {
      server.write(teamChat, supervisorId, 'Hi');
      server.write(announcementsChat, adminId, 'News');
      var made = 0;
      final work = fieldWork(
        db,
        dir,
        messenger: (s) {
          made++;
          expect(s, session);
          return messenger;
        },
      );
      await tester.pumpWidget(app(HomeScreen(session: session, work: work)));
      await tester.pump();
      expect(find.byKey(const Key('tab.chats')), findsNothing);

      await messengerSwitch(true);
      await settle(tester);
      expect(made, 1);
      expect(find.byKey(const Key('tab.chats')), findsOneWidget);
      final labels = tester
          .widgetList<NavigationDestination>(find.byType(NavigationDestination))
          .map((d) => d.label)
          .toList();
      expect(labels, ['My day', 'Outlets', 'Chats']);
      expect(
        find.descendant(
          of: find.byKey(const Key('tab.chats.unread')),
          matching: find.text('2'),
        ),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const Key('tab.chats')));
      await settle(tester);
      expect(find.byKey(const Key('chats.list')), findsOneWidget);

      // Turned off by the next pull: the tab goes, «My day» is back.
      await messengerSwitch(false);
      await settle(tester);
      expect(find.byKey(const Key('tab.chats')), findsNothing);
      expect(find.byKey(const Key('chats.list')), findsNothing);
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 1));
    });

    testScreens('a supervisor has four tabs: «Chats» after «Team»', (
      tester,
    ) async {
      await seedTeam(db);
      await messengerSwitch(true);
      final work = fieldWork(db, dir, team: true, messenger: (_) => messenger);
      await tester.pumpWidget(app(HomeScreen(session: session, work: work)));
      await settle(tester);
      final labels = tester
          .widgetList<NavigationDestination>(find.byType(NavigationDestination))
          .map((d) => d.label)
          .toList();
      expect(labels, ['My day', 'Outlets', 'Team', 'Chats']);
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 1));
    });

    group('push (ADR-0116 p. 9)', () {
      late FakeTaps taps;
      late int syncs;
      late List<bool> asked;
      late bool shouldAsk;
      late Future<void> Function() onSync;

      setUp(() {
        taps = FakeTaps();
        syncs = 0;
        onSync = () async {};
        asked = [];
        shouldAsk = true;
      });

      SyncControls controls() => SyncControls(
        watchStatus: () => Stream.value(const SyncStatus()),
        syncNow: () async {
          syncs++;
          await onSync();
        },
        visitCompleted: () async {},
        reminderPermission: ReminderPermission(
          shouldAsk: () async => shouldAsk,
          ask: ({required bool request}) async {
            shouldAsk = false;
            asked.add(request);
          },
        ),
      );

      Future<void> home(
        WidgetTester tester, {
        bool chats = true,
        bool team = false,
      }) async {
        if (chats) await messengerSwitch(true);
        final work = fieldWork(
          db,
          dir,
          team: team,
          messenger: (_) => messenger,
        );
        await tester.pumpWidget(
          app(
            HomeScreen(
              session: session,
              work: work,
              sync: controls(),
              push: taps,
            ),
          ),
        );
        await settle(tester);
      }

      int selectedTab(WidgetTester tester) => tester
          .widget<NavigationBar>(find.byType(NavigationBar))
          .selectedIndex;

      Future<void> close(WidgetTester tester) async {
        await tester.pumpWidget(const SizedBox());
        await tester.pump(const Duration(seconds: 1));
      }

      testScreens('a tapped message opens its chat on «Chats» (P-2)', (
        tester,
      ) async {
        server.write(teamChat, supervisorId, 'Come to the office');
        await home(tester);
        taps.tap(const OpenChat(projectId, teamChat));
        await settle(tester);
        expect(find.byType(ChatScreen), findsOneWidget);
        expect(find.text('Come to the office'), findsOneWidget);
        expect(
          messenger.presence.isOpen(teamChat),
          isTrue,
          reason: 'its pushes are not shown',
        );
        await tester.pageBack();
        await settle(tester);
        expect(selectedTab(tester), 2, reason: '«Chats»');
        await tester.pump(const Duration(seconds: 1));
        expect(find.byType(ChatScreen), findsNothing);
        expect(messenger.presence.current, isNull);
        await close(tester);
      });

      testScreens('the tap that started the app opens when the screen does', (
        tester,
      ) async {
        taps.pending = const OpenChat(projectId, announcementsChat);
        await home(tester);
        expect(find.byType(ChatScreen), findsOneWidget);
        await close(tester);
      });

      testScreens('a chat of another project or not the user\'s, or with the '
          'messenger off, opens «My day»', (tester) async {
        await home(tester);
        await tester.tap(find.byKey(const Key('tab.outlets')));
        await settle(tester);
        taps.tap(
          const OpenChat('0b000000-0000-4000-8000-000000000009', teamChat),
        );
        await settle(tester);
        expect(find.byType(ChatScreen), findsNothing);
        expect(selectedTab(tester), 0);

        // Someone else's chat: signed in before on this phone (P-5).
        await tester.tap(find.byKey(const Key('tab.outlets')));
        await settle(tester);
        taps.tap(
          const OpenChat(projectId, 'aaaaaaaa-0000-4000-8000-00000000ffff'),
        );
        await settle(tester);
        expect(find.byType(ChatScreen), findsNothing);
        expect(selectedTab(tester), 0);
        await close(tester);
      });

      testScreens('without the messenger a chat opens «My day»', (
        tester,
      ) async {
        await home(tester, chats: false);
        await messengerSwitch(false);
        await settle(tester);
        taps.tap(const OpenChat(projectId, teamChat));
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 10)),
        );
        await settle(tester);
        expect(find.byType(ChatScreen), findsNothing);
        expect(selectedTab(tester), 0);
        await close(tester);
      });

      testScreens('a tapped task opens the card of its outlet (P-1)', (
        tester,
      ) async {
        await tester.runAsync(() async {
          await seedField(db);
          await insertTask(db, 't1', outlet: outletB);
        });
        await home(tester, chats: false);
        taps.tap(const OpenTask(projectId, 't1'));
        await settle(tester);
        expect(find.byType(OutletSheet), findsOneWidget);
        expect(syncs, 0);
        await close(tester);
      });

      testScreens('a task the push outran opens after a sync (P-1)', (
        tester,
      ) async {
        await tester.runAsync(() => seedField(db));
        onSync = () => insertTask(db, 't2', outlet: outletB);
        await home(tester, chats: false);
        taps.tap(const OpenTask(projectId, 't2'));
        await settle(tester);
        expect(syncs, 1);
        expect(find.byType(OutletSheet), findsOneWidget);
        await close(tester);
      });

      testScreens('a screen that refuses to close stays; the chat opens over '
          'it', (tester) async {
        await home(tester);
        unawaited(
          tester
              .state<NavigatorState>(find.byType(Navigator))
              .push(
                MaterialPageRoute<void>(
                  builder: (_) => const PopScope(
                    canPop: false,
                    child: Scaffold(body: Text('task form')),
                  ),
                ),
              ),
        );
        await settle(tester);
        taps.tap(const OpenChat(projectId, teamChat));
        await settle(tester);
        expect(find.byType(ChatScreen), findsOneWidget);
        await tester.pageBack();
        await settle(tester);
        expect(find.text('task form'), findsOneWidget);
        await close(tester);
      });

      testScreens('a task not on the phone yet: a sync, then «My day»', (
        tester,
      ) async {
        await tester.runAsync(() => seedField(db));
        await home(tester, chats: false);
        await tester.tap(find.byKey(const Key('tab.outlets')));
        await settle(tester);
        taps.tap(const OpenTask(projectId, 't9'));
        await settle(tester);
        expect(syncs, 1);
        expect(find.byType(OutletSheet), findsNothing);
        expect(selectedTab(tester), 0);
        await close(tester);
      });

      testScreens('a field worker is not asked on «Chats»: after the first '
          'visit (В4)', (tester) async {
        await home(tester);
        await tester.tap(find.byKey(const Key('tab.chats')));
        await settle(tester);
        expect(find.byKey(const Key('reminder.explain')), findsNothing);
        expect(asked, isEmpty);
        await close(tester);
      });

      testScreens('a supervisor\'s first «Chats» asks for notifications once '
          '(В4)', (tester) async {
        await tester.runAsync(() => seedTeam(db));
        await home(tester, team: true);
        await tester.tap(find.byKey(const Key('tab.chats')));
        await settle(tester);
        expect(find.byKey(const Key('reminder.explain')), findsOneWidget);
        expect(find.text(en.reminderTitle), findsOneWidget);
        await tester.tap(find.byKey(const Key('reminder.allow')));
        await settle(tester);
        expect(asked, [true]);

        await tester.tap(find.byKey(const Key('tab.day')));
        await settle(tester);
        await tester.tap(find.byKey(const Key('tab.chats')));
        await settle(tester);
        expect(find.byKey(const Key('reminder.explain')), findsNothing);
        expect(asked, [true]);
        await close(tester);
      });
    });
  });
}
