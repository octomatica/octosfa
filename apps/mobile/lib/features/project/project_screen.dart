import 'package:flutter/material.dart';

import '../../auth/session.dart';
import '../../ui/tokens/tokens.dart';

/// «My project»: the project of the signed-in user. Shown from the local database, so it opens
/// without network and with an expired access token (S0-6).
class ProjectScreen extends StatelessWidget {
  const ProjectScreen({super.key, required this.session});

  final Session session;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: const Text('My project')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(SfaSpacing.l),
          children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(SfaSpacing.l),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Project', style: text.bodyMedium),
                    const SizedBox(height: SfaSpacing.xs),
                    Text(
                      session.project.name,
                      key: const Key('project.name'),
                      style: text.headlineSmall,
                    ),
                    const SizedBox(height: SfaSpacing.l),
                    Text('Signed in as', style: text.bodyMedium),
                    const SizedBox(height: SfaSpacing.xs),
                    Text(session.user.name, style: text.bodyLarge),
                    Text(session.user.email, style: text.bodyMedium),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
