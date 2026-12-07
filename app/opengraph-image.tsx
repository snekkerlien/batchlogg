import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "Batchlogg — the complete brewing workspace";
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
          justifyContent: "center",
          padding: "80px",
          color: "white",
          background: "linear-gradient(135deg, #052e16 0%, #0a0a0a 70%)",
        }}
      >
        <div style={{ fontSize: 120, fontWeight: 700, color: "#86efac" }}>Batchlogg</div>
        <div style={{ fontSize: 44, marginTop: 24, opacity: 0.85, maxWidth: 900 }}>
          Plan a brew. Track every step. Improve the next.
        </div>
        <div style={{ fontSize: 30, marginTop: 40, opacity: 0.6 }}>
          Batches · Recipes · Inventory · Community
        </div>
      </div>
    ),
    size,
  );
}
