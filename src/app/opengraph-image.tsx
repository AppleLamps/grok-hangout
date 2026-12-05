import { ImageResponse } from "next/og";

export const alt = "The Hangout, a live room";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#000000",
          color: "#e7e9ea",
          padding: "72px",
        }}
      >
        <div style={{ display: "flex", fontSize: 28, letterSpacing: 4, color: "#71767b" }}>
          LIVE ROOM
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 96, fontWeight: 800, letterSpacing: -3 }}>The Hangout</div>
          <div style={{ marginTop: 16, fontSize: 36, color: "#71767b" }}>
            Pick a name and walk in. No account.
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
