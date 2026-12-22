const PALETTE = ["#f4a259", "#5b8e7d", "#bc4b51", "#8cb369", "#7d8bd6", "#e9c46a", "#4ecdc4", "#c77dff"];

export function agentColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
