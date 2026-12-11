import { View } from "react-native";
import { WebView } from "react-native-webview";

import { LeafletMapProps, useLeaflet } from "@/src/components/leaflet";
import { reportError } from "@/src/crash";

export default function LeafletMap(props: LeafletMapProps) {
  const { html, handle } = useLeaflet(props);
  return (
    <View style={[{ overflow: "hidden" }, props.style]} testID={props.testID}>
      <WebView
        originWhitelist={["*"]}
        source={{ html, baseUrl: "https://leabatna.local/" }}
        onMessage={(e) => handle(e.nativeEvent.data)}
        onError={(e) => reportError(new Error(`Map WebView: ${e.nativeEvent.description}`), { screen: "map" })}
        javaScriptEnabled
        domStorageEnabled
        nestedScrollEnabled
        scrollEnabled={false}
        style={{ flex: 1, backgroundColor: "transparent" }}
      />
    </View>
  );
}
