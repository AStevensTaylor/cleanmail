import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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

function stripHtmlForWebFallback(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function EmailBodyView({
  bodyText,
  bodyHtml,
  blockRemoteImages,
}: EmailBodyViewProps) {
  const theme = useTheme();
  const [showQuoted, setShowQuoted] = React.useState(false);

  const effectiveText =
    bodyText.trim().length > 0
      ? bodyText
      : bodyHtml
        ? stripHtmlForWebFallback(bodyHtml)
        : '';

  const hasRemoteImages = Boolean(
    bodyHtml && /<img[^>]+src=["']https?:/i.test(bodyHtml)
  );
  const { main, quoted } = splitQuotedBody(effectiveText);

  return (
    <View style={styles.wrap}>
      {hasRemoteImages && blockRemoteImages && (
        <View
          style={[
            styles.imageBanner,
            { backgroundColor: theme.surfaceVariant, borderColor: theme.border },
          ]}
        >
          <MaterialIcons
            name="image-not-supported"
            size={15}
            color={theme.textSecondary}
          />
          <Text style={[styles.imageBannerText, { color: theme.textSecondary }]}>
            Remote tracking images blocked by privacy settings
          </Text>
        </View>
      )}

      <Text selectable style={[styles.bodyText, { color: theme.textPrimary }]}>
        {main || effectiveText}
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
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  imageBannerText: {
    fontSize: 12,
    fontWeight: '500',
  },
});
