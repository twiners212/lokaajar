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
        backgroundColor: "#FDFDFF",
        padding: "44px",
        fontFamily: "sans-serif",
        color: "#0D0D12",
      }}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "row",
          backgroundColor: "#FFFFFF",
          border: "1px solid #E2E2EE",
          borderRadius: "22px",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: "10px",
            height: "100%",
            backgroundColor: "#0F62FE",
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
              <svg width="44" height="44" viewBox="0 0 256 256" fill="none">
                <path
                  fill="#0F62FE"
                  fillRule="evenodd"
                  d="M38 28 H70 V188 H218 Q228 188 228 198 V218 Q228 228 218 228 H38 Q28 228 28 218 V38 Q28 28 38 28 Z M143 28 H183 L220 166 H189.8 L183.4 142 H142.6 L136.2 166 H106 Z M148.5 120 H177.5 L163 66 Z"
                />
              </svg>
              <span
                style={{
                  fontSize: "28px",
                  fontWeight: 700,
                  color: "#0D0D12",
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
                backgroundColor: "#F0F2FF",
                border: "1px solid #E2E2EE",
                borderRadius: "9999px",
                padding: "8px 18px",
                fontSize: "18px",
                fontWeight: 600,
                color: "#6B46FF",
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
                color: "#0D0D12",
                display: "flex",
              }}
            >
              Ruang Kerja Akademik Terpadu untuk Sekolah Indonesia
            </div>
            <div
              style={{
                fontSize: "23px",
                lineHeight: 1.45,
                color: "#62627A",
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
              borderTop: "1px solid #E2E2EE",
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
                    backgroundColor: "#F1F1F8",
                    border: "1px solid #E2E2EE",
                    borderRadius: "10px",
                    padding: "10px 16px",
                    fontSize: "18px",
                    fontWeight: 600,
                    color: "#0D0D12",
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
                color: "#0F62FE",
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
