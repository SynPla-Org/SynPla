import type {Quote} from './model';
type Module = [string, number];
export const products: {name: string; modules: Module[]; delivery?: Module}[] = [
  {
    name: 'Sistema de gestión ERP',
    modules: [
      ['Base del sistema y permisos', 24],
      ['Inventario y movimientos', 22],
      ['Compras y proveedores', 16],
      ['Ventas y pedidos', 18],
      ['Reportes de gestión', 12],
      ['Facturación electrónica', 32],
    ],
  },
  {
    name: 'Tienda en línea',
    modules: [
      ['Vitrina y catálogo', 20],
      ['Carrito y pedidos', 16],
      ['Pasarela de pago', 14],
      ['Panel de administración', 16],
      ['Envíos por zona', 10],
      ['Cupones y promociones', 6],
    ],
  },
  {
    name: 'Sitio web corporativo',
    modules: [
      ['Diseño y página de inicio', 12],
      ['Servicios y páginas internas', 8],
      ['Formulario y WhatsApp', 4],
      ['Optimización para buscadores', 5],
      ['Blog autogestionable', 12],
      ['Segundo idioma', 6],
    ],
  },
  {
    name: 'CRM comercial',
    modules: [
      ['Clientes y perfiles de acceso', 16],
      ['Embudo de ventas', 12],
      ['Cotizaciones en PDF', 10],
      ['Alertas de seguimiento', 8],
      ['Integración con correo', 6],
      ['Panel de metas', 10],
    ],
  },
  {
    name: 'Aplicación móvil',
    modules: [
      ['Diseño y navegación', 24],
      ['Acceso y perfiles', 16],
      ['API y sincronización', 28],
      ['Notificaciones push', 10],
      ['Mapa y ubicación', 12],
      ['Preparación para tiendas', 12],
    ],
  },
  {
    name: 'Automatización e integraciones',
    modules: [
      ['Análisis y diseño del flujo', 6],
      ['Conexión entre sistemas', 12],
      ['Validación y control de errores', 6],
      ['Avisos por correo', 4],
      ['Panel de seguimiento', 10],
    ],
  },
  {
    name: 'Datos e inteligencia artificial',
    modules: [
      ['Preparación de datos', 12],
      ['Tablero de indicadores', 16],
      ['Actualización automática', 6],
      ['Búsqueda de documentos', 16],
      ['Asistente de consultas', 20],
    ],
  },
  {
    name: 'Software a medida',
    modules: [
      ['Análisis y prototipo', 10],
      ['Interfaz de usuario', 20],
      ['API y base de datos', 22],
      ['Usuarios y permisos', 10],
    ],
  },
  {
    name: 'Soporte y mantenimiento',
    modules: [
      ['Diagnóstico técnico', 4],
      ['Corrección de incidencias', 8],
      ['Optimización de rendimiento', 6],
      ['Actualización de dependencias', 6],
    ],
  },
  {
    name: 'Fotografía',
    modules: [
      ['Planificación de la sesión', 1],
      ['Sesión o cobertura fotográfica', 2],
      ['Selección y edición de fotos', 3],
      ['Retoque adicional', 1],
    ],
    delivery: ['Preparación y entrega de archivos', 1],
  },
];
export type Feature = {name: string; hours: string; selected: boolean; custom?: boolean};
export function features(index: number): Feature[] {
  return [
    ...products[index].modules,
    products[index].delivery ?? (['Pruebas y puesta en producción', 8] as Module),
  ].map(([name, hours], i) => ({
    name,
    hours: String(hours),
    selected: i < 3 || i === products[index].modules.length,
  }));
}
export function units(input: string) {
  if (!/^\d{1,7}(?:[.,]\d{1,2})?$/.test(input)) return 0;
  return Math.round(Number(input.replace(',', '.')) * 100);
}
export function cost(hours: string, rate: string) {
  return Math.round((units(hours) * units(rate)) / 100);
}
export function estimate(features: Feature[], rate: string, currency: Quote['currency']) {
  const chosen = features.filter((f) => f.selected);
  if (!units(rate) || !chosen.length || chosen.some((f) => !f.name.trim() || !cost(f.hours, rate)))
    return null;
  const lines = chosen.map((f) => ({name: f.name.trim(), cents: cost(f.hours, rate)}));
  const total = lines.reduce((n, f) => n + f.cents, 0);
  if (total > 9999999999) return null;
  const symbol = currency === 'PEN' ? 'S/' : 'US$';
  return {
    total: total / 100,
    description: lines
      .map((f) => f.name + ' · ' + symbol + ' ' + (f.cents / 100).toFixed(2))
      .join('\n'),
  };
}
export function breakdownError(q: Quote) {
  const items = q.description
    .split('\n')
    .map((l) => l.trim().match(/^.+ · (S\/|US\$) (\d+[.,]\d{2})$/))
    .filter((m) => m !== null);
  if (!items.length) return '';
  if (items.some((m) => m[1] !== (q.currency === 'PEN' ? 'S/' : 'US$')))
    return 'La moneda del desglose y la del total deben coincidir.';
  const sum = items.reduce((n, m) => n + Math.round(Number(m[2].replace(',', '.')) * 100), 0);
  return sum === Math.round(q.amount * 100)
    ? ''
    : 'El desglose y el importe total no coinciden. Revisa los precios o vuelve a aplicar el cálculo.';
}
