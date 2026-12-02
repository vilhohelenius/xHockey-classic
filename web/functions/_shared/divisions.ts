// Alignment as of 2026-27 (NHL standings API). The same for 2024-25 and 2025-26.
export const CONFERENCES: Record<string, Record<string, string[]>> = {
  East: {
    Atlantic: ["BOS", "BUF", "DET", "FLA", "MTL", "OTT", "TBL", "TOR"],
    Metropolitan: ["CAR", "CBJ", "NJD", "NYI", "NYR", "PHI", "PIT", "WSH"],
  },
  West: {
    Central: ["CHI", "COL", "DAL", "MIN", "NSH", "STL", "UTA", "WPG"],
    Pacific: ["ANA", "CGY", "EDM", "LAK", "SEA", "SJS", "VAN", "VGK"],
  },
};
