import 'package:material_ui/material_ui.dart';

class LearningSpaceLoadingView extends StatelessWidget {
  const LearningSpaceLoadingView({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
    body: Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Image.asset(
            'assets/images/biology-by-amit-kumar.png',
            width: 240,
            height: 64,
            fit: BoxFit.contain,
            semanticLabel: 'BIOLOGY by Amit Kumar logo',
          ),
          const SizedBox(height: 12),
          Text(
            'Learn Smarter. Grow Further.',
            style: Theme.of(context).textTheme.bodyMedium?.copyWith(
              color: Theme.of(context).colorScheme.onSurfaceVariant,
            ),
          ),
          const SizedBox(height: 24),
          const SizedBox.square(
            dimension: 24,
            child: CircularProgressIndicator(strokeWidth: 2.5),
          ),
        ],
      ),
    ),
  );
}

class LearningSpacePrototypeNotice extends StatelessWidget {
  const LearningSpacePrototypeNotice({
    required this.message,
    super.key,
  });

  final String message;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(
      color: Theme.of(context).colorScheme.secondaryContainer,
      borderRadius: BorderRadius.circular(16),
    ),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(
          Icons.info_outline_rounded,
          color: Theme.of(context).colorScheme.onSecondaryContainer,
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            message,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: Theme.of(context).colorScheme.onSecondaryContainer,
              height: 1.45,
            ),
          ),
        ),
      ],
    ),
  );
}
