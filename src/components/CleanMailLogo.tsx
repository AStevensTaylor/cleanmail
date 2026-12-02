import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useTheme } from '@/theme/useTheme';

interface CleanMailLogoProps {
  size?: number;
}

export function CleanMailLogo({ size = 36 }: CleanMailLogoProps) {
  const theme = useTheme();
  const borderRadius = Math.round(size * 0.24);

  return (
    <View
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderRadius,
          borderColor: theme.border,
        },
      ]}
    >
      <Image
        source={require('../../assets/icon.png')}
        style={{ width: size, height: size, borderRadius }}
        resizeMode="cover"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
});
