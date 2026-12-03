import { ImageResponse } from "next/og";

export const alt = "LokaAjar — Ruang Kerja Akademik Terpadu K-12";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

const CAPABILITY_PILLS = [
  "Kurikulum 13/2025",
  "CBT Offline & 3-Strike",
  "Analisis CTT & e-Rapor",
] as const;

/**
 * Dynamic 1200x630 OpenGraph / Twitter social card following Editorial Academic Clarity tokens.
 */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        backgroundColor: "#FAF9F6",
        padding: "44px",
        fontFamily: "sans-serif",
        color: "#111827",
      }}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "row",
          backgroundColor: "#FFFFFF",
          border: "1px solid #DDE2EC",
          borderRadius: "16px",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: "10px",
            height: "100%",
            backgroundColor: "#1E40AF",
            display: "flex",
            flexShrink: 0,
          }}
        />

        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "48px 56px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              width: "100%",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <div
                style={{
                  width: "44px",
                  height: "44px",
                  borderRadius: "10px",
                  backgroundColor: "#1E40AF",
                  display: "flex",
                  padding: "9px",
                  gap: "4px",
                }}
              >
                <div
                  style={{
                    width: "11px",
                    height: "26px",
                    borderRadius: "2px",
                    backgroundColor: "#FFFFFF",
                    display: "flex",
                  }}
                />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                  }}
                >
                  <div
                    style={{
                      width: "11px",
                      height: "11px",
                      borderRadius: "2px",
                      backgroundColor: "#FFFFFF",
                      display: "flex",
                    }}
                  />
                  <div
                    style={{
                      width: "11px",
                      height: "11px",
                      borderRadius: "2px",
                      backgroundColor: "#93C5FD",
                      display: "flex",
                    }}
                  />
                </div>
              </div>
              <span
                style={{
                  fontSize: "28px",
                  fontWeight: 700,
                  color: "#111827",
                  letterSpacing: "-0.02em",
                }}
              >
                LokaAjar
              </span>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                backgroundColor: "#EFF6FF",
                border: "1px solid #BFDBFE",
                borderRadius: "9999px",
                padding: "8px 18px",
                fontSize: "18px",
                fontWeight: 600,
                color: "#1E40AF",
              }}
            >
              Permendikdasmen 13/2025
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div
              style={{
                fontSize: "48px",
                fontWeight: 700,
                lineHeight: 1.18,
                letterSpacing: "-0.025em",
                color: "#111827",
                display: "flex",
              }}
            >
              Ruang Kerja Akademik Terpadu untuk Sekolah Indonesia
            </div>
            <div
              style={{
                fontSize: "23px",
                lineHeight: 1.45,
                color: "#4B5565",
                display: "flex",
              }}
            >
              Administrasi kurikulum terhubung, ujian ponsel tahan sinyal putus, analisis butir soal
              otomatis, dan permainan kelas dalam satu langganan sekolah.
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "1px solid #DDE2EC",
              paddingTop: "24px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              {CAPABILITY_PILLS.map((pill) => (
                <div
                  key={pill}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    backgroundColor: "#F1F3F7",
                    border: "1px solid #DDE2EC",
                    borderRadius: "8px",
                    padding: "10px 16px",
                    fontSize: "18px",
                    fontWeight: 600,
                    color: "#111827",
                  }}
                >
                  {pill}
                </div>
              ))}
            </div>

            <span
              style={{
                fontSize: "18px",
                fontWeight: 600,
                color: "#1E40AF",
              }}
            >
              Uji Coba 30 Hari
            </span>
          </div>
        </div>
      </div>
    </div>,
    {
      ...size,
    }
  );
}
