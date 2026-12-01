// Shared by server and browser code (no server-only imports here)

export const STATUSES = {
  new: { label: "New", tone: "accent" },
  quoted: { label: "Quoted", tone: "info" },
  won: { label: "Won", tone: "ok" },
  lost: { label: "Lost", tone: "neutral" },
};

export const normEmail = (s) => {
  const m = String(s || "").trim().toLowerCase().match(/[^\s<>"'(),;:]+@[^\s<>"'(),;:]+\.[a-z]{2,}/);
  return m ? m[0] : "";
};

// Digits only, South African numbers as 27XXXXXXXXX ("082 123 4567", "+27 82…", "0027…")
export const normPhone = (s) => {
  let d = String(s || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10 && d.startsWith("0")) d = "27" + d.slice(1);
  return d.length >= 9 && d.length <= 15 ? d : "";
};

export const prettyPhone = (d) => {
  if (/^27\d{9}$/.test(d)) return `0${d.slice(2, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  return d ? "+" + d : "";
};

export const normContact = (kind, v) => (kind === "email" ? normEmail(v) : normPhone(v));
