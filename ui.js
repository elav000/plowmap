export const $ = id => document.getElementById(id);
export const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function stamp(value) {
  if (value === null || value === "" || !Number.isFinite(new Date(Number(value)).getTime())) return "Unknown";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short"
  }).format(new Date(Number(value)));
}
export function age(value) {
  const minutes = Math.max(0, Math.floor((Date.now() - value) / 60000));
  return minutes < 60 ? minutes + " min ago" : Math.floor(minutes / 60) + "h " + minutes % 60 + "m ago";
}
export function cleanText(value) {
  return String(value ?? "").replace(/<br\s*\/?\s*>/gi, "\n").replace(/<[^>]+>/g, "").trim();
}
export function popup(title, lines = []) {
  const div = document.createElement("div");
  const heading = document.createElement("h3");
  heading.textContent = title;
  div.append(heading);
  for (const line of lines.filter(Boolean)) {
    const p = document.createElement("p");
    p.textContent = line;
    div.append(p);
  }
  return div;
}
export function safeLink(url, label) {
  const a = document.createElement("a");
  a.href = url;
  a.textContent = label;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
export function httpsImage(value) {
  try {
    const url = new URL(String(value).trim());
    if (!["https:", "http:"].includes(url.protocol)) return null;
    url.protocol = "https:";
    return url.href;
  } catch { return null; }
}

