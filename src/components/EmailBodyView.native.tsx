import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '@/theme/useTheme';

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
  const [webHeight, setWebHeight] = React.useState(180);

  const hasRemoteImages = Boolean(
    bodyHtml && /<img[^>]+src=["']https?:/i.test(bodyHtml)
  );
  const shouldBlockImages = blockRemoteImages && !allowImagesForMsg;

  if (bodyHtml && bodyHtml.trim().length > 0) {
    const cspMeta = shouldBlockImages
      ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">`
      : '';
    const wrappedHtml = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">${cspMeta}<style>body{font-family:-apple-system,Roboto,sans-serif;font-size:15px;line-height:1.5;color:${theme.textPrimary};background:${theme.surface};margin:0;padding:4px 0;word-break:break-word;}a{color:${theme.primary};}img{max-width:100%;height:auto;}</style></head><body>${bodyHtml}<script>setTimeout(function(){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(String(document.body.scrollHeight));},60);</script></body></html>`;

    return (
      <View style={styles.wrap}>
        {hasRemoteImages && shouldBlockImages && (
          <Pressable
            onPress={() => setAllowImagesForMsg(true)}
            style={[
              styles.imageBanner,
              { backgroundColor: theme.surfaceVariant, borderColor: theme.border },
            ]}
          >
            <MaterialIcons name="image-not-supported" size={16} color={theme.textSecondary} />
            <Text style={[styles.imageBannerText, { color: theme.primary }]}>
              Remote images hidden for privacy · Tap to load
            </Text>
          </Pressable>
        )}
        <WebView
          originWhitelist={['*']}
          source={{ html: wrappedHtml }}
          style={{ height: Math.max(80, webHeight), backgroundColor: 'transparent' }}
          scrollEnabled={false}
          onMessage={(e) => {
            const h = Number(e.nativeEvent.data);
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
  imageBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  imageBannerText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
