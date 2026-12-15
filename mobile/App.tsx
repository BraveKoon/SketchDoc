import React, { useCallback, useMemo, useRef } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import { BRIDGE_JS, parseRequest, replyScript } from './src/bridge';
import { expoFsAdapter, platform } from './src/platform';
import EDITOR_HTML from './src/shared/editorHtml.js';
import { createHost } from './src/shared/host.js';
import { DocStore } from './src/shared/store.js';
import { colors } from './src/theme';

// react-native-webview's typings omit `ref`, but the component is a forwardRef at runtime.
type WebViewHandle = { injectJavaScript: (script: string) => void };
const WebView = RNWebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<WebViewHandle> }>;

export default function App() {
  const web = useRef<WebViewHandle>(null);
  const host = useMemo(() => createHost({ store: new DocStore(expoFsAdapter()), platform }), []);

  const onMessage = useCallback(async (e: WebViewMessageEvent) => {
    const req = parseRequest(e.nativeEvent.data);
    if (!req) return;
    let script: string;
    try { script = replyScript(req.id, true, await host.call(req.method, req.payload)); }
    catch (err) { script = replyScript(req.id, false, err instanceof Error ? err.message : String(err)); }
    web.current?.injectJavaScript(script);
  }, [host]);

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <WebView
        ref={web}
        style={styles.web}
        source={{ html: EDITOR_HTML, baseUrl: 'about:blank' }}
        originWhitelist={['*']}
        injectedJavaScriptBeforeContentLoaded={BRIDGE_JS}
        onMessage={onMessage}
        // the editor never navigates: open real links in Safari, block everything else
        onShouldStartLoadWithRequest={(r: { url: string; navigationType?: string }) => {
          if (r.url === 'about:blank' || r.url.startsWith('data:')) return true;
          if (/^https?:|^mailto:|^tel:/i.test(r.url) && r.navigationType === 'click') Linking.openURL(r.url).catch(() => {});
          return false;
        }}
        setSupportMultipleWindows={false}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        bounces={false}
        overScrollMode="never"
        allowsLinkPreview={false}
        allowsInlineMediaPlayback={false}
        keyboardDisplayRequiresUserAction={false}
        hideKeyboardAccessoryView
        textInteractionEnabled
        pullToRefreshEnabled={false}
        cacheEnabled={false}
        javaScriptCanOpenWindowsAutomatically={false}
        androidLayerType="hardware"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  web: { flex: 1, backgroundColor: colors.bg },
});
