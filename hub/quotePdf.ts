import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';
import type {Quote} from './model';

type Text = {
  kind: 'text';
  x: number;
  y: number;
  value: string;
  size: number;
  color: string;
  bold: boolean;
  width: number;
};
type Rect = {kind: 'rect'; x: number; y: number; width: number; height: number; color: string};
type Path = {kind: 'path'; x: number; y: number; d: string; scale: number; color: string};
type Page = (Text | Rect | Path)[];
export type Proposal = {pages: Page[]; bytes: Uint8Array<ArrayBuffer>; filename: string};

const width = 595,
  height = 842,
  left = 44,
  right = width - left,
  area = right - left;
const ink = '#0b1533',
  blue = '#284ed6',
  body = '#283853',
  muted = '#566681',
  line = '#d8e0ed';
const calendar = new Intl.DateTimeFormat('es-PE', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'America/Lima',
});
const date = (value: string) =>
  calendar
    .format(new Date(value.length === 10 ? value + 'T12:00:00-05:00' : value))
    .replace(/\./g, '');
const color = (hex: string) =>
  rgb(
    ...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]),
  );
const clean = (s: string) =>
  s
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .trim();
const money = (symbol: string, value: number) =>
  symbol +
  ' ' +
  value.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});

// Trazados del logotipo de assets/logo.svg. La marca se mantiene vectorial al ampliar e imprimir.
function brand(page: Page) {
  const scale = 133 / 1108,
    y = 34;
  page.push({
    kind: 'path',
    x: left + 11.24 * scale,
    y: y + 5 * scale,
    scale: 0.36 * scale,
    color: blue,
    d: 'M48 124L292 0L482 98L262 208L476 321V446L248 570L142 512V478L411 337L48 139ZM0 144L360 340L269 389L116 307V494L0 429Z',
  });
  const letters: [number, string][] = [
    [
      0,
      'M120 0V28H40C26 28 26 48 40 48H86C139 48 139 124 86 124H3V95H84C98 95 98 75 84 75H40C-13 75 -13 0 40 0Z',
    ],
    [140, 'M0 0H36L71 48L106 0H142L86 78V124H56V78Z'],
    [
      301,
      'M0 124V10Q0 0 10 0H21Q29 0 34 6L99 79V0H130V114Q130 124 120 124H109Q101 124 96 118L31 45V124Z',
    ],
    [461, 'M0 124V0H78C135 0 135 90 78 90H31V124ZM31 28V62H76C96 62 96 28 76 28Z'],
    [605, 'M0 0H31V95H98V124H0Z'],
    [717, 'M0 124L51 13Q57 0 69 0H79Q91 0 97 13L148 124H114L103 99H45L34 124ZM55 74H93L74 29Z'],
  ];
  for (const [offset, d] of letters)
    page.push({
      kind: 'path',
      x: left + (228 + offset) * scale,
      y: y + 46 * scale,
      scale,
      color: ink,
      d,
    });
}

// Solo las líneas con caracteres ausentes de las fuentes PDF estándar necesitan
// la tipografía local del navegador. La imagen resultante nunca sale del dispositivo.
function localFont(value: string, bold: boolean, size: number) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('No se pudo dibujar el texto.');
  const font = (bold ? 'bold ' : '') + size * 4 + 'px Arial, sans-serif';
  ctx.font = font;
  const w = ctx.measureText(value).width / 4;
  return {
    width: w,
    draw() {
      canvas.width = Math.ceil((w + 4) * 4);
      canvas.height = Math.ceil(size * 1.55 * 4);
      ctx.font = font;
      return {canvas, ctx};
    },
  };
}

export async function createProposal(
  quote: Quote,
  customer: string,
  example = false,
): Promise<Proposal> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(quote.number + ' - ' + quote.title);
  pdf.setAuthor('SYNPLA');
  pdf.setCreator('SYNPLA Hub');
  pdf.setLanguage('es-PE');
  const normal = await pdf.embedFont(StandardFonts.Helvetica),
    strong = await pdf.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(normal.getCharacterSet());
  const isNative = (s: string) => Array.from(s).every((c) => supported.has(c.codePointAt(0)!));
  const widths = [new Map<string, number>(), new Map<string, number>()];
  function measure(value: string, size: number, bold = false) {
    if (!isNative(value)) return localFont(value, bold, size).width;
    const cache = widths[Number(bold)];
    const face = bold ? strong : normal;
    let total = 0;
    for (const ch of value) {
      if (!cache.has(ch)) cache.set(ch, face.widthOfTextAtSize(ch, 1));
      total += cache.get(ch)!;
    }
    return total * size;
  }
  function wrap(value: string, max: number, size: number, bold = false) {
    const result: string[] = [];
    let row = '';
    for (const word of value.split(' ')) {
      const next = row ? row + ' ' + word : word;
      if (measure(next, size, bold) <= max) {
        row = next;
        continue;
      }
      if (row) result.push(row);
      row = '';
      for (const ch of word) {
        if (measure(row + ch, size, bold) > max) {
          result.push(row);
          row = '';
        }
        row += ch;
      }
    }
    if (row) result.push(row);
    return result;
  }

  const pages: Page[] = [];
  let page: Page = [];
  let y = 0;
  function text(
    x: number,
    y: number,
    value: string,
    size: number,
    bold = false,
    color = body,
    end = false,
  ) {
    const width = measure(value, size, bold);
    page.push({kind: 'text', x: end ? x - width : x, y, value, size, color, bold, width});
  }
  function rect(x: number, y: number, width: number, height: number, color: string) {
    page.push({kind: 'rect', x, y, width, height, color});
  }
  function heading(title: string) {
    rect(left, y + 2, 3, 14, blue);
    text(left + 12, y + 14, title, 14, true, ink);
    y += 29;
  }
  function start() {
    page = [];
    pages.push(page);
    brand(page);
    text(right, 41, example ? 'COTIZACIÓN DE EJEMPLO' : 'COTIZACIÓN', 8.6, true, muted, true);
    text(right, 60, quote.number, 15, true, blue, true);
    rect(left, 80, area, 0.8, line);
    y = 104;
  }
  start();
  const title = clean(quote.title).replace(/\n/g, ' ');
  const size = measure(title, 26, true) > area * 2 ? 21 : 26;
  for (const row of wrap(title, area, size, true)) {
    text(left, y + size, row, size, true, ink);
    y += size + 5;
  }
  y += 23;
  const clientWidth = quote.validUntil ? 242 : 372;
  const names = wrap(clean(customer).replace(/\n/g, ' '), clientWidth, 11.8, true);
  text(left, y, 'PREPARADA PARA', 8.1, true, muted);
  names.forEach((s, i) => text(left, y + 18 + i * 15, s, 11.8, true, ink));
  function stamp(x: number, label: string, value: string) {
    text(x, y, label, 8.1, true, muted);
    text(x, y + 18, date(value), 11.3, true, ink);
  }
  stamp(right - (quote.validUntil ? 238 : 108), 'EMISIÓN', quote.createdAt);
  if (quote.validUntil) stamp(right - 108, 'VÁLIDA HASTA', quote.validUntil);
  y += 38 + Math.max(0, names.length - 1) * 15;
  rect(left, y, area, 0.8, line);
  y += 24;

  // Cada bloque conserva sus líneas juntas cuando cabe en una página. Las filas del
  // cotizador mantienen los importes en la columna derecha, incluso si el nombre ocupa dos líneas.
  type Block = {title: string; rows: string[]; price?: string; pad: number};
  const blocks: Block[] = [];
  const fontSize = 11.2,
    leading = 16.5;
  function section(title: string, value: string, prices: boolean) {
    let pad = 0;
    for (const row of clean(value).split('\n')) {
      if (!row.trim()) {
        pad = 8;
        continue;
      }
      const match = prices && row.trim().match(/^(.+?) · (S\/|US\$) (\d{1,8}[.,]\d{2})$/);
      const price = match ? money(match[2], Number(match[3].replace(',', '.'))) : undefined;
      const label = match ? match[1] : row.trim();
      const rows = wrap(
        label,
        area - (price ? Math.max(123, measure(price, fontSize, true) + 15) : 0),
        fontSize,
      );
      blocks.push({title, rows, price, pad});
      pad = price ? 0 : 3;
    }
  }
  section('Alcance del proyecto', quote.description, true);
  section('Plazos y condiciones', quote.terms || '', false);
  const blockHeight = (b: Block) => b.pad + b.rows.length * leading + (b.price ? 11 : 0);
  const totalTop = 674;
  let remaining = blocks.reduce(
    (sum, b, i) =>
      sum + blockHeight(b) + (blocks[i - 1]?.title === b.title ? 0 : i === 0 ? 29 : 47),
    0,
  );
  let current = '';
  for (const b of blocks) {
    const newSection = b.title !== current;
    const space = (newSection ? (current ? 47 : 29) : 0) + blockHeight(b);
    // Reservar las últimas líneas junto al importe evita una página adicional solo con el total.
    const needsRoom = (rest: number) => y + rest > totalTop - 20 && rest <= 108;
    if (needsRoom(remaining) || y + Math.min(space, 120) > 759) {
      start();
      heading(b.title + (newSection ? '' : ' (continuación)'));
    } else if (newSection) {
      if (current) y += 18;
      heading(b.title);
    }
    current = b.title;
    y += b.pad + (b.price ? 4 : 0);
    for (const [i, row] of b.rows.entries()) {
      const rest = remaining - space + (b.rows.length - i) * leading + (b.price ? 7 : 0);
      if (y + leading > 759 || (i > 0 && needsRoom(rest))) {
        start();
        heading(b.title + ' (continuación)');
      }
      text(left, y + 11.5, row, fontSize);
      if (!i && b.price) text(right, y + 11.5, b.price, fontSize, true, ink, true);
      y += leading;
    }
    if (b.price) {
      rect(left, y + 4, area, 0.55, line);
      y += 7;
    }
    remaining -= space;
  }
  if (y > totalTop - 12) start();
  const top = pages.length > 1 ? Math.min(totalTop, y + 30) : totalTop;
  rect(left, top, area, 78, ink);
  rect(left, top, 4, 78, blue);
  const amount = money(quote.currency === 'PEN' ? 'S/' : 'US$', quote.amount);
  const totalSize = Math.min(26, 219 / measure(amount, 1, true));
  const room = area - 20 - measure(amount, totalSize, true) - 145 - 96;
  for (let i = 0; i < Math.min(10, Math.floor(room / 10)); i++) {
    page.push({
      kind: 'path',
      x: left + 145 + i * 10,
      y: top,
      scale: 1,
      color: '#26385e',
      d: 'M0 78L62 46L26 27L78 0H81L29 27L65 46L3 78Z',
    });
  }
  text(left + 20, top + 33, 'Importe total', 13, true, '#ffffff');
  text(
    left + 20,
    top + 52,
    quote.currency === 'PEN' ? 'Soles (PEN)' : 'Dólares de EE. UU. (USD)',
    9.4,
    false,
    '#c7d3ee',
  );
  text(right - 20, top + 48, amount, totalSize, true, '#ffffff', true);
  for (const [index, p] of pages.entries()) {
    page = p;
    rect(left, 778, area, 0.8, line);
    text(left, 801, 'synpla.pages.dev', 9.6, true, blue);
    if (example) text(left + 107, 801, 'Datos y precios ficticios', 9, false, muted);
    text(right, 801, 'Página ' + (index + 1) + ' de ' + pages.length, 9, false, muted, true);

    const sheet = pdf.addPage([width, height]);
    for (const item of p) {
      const x = item.x,
        y = height - item.y,
        fill = color(item.color);
      if (item.kind === 'rect')
        sheet.drawRectangle({
          x,
          y: y - item.height,
          width: item.width,
          height: item.height,
          color: fill,
        });
      else if (item.kind === 'path')
        sheet.drawSvgPath(item.d, {x, y, scale: item.scale, color: fill});
      else if (isNative(item.value))
        sheet.drawText(item.value, {
          x,
          y,
          font: item.bold ? strong : normal,
          size: item.size,
          color: fill,
        });
      else {
        const {canvas, ctx} = localFont(item.value, item.bold, item.size).draw();
        ctx.fillStyle = item.color;
        ctx.fillText(item.value, 8, item.size * 4.4);
        const image = await pdf.embedPng(canvas.toDataURL('image/png'));
        sheet.drawImage(image, {
          x: x - 2,
          y: y + item.size * 1.1 - canvas.height / 4,
          width: canvas.width / 4,
          height: canvas.height / 4,
        });
      }
    }
  }
  const bytes = new Uint8Array(await pdf.save());
  return {pages, bytes, filename: 'SYNPLA-' + quote.number.replace(/[^\w-]/g, '') + '.pdf'};
}
