import 'package:flutter/material.dart';

import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/test_id.dart';

/// «Update available» on «My day» (ADR-0069 p. 6, ADR-0079 В11): a newer version is released and
/// this one still works, so the strip only tells and never blocks. No store button until the apps
/// are in the stores (#272): testers install builds from TestFlight or App Distribution. Closed,
/// it does not come back for the same version ([onDismiss]).
class UpdateAvailableBanner extends StatelessWidget {
  const UpdateAvailableBanner({
    super.key,
    required this.version,
    this.onDismiss,
  });

  /// The latest released version (`1.1.0`).
  final String version;

  /// Null: no close button.
  final VoidCallback? onDismiss;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final dismiss = onDismiss;
    return TestId(
      'update.available',
      child: Material(
        key: const Key('update.available'),
        color: scheme.secondaryContainer,
        child: Semantics(
          liveRegion: true,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(
              SfaSpacing.l,
              SfaSpacing.s,
              SfaSpacing.xs,
              SfaSpacing.s,
            ),
            child: Row(
              children: [
                Icon(
                  Icons.system_update,
                  color: scheme.onSecondaryContainer,
                  size: SfaSize.icon,
                ),
                const SizedBox(width: SfaSpacing.m),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      TestId(
                        'update.available.title',
                        child: Text(
                          'Update available · $version',
                          key: const Key('update.available.title'),
                          style: text.titleSmall?.copyWith(
                            color: scheme.onSecondaryContainer,
                          ),
                        ),
                      ),
                      const SizedBox(height: SfaSpacing.xs),
                      Text(
                        'Install the new version from TestFlight or App '
                        'Distribution.',
                        style: text.bodyMedium?.copyWith(
                          color: scheme.onSecondaryContainer,
                        ),
                      ),
                    ],
                  ),
                ),
                if (dismiss != null)
                  TestId(
                    'update.available.dismiss',
                    child: IconButton(
                      key: const Key('update.available.dismiss'),
                      tooltip: 'Dismiss',
                      color: scheme.onSecondaryContainer,
                      onPressed: dismiss,
                      icon: const Icon(Icons.close),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
