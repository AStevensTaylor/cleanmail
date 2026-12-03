import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '@/theme/useTheme';
import {
  buildEmailWebViewDocument,
  buildEmailWebViewInjectedScript,
} from '@/services/email/emailThemeStyler';

export interface EmailBodyViewProps {
  bodyText: string;
  bodyHtml?: string;
  blockRemoteImages: boolean;
}

function splitQuotedBody(text: string): { main: string; quoted: string } {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const idx = lines.findIndex(
    (l) =>
      /^On .+ wrote:\s*$/i.test(l.trim()) ||
      /^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}$/i.test(
        l.trim()
      ) ||
      l.trim().startsWith('>')
  );
  if (idx === -1) {
    return { main: text, quoted: '' };
  }
  return {
    main: lines.slice(0, idx).join('\n').trim(),
    quoted: lines.slice(idx).join('\n').trim(),
  };
}

export function EmailBodyView({
  bodyText,
  bodyHtml,
  blockRemoteImages,
}: EmailBodyViewProps) {
  const theme = useTheme();
  const [showQuoted, setShowQuoted] = React.useState(false);
  const [allowImagesForMsg, setAllowImagesForMsg] = React.useState(false);
  const [adaptDarkTheme, setAdaptDarkTheme] = React.useState(true);
  const [webHeight, setWebHeight] = React.useState(180);

  const hasRemoteImages = Boolean(
    bodyHtml && /<img[^>]+src=["']https?:/i.test(bodyHtml)
  );
  const shouldBlockImages = blockRemoteImages && !allowImagesForMsg;

  if (bodyHtml && bodyHtml.trim().length > 0) {
    const wrappedHtml = buildEmailWebViewDocument({
      bodyHtml,
      theme,
      blockRemoteImages: shouldBlockImages,
      adaptToTheme: adaptDarkTheme,
    });
    const injectedScript = buildEmailWebViewInjectedScript(theme, adaptDarkTheme);
    const frameBg = theme.isDark && adaptDarkTheme ? theme.surface : '#FFFFFF';
    const webViewKey = `${theme.isDark ? 'd' : 'l'}_${adaptDarkTheme ? 'a' : 'o'}_${shouldBlockImages ? 'b' : 'i'}`;

    return (
      <View style={styles.wrap}>
        {((hasRemoteImages && shouldBlockImages) || theme.isDark) && (
          <View style={styles.controlsRow}>
            {hasRemoteImages && shouldBlockImages && (
              <Pressable
                onPress={() => setAllowImagesForMsg(true)}
                style={[
                  styles.imageBanner,
                  { backgroundColor: theme.surfaceVariant, borderColor: theme.border },
                ]}
              >
                <MaterialIcons name="image-not-supported" size={15} color={theme.textSecondary} />
                <Text style={[styles.imageBannerText, { color: theme.primary }]}>
                  Remote images hidden · Tap to load
                </Text>
              </Pressable>
            )}
            {theme.isDark && (
              <Pressable
                onPress={() => setAdaptDarkTheme((v) => !v)}
                style={[
                  styles.imageBanner,
                  { backgroundColor: theme.surfaceVariant, borderColor: theme.border },
                ]}
              >
                <MaterialIcons
                  name={adaptDarkTheme ? 'light-mode' : 'dark-mode'}
                  size={15}
                  color={theme.textSecondary}
                />
                <Text style={[styles.imageBannerText, { color: theme.textSecondary }]}>
                  {adaptDarkTheme ? 'Original colors' : 'Match dark theme'}
                </Text>
              </Pressable>
            )}
          </View>
        )}
        <WebView
          key={webViewKey}
          originWhitelist={['*']}
          source={{ html: wrappedHtml }}
          injectedJavaScript={injectedScript}
          javaScriptEnabled
          forceDarkOn={false}
          style={{
            height: Math.max(80, webHeight),
            backgroundColor: frameBg,
            borderRadius: theme.isDark && !adaptDarkTheme ? 10 : 0,
          }}
          scrollEnabled={false}
          onMessage={(e) => {
            const raw = e.nativeEvent.data;
            let h = Number(raw);
            if (Number.isNaN(h)) {
              try {
                const parsed = JSON.parse(raw) as { type?: string; height?: number };
                if (parsed?.type === 'height' && typeof parsed.height === 'number') {
                  h = parsed.height;
                }
              } catch {
                return;
              }
            }
            if (!Number.isNaN(h) && h > 40) setWebHeight(h + 12);
          }}
          onShouldStartLoadWithRequest={(req) => {
            if (req.url.startsWith('http')) {
              void Linking.openURL(req.url);
              return false;
            }
            return true;
          }}
        />
      </View>
    );
  }

  const { main, quoted } = splitQuotedBody(bodyText);

  return (
    <View style={styles.wrap}>
      <Text
        selectable
        style={[styles.bodyText, { color: theme.textPrimary }]}
      >
        {main || bodyText}
      </Text>

      {quoted.length > 0 && (
        <View style={styles.quotedWrap}>
          <Pressable
            onPress={() => setShowQuoted((s) => !s)}
            style={[
              styles.ellipsisBtn,
              { backgroundColor: theme.chipBackground, borderColor: theme.border },
            ]}
          >
            <MaterialIcons
              name="more-horiz"
              size={18}
              color={theme.textSecondary}
            />
          </Pressable>
          {showQuoted && (
            <Text
              selectable
              style={[
                styles.quotedText,
                { color: theme.textMuted, borderLeftColor: theme.border },
              ]}
            >
              {quoted}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  bodyText: {
    fontSize: 15,
    lineHeight: 22,
  },
  quotedWrap: {
    gap: 8,
    marginTop: 4,
  },
  ellipsisBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
  },
  quotedText: {
    fontSize: 13,
    lineHeight: 19,
    borderLeftWidth: 2,
    paddingLeft: 10,
  },
  controlsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  imageBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  imageBannerText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
