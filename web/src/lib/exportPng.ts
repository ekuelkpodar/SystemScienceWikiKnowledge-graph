// Export an on-screen SVG chart as a 2x PNG (for LinkedIn posts). Charts use explicit
// attributes and system fonts, so the serialised SVG renders the same outside the page.
export async function exportSvgAsPng(svg: SVGSVGElement, filename: string, title?: string) {
  const { width, height } = svg.getBoundingClientRect();
  const pad = 24;
  const titleH = title ? 40 : 0;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  inlineStyles(svg, clone);
  const xml = new XMLSerializer().serializeToString(clone);
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
  await img.decode();

  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = (width + pad * 2) * scale;
  canvas.height = (height + pad * 2 + titleH + 22) * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.fillStyle = "#14171c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (title) {
    ctx.fillStyle = "#efefef";
    ctx.font = "600 18px system-ui, -apple-system, 'Segoe UI', sans-serif";
    ctx.fillText(title, pad, pad + 18);
  }
  ctx.drawImage(img, pad, pad + titleH, width, height);
  ctx.fillStyle = "#8a8f99";
  ctx.font = "11px system-ui, -apple-system, 'Segoe UI', sans-serif";
  ctx.fillText("Source: Wikidata (CC0) · Systems Science Genealogy", pad, pad + titleH + height + 16);

  const a = document.createElement("a");
  a.download = filename;
  a.href = canvas.toDataURL("image/png");
  a.click();
}

/** Copy the computed paint/text styles that CSS classes provide onto the clone. */
function inlineStyles(src: Element, dst: Element) {
  const cs = getComputedStyle(src);
  const props = ["fill", "stroke", "stroke-width", "stroke-opacity", "fill-opacity", "opacity", "font-size", "font-weight", "text-anchor", "dominant-baseline"];
  const style = props.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";");
  (dst as HTMLElement).setAttribute("style", `${style};font-family:system-ui,-apple-system,'Segoe UI',sans-serif`);
  for (let i = 0; i < src.children.length; i++) inlineStyles(src.children[i], dst.children[i]);
}
