import { createElement, useEffect, useRef } from "react";
import { View } from "react-native";

import { LeafletMapProps, useLeaflet } from "@/src/components/leaflet";

// Web preview: react-native-webview is native-only, so render the same Leaflet page in an iframe.
export default function LeafletMap(props: LeafletMapProps) {
  const { html, handle } = useLeaflet(props);
  const frame = useRef<any>(null);
  const handleRef = useRef(handle);
  handleRef.current = handle;

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (frame.current && e.source === frame.current.contentWindow && typeof e.data === "string") handleRef.current(e.data);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  return (
    <View style={[{ overflow: "hidden" }, props.style]} testID={props.testID}>
      {createElement("iframe", { ref: frame, srcDoc: html, style: { border: 0, width: "100%", height: "100%" } })}
    </View>
  );
}
