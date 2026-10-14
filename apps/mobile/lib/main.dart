import 'package:flutter/material.dart';

void main() {
  runApp(const SfaApp());
}

/// Root widget. Placeholder until the app skeleton (task 0.8).
class SfaApp extends StatelessWidget {
  const SfaApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'OctoSFA',
      theme: ThemeData(useMaterial3: true),
      home: const Scaffold(body: Center(child: Text('OctoSFA'))),
    );
  }
}

// verification change
