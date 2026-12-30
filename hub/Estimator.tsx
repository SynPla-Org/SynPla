import {useState} from 'react';
import {Calculator, ChevronDown, Plus, X, ArrowDownToLine} from 'lucide-react';
import {money, type Quote} from './model';
import {features, products, estimate, cost, units, type Feature} from './pricing';
import './estimator.css';
export {breakdownError} from './pricing';

export function Estimator({
  quote,
  apply,
  expanded = false,
}: {
  quote: Quote;
  apply: (next: Quote) => void;
  expanded?: boolean;
}) {
  const [visible, toggle] = useState(expanded);
  const [index, pick] = useState(0);
  const [lists, setLists] = useState<Record<number, Feature[]>>(() => ({0: features(0)}));
  const items = lists[index] ?? features(index);
  const setItems = (next: Feature[]) => setLists({...lists, [index]: next});
  const [rate, setRate] = useState('');
  const [currency, setCurrency] = useState(quote.currency);
  const [confirm, setConfirm] = useState(false);
  const [previous, setPrevious] = useState('');
  function update(i: number, value: Partial<Feature>) {
    setItems(items.map((item, j) => (j === i ? {...item, ...value} : item)));
    setConfirm(false);
  }
  const selected = items.filter((f) => f.selected);
  const hours = selected.reduce((n, f) => n + units(f.hours), 0) / 100;
  const result = estimate(items, rate, currency);
  const signature = JSON.stringify([quote.title, quote.description, quote.amount, quote.currency]);
  function usePrice() {
    if (!result) return;
    if (
      !confirm &&
      signature !== previous &&
      (quote.description.trim() || quote.amount || quote.title.trim())
    ) {
      setConfirm(true);
      return;
    }
    const title = products[index].name;
    apply({...quote, title, description: result.description, amount: result.total, currency});
    setPrevious(JSON.stringify([title, result.description, result.total, currency]));
    setConfirm(false);
    toggle(false);
  }
  return (
    <div
      className="estimator"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
    >
      <button
        className="est-toggle"
        type="button"
        aria-expanded={visible}
        onClick={() => {
          toggle(!visible);
          setConfirm(false);
        }}
      >
        <Calculator size={18} /> Cotizador por funcionalidades <ChevronDown size={16} />
      </button>
      {visible && (
        <div className="est-details">
          <div className="est-head">
            <img src="/assets/logo.svg" alt="SYNPLA" />
            <span>Presupuesto estimado</span>
          </div>
          <div className="est-tools">
            <label>
              Tipo de producto
              <select
                className="qt-field"
                value={index}
                onChange={(e) => {
                  pick(Number(e.target.value));
                  setConfirm(false);
                }}
              >
                {products.map((p, i) => (
                  <option key={p.name} value={i}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Moneda
              <select
                className="qt-field"
                value={currency}
                onChange={(e) => {
                  setCurrency(e.target.value as Quote['currency']);
                  setRate('');
                  setConfirm(false);
                }}
              >
                <option>PEN</option>
                <option>USD</option>
              </select>
            </label>
            <label>
              Tarifa por hora
              <input
                className="qt-field"
                inputMode="decimal"
                maxLength={10}
                placeholder="Tu tarifa"
                value={rate}
                onChange={(e) => {
                  setRate(e.target.value);
                  setConfirm(false);
                }}
              />
            </label>
          </div>
          <p>
            Las horas son ejemplos editables. En el PDF solo se muestran las funcionalidades
            elegidas y sus precios.
          </p>
          <div className="est-grid est-labels">
            <span>Funcionalidad</span>
            <span>Horas</span>
            <span>Precio</span>
          </div>
          {items.map((f, i) => (
            <div
              className={'est-grid est-item' + (f.selected ? '' : ' est-off')}
              key={index + '-' + i}
            >
              <div className="est-feature">
                <label>
                  <input
                    type="checkbox"
                    aria-label={f.name || 'Incluir adicional'}
                    checked={f.selected}
                    onChange={(e) => update(i, {selected: e.target.checked})}
                  />
                  {!f.custom && f.name}
                </label>
                {f.custom && (
                  <>
                    <input
                      type="text"
                      aria-label="Funcionalidad adicional"
                      placeholder="Descripción"
                      className="qt-field"
                      maxLength={84}
                      value={f.name}
                      onChange={(e) => update(i, {name: e.target.value})}
                    />
                    <button
                      type="button"
                      aria-label="Quitar adicional"
                      onClick={() => {
                        setItems(items.filter((_, j) => i !== j));
                        setConfirm(false);
                      }}
                    >
                      <X size={16} />
                    </button>
                  </>
                )}
              </div>
              <input
                aria-label={'Horas de ' + (f.name || 'adicional')}
                disabled={!f.selected}
                className="qt-field"
                maxLength={8}
                inputMode="decimal"
                value={f.hours}
                onChange={(e) => update(i, {hours: e.target.value})}
              />
              <span>
                {f.selected && cost(f.hours, rate)
                  ? money(cost(f.hours, rate) / 100, currency)
                  : '—'}
              </span>
            </div>
          ))}
          {items.length < 18 && (
            <button
              type="button"
              className="text-link"
              onClick={() => {
                setItems([...items, {name: '', hours: '1', custom: true, selected: true}]);
                setConfirm(false);
              }}
            >
              <Plus size={16} />
              Añadir funcionalidad
            </button>
          )}
          <div className="est-total" aria-live="polite">
            <span>
              {selected.length} partidas · {hours} h
            </span>
            <strong>{result ? money(result.total, currency) : '—'}</strong>
          </div>
          {!result && (
            <p>
              {!units(rate)
                ? 'Escribe tu tarifa para calcular el total.'
                : 'Selecciona al menos una partida con nombre y horas positivas. Revisa que los importes estén dentro del límite.'}
            </p>
          )}
          {confirm && (
            <p role="alert">
              Se reemplazarán el título, el alcance, la moneda y el importe actuales.
            </p>
          )}
          <button type="button" className="qt-btn qt-primary" disabled={!result} onClick={usePrice}>
            <ArrowDownToLine size={16} />
            {confirm ? 'Confirmar reemplazo' : 'Aplicar a la cotización'}
          </button>
        </div>
      )}
    </div>
  );
}
