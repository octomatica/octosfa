import 'package:flutter/material.dart';

import '../../l10n/language.dart';
import '../../sync/sync_status.dart';
import '../../ui/tokens/tokens.dart';

/// «Update the app» (RFC-1 «Минимальная версия приложения», RFC-4 «Чего нет», ADR-0044): this app
/// is older than the minimum version, no visit is in progress and everything is sent, so the work
/// stops here until the app is updated. «Check again» syncs: the minimum may have been lowered.
class UpdateAppScreen extends StatelessWidget {
  const UpdateAppScreen({
    super.key,
    required this.projectName,
    required this.status,
    this.onCheck,
  });

  final String projectName;
  final SyncStatus status;
  final Future<void> Function()? onCheck;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final installed = status.installedAppVersion;
    final required = status.requiredAppVersion;
    final check = onCheck;
    return Scaffold(
      appBar: AppBar(title: Text(projectName)),
      body: SafeArea(
        child: ListView(
          key: const Key('update.screen'),
          padding: const EdgeInsets.all(SfaSpacing.l),
          children: [
            const SizedBox(height: SfaSpacing.xl),
            const Icon(Icons.system_update, size: SfaSize.iconLarge),
            const SizedBox(height: SfaSpacing.l),
            Text(
              context.l10n.updateTitle,
              style: text.headlineSmall,
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: SfaSpacing.m),
            Text(
              context.l10n.updateBody,
              style: text.bodyLarge,
              textAlign: TextAlign.center,
            ),
            if (installed != null && required != null) ...[
              const SizedBox(height: SfaSpacing.m),
              Text(
                context.l10n.updateVersions(installed, required),
                key: const Key('update.versions'),
                style: text.bodyMedium,
                textAlign: TextAlign.center,
              ),
            ],
            if (check != null) ...[
              const SizedBox(height: SfaSpacing.xl),
              OutlinedButton(
                key: const Key('update.check'),
                onPressed: status.running ? null : check,
                child: Text(
                  status.running
                      ? context.l10n.updateChecking
                      : context.l10n.updateCheckAgain,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
