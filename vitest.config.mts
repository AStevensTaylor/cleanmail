import { defineConfig } from 'vitest/config';
import path from 'node:path';

const rootDir = import.meta.dirname;

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'src'),
      'react-native': path.resolve(rootDir, 'src/__tests__/mocks/reactNative.ts'),
      'expo-notifications': path.resolve(rootDir, 'src/__tests__/mocks/expoStubs.ts'),
      'expo-background-task': path.resolve(rootDir, 'src/__tests__/mocks/expoStubs.ts'),
      'expo-task-manager': path.resolve(rootDir, 'src/__tests__/mocks/expoStubs.ts'),
      'expo-auth-session': path.resolve(rootDir, 'src/__tests__/mocks/expoStubs.ts'),
      'expo-web-browser': path.resolve(rootDir, 'src/__tests__/mocks/expoStubs.ts'),
      'expo-secure-store': path.resolve(rootDir, 'src/__tests__/mocks/expoStubs.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
