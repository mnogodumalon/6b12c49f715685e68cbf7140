/**
 * Beamer Moderation — wählt den Raum am Rand, zeigt den laufenden Vortrag mit
 * Sterne-Durchschnitt, Anzahl der Rückmeldungen und freigegebenen Fragen (neueste oben).
 * Liest alle 15 s live; Teilnehmende bleiben anonym.
 */
import { useState } from 'react';
import { format } from 'date-fns';
import { useLiveRecords } from '@/hooks/useLiveRecords';
import { useClock } from '@/lib/polish';
import { tx, appLabel } from '@/i18n';
import { countOf } from '@/config/plan';
import { LOOKUP_OPTIONS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import { lookupKey } from '@/lib/formatters';

const BODY = { fontSize: 'clamp(1.5rem, 2.8vh, 3rem)' } as const;
const HEAD = { fontSize: 'clamp(2rem, 4.5vh, 4.5rem)' } as const;
const SMALL = { fontSize: 'clamp(1.25rem, 2.2vh, 2.25rem)' } as const;

export default function BeamerView() {
  const clock = useClock();
  const rooms = LOOKUP_OPTIONS['vortraege']?.['raum'] ?? [];
  const [room, setRoom] = useState<string>(rooms[0]?.key ?? '');
  const vortraege = useLiveRecords('vortraege', { intervalMs: 15000, query: { filter: "r.v_beginn <= now() and r.v_ende >= now()" } });
  const rueckmeldungen = useLiveRecords('rueckmeldungen', { intervalMs: 15000 });
  const fragen = useLiveRecords('rueckmeldungen', { intervalMs: 15000, query: { filter: "r.v_oeffentlich_zeigen == True and r.v_kommentar is not None" } });

  void clock;
  const aktuell = vortraege.records.find(v => lookupKey(v.fields.raum) === room);
  const mine = aktuell ? rueckmeldungen.records.filter(r => extractRecordId(r.fields.vortrag) === aktuell.record_id) : [];
  const stars = mine.map(r => Number((lookupKey(r.fields.sterne) ?? '').replace('stern_', ''))).filter(n => n >= 1 && n <= 5);
  const avg = stars.length ? stars.reduce((a, b) => a + b, 0) / stars.length : null;
  const meineFragen = aktuell
    ? fragen.records
        .filter(r => extractRecordId(r.fields.vortrag) === aktuell.record_id && (r.fields.kommentar ?? '').trim() !== '')
        .sort((a, b) => (b.createdat ?? '').localeCompare(a.createdat ?? ''))
    : [];
  const live = !vortraege.stale && !rueckmeldungen.stale && !fragen.stale;
  const referent = aktuell ? [aktuell.fields.referent_vorname, aktuell.fields.referent_nachname].filter(Boolean).join(' ') : '';

  return (
    <main className="flex min-h-dvh flex-col bg-background p-10 text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <span style={SMALL} className="inline-flex items-center gap-2 font-medium">
          <span className={`inline-block h-3 w-3 rounded-full ${live ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          {live ? tx('Live') : tx('Verbindung unterbrochen')}
          <span className="text-muted-foreground"> · {countOf('rueckmeldungen', mine.length, appLabel('rueckmeldungen'))}</span>
        </span>
        <select
          value={room}
          onChange={e => setRoom(e.target.value)}
          style={SMALL}
          className="rounded-lg border border-border bg-card px-4 py-2"
          aria-label={tx('Raum')}
        >
          {rooms.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </header>

      {vortraege.error && vortraege.records.length === 0 && (
        <p role="alert" data-live-error className="mt-6 text-destructive" style={BODY}>
          {vortraege.unauthorized ? tx('Bitte melde dich an, um diese Ansicht zu sehen.') : tx('Die Daten konnten nicht geladen werden.')}
        </p>
      )}

      {rueckmeldungen.error && rueckmeldungen.records.length === 0 && (
        <p role="alert" data-live-error className="mt-6 text-destructive" style={BODY}>
          {rueckmeldungen.unauthorized ? tx('Bitte melde dich an, um diese Ansicht zu sehen.') : tx('Die Daten konnten nicht geladen werden.')}
        </p>
      )}

      {!aktuell ? (
        !vortraege.error && <p className="mt-16 text-center text-muted-foreground" style={HEAD}>{tx('Gerade kein Vortrag')}</p>
      ) : (
        <>
          <section className="mt-8">
            <h1 className="font-semibold" style={HEAD}>{aktuell.fields.titel}</h1>
            {referent && <p className="text-muted-foreground" style={BODY}>{referent}</p>}
            <p className="mt-1 text-muted-foreground" style={SMALL}>
              {format(new Date(aktuell.fields.beginn ?? clock), 'HH:mm')}–{format(new Date(aktuell.fields.ende ?? clock), 'HH:mm')}
            </p>
          </section>
          <section className="mt-8 flex flex-wrap items-end gap-12">
            <div>
              <div className="font-bold leading-none" style={{ fontSize: 'clamp(4rem, 14vh, 12rem)' }}>
                {avg !== null ? avg.toFixed(1).replace('.', ',') : '—'} <span className="text-amber-500">★</span>
              </div>
              <div className="text-muted-foreground" style={SMALL}>{tx('Durchschnitt')}</div>
            </div>
            <div>
              <div className="font-bold leading-none" style={{ fontSize: 'clamp(4rem, 14vh, 12rem)' }}>{mine.length}</div>
              <div className="text-muted-foreground" style={SMALL}>{tx('Rückmeldungen')}</div>
            </div>
          </section>
          <section className="mt-10 flex-1">
            <h2 className="font-semibold" style={BODY}>{tx('Fragen aus dem Publikum')}</h2>
            {fragen.error && fragen.records.length === 0 && (
              <p role="alert" data-live-error className="mt-4 text-destructive" style={BODY}>
                {fragen.unauthorized ? tx('Bitte melde dich an, um diese Ansicht zu sehen.') : tx('Die Daten konnten nicht geladen werden.')}
              </p>
            )}
            <ul className="mt-4 space-y-4">
              {meineFragen.slice(0, 6).map(f => (
                <li key={f.record_id} className="rounded-2xl bg-card p-5 shadow-sm" style={BODY}>{f.fields.kommentar}</li>
              ))}
              {meineFragen.length === 0 && !fragen.error && (
                <li className="text-muted-foreground" style={SMALL}>{tx('Noch keine Fragen freigegeben.')}</li>
              )}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
