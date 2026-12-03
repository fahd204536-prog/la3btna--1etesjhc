import { View } from "react-native";
import { WebView } from "react-native-webview";

import { LeafletMapProps, useLeaflet } from "@/src/components/leaflet";

export default function LeafletMap(props: LeafletMapProps) {
  const { html, handle } = useLeaflet(props);
  return (
    <View style={[{ overflow: "hidden" }, props.style]} testID={props.testID}>
      <WebView
        originWhitelist={["*"]}
        source={{ html, baseUrl: "https://leabatna.local/" }}
        onMessage={(e) => handle(e.nativeEvent.data)}
        javaScriptEnabled
        domStorageEnabled
        nestedScrollEnabled
        scrollEnabled={false}
        style={{ flex: 1, backgroundColor: "transparent" }}
      />
    </View>
  );
}
