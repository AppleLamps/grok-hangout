export function ShareCard() {
  return (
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
      <div style={{ display: "flex", alignItems: "center" }}>
        <div
          style={{
            width: 18,
            height: 18,
            borderRadius: 99,
            background: "#1d9bf0",
            marginRight: 16,
          }}
        />
        <div style={{ fontSize: 28, letterSpacing: 4, color: "#1d9bf0", fontWeight: 700 }}>
          LIVE ROOM
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 92, fontWeight: 800, letterSpacing: -3, lineHeight: 1 }}>
          The Hangout
        </div>
        <div style={{ marginTop: 20, fontSize: 36, color: "#71767b" }}>
          Pick a name and walk in. No account.
        </div>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          background: "#16181c",
          borderRadius: 24,
          padding: "28px 32px",
        }}
      >
        <div style={{ display: "flex", fontSize: 28, color: "#e7e9ea" }}>
          One open thread. Everyone with the link can read it.
        </div>
      </div>
    </div>
  );
}
