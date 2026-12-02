import React from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useMailStore } from '@/store/mailStore';
import { useTheme } from '@/theme/useTheme';
import { UndoSnackbar } from '@/components/UndoSnackbar';
import { InAppNotificationBanner } from '@/components/InAppNotificationBanner';

export default function RootLayout() {
  const hydrate = useMailStore((s) => s.hydrate);
  const theme = useTheme();

  React.useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <View style={[styles.root, { backgroundColor: theme.background }]}>
          <StatusBar style={theme.isDark ? 'light' : 'dark'} />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: theme.background },
            }}
          >
            <Stack.Screen name="index" />
            <Stack.Screen name="thread/[id]" />
            <Stack.Screen
              name="compose"
              options={{ presentation: 'modal' }}
            />
            <Stack.Screen name="magic-cue" />
            <Stack.Screen name="filters" />
            <Stack.Screen name="labels" />
            <Stack.Screen name="notifications" />
            <Stack.Screen name="settings" />
          </Stack>
          <InAppNotificationBanner />
          <UndoSnackbar />
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
