// When a push wakes a killed Android app, the JS bundle runs headless: no
// screen renders, so src/app/_layout.tsx never loads. The background task must
// be defined here, before Expo Router, or the push finds no task and the alarm
// is never scheduled.
import './src/features/alarm/background-task';

// Register the app through Expo Router. Must stay last.
import 'expo-router/entry';
