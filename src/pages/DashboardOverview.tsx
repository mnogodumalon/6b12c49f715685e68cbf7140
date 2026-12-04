import { useMemo, useState } from 'react';
import { format, parseISO, isValid } from 'date-fns';
import { IconPlus, IconPresentation, IconQuestionMark, IconQrcode, IconStar, IconMessage } from '@tabler/icons-react';
import type { DashboardData } from '@/hooks/useDashboardData';
import { useEntityCrud } from '@/components/EntityCrud';
import { LOOKUP_OPTIONS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import { lookupKey } from '@/lib/formatters';
import { tx, appLabel } from '@/i18n';
import { countOf } from '@/config/plan';
import { useClock, gruss, namen } from '@/lib/polish';
import { DashboardGrid } from '@/components/DashboardGrid';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { WorkList } from '@/components/WorkList';
import { KanbanWidget } from '@/components/widgets/KanbanWidget';
import { ChartWidget } from '@/components/widgets/ChartWidget';
import { VortragBewertenQr } from '@/components/widgets/JoinQr';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

function timeOf(s?: string): string {
  if (!s) return '';
  const d = parseISO(s);
  return isValid(d) ? format(d, 'HH:mm') : '';
}

export default function DashboardOverview({ data }: { data: DashboardData }) {
  const { vortraege } = data;
  const crud = useEntityCrud(data);
  const enrichedRueckmeldungen = crud.enriched.rueckmeldungen;
  const clock = useClock();
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [qrId, setQrId] = useState<string>('');

  // Auswertung je Vortrag: Anzahl + Sterne-Durchschnitt
  const stats = useMemo(() => {
    const m = new Map<string, { n: number; sum: number; rated: number }>();
    for (const r of enrichedRueckmeldungen) {
      const id = extractRecordId(r.fields.vortrag);
      if (!id) continue;
      const s = m.get(id) ?? { n: 0, sum: 0, rated: 0 };
      s.n += 1;
      const stars = Number((lookupKey(r.fields.sterne) ?? '').replace('stern_', ''));
      if (stars >= 1 && stars <= 5) { s.sum += stars; s.rated += 1; }
      m.set(id, s);
    }
    return m;
  }, [enrichedRueckmeldungen]);

  const avgOf = (id: string): number | null => {
    const s = stats.get(id);
    return s && s.rated > 0 ? s.sum / s.rated : null;
  };
  const fmtAvg = (v: number) => v.toFixed(1).replace('.', ',');

  const totalRated = enrichedRueckmeldungen.reduce((a, r) => a + (lookupKey(r.fields.sterne) ? 1 : 0), 0);
  const totalSum = enrichedRueckmeldungen.reduce((a, r) => a + Number((lookupKey(r.fields.sterne) ?? '').replace('stern_', '') || 0), 0);
  const overallAvg = totalRated > 0 ? totalSum / totalRated : null;

  const fragen = useMemo(
    () => enrichedRueckmeldungen
      .filter(r => r.fields.oeffentlich_zeigen && (r.fields.kommentar ?? '').trim() !== '')
      .sort((a, b) => (b.createdat ?? '').localeCompare(a.createdat ?? '')),
    [enrichedRueckmeldungen],
  );

  const ohneRueckmeldung = vortraege.filter(v => !stats.get(v.record_id)?.n);

  const nowKey = format(clock, "yyyy-MM-dd'T'HH:mm");
  const laufend = vortraege.filter(v => (v.fields.beginn ?? '') <= nowKey && (v.fields.ende ?? '') >= nowKey);
  const naechster = [...vortraege]
    .filter(v => (v.fields.beginn ?? '') > nowKey)
    .sort((a, b) => (a.fields.beginn ?? '').localeCompare(b.fields.beginn ?? ''))[0];

  const referent = (v: { fields: { referent_vorname?: string; referent_nachname?: string } }) =>
    [v.fields.referent_vorname, v.fields.referent_nachname].filter(Boolean).join(' ');

  const kontext = laufend.length > 0
    ? tx`Gerade laufen: ${namen(laufend.map(v => v.fields.titel ?? ''), 3)}.`
    : naechster
      ? tx`Als Nächstes um ${timeOf(naechster.fields.beginn)} Uhr: ${naechster.fields.titel ?? ''}.`
      : tx`${countOf('vortraege', vortraege.length, appLabel('vortraege'))} im Programm — ${countOf('rueckmeldungen', enrichedRueckmeldungen.length, appLabel('rueckmeldungen'))} bisher.`;

  const columns = (LOOKUP_OPTIONS['vortraege']?.['raum'] ?? []).map(o => ({ key: o.key, label: o.label }));
  const cards = [...vortraege]
    .filter(v => !onlyEmpty || !stats.get(v.record_id)?.n)
    .sort((a, b) => (a.fields.beginn ?? '').localeCompare(b.fields.beginn ?? ''))
    .map(v => {
      const avg = avgOf(v.record_id);
      const n = stats.get(v.record_id)?.n ?? 0;
      const zeit = `${timeOf(v.fields.beginn)}–${timeOf(v.fields.ende)}`;
      return {
        id: v.record_id,
        column: lookupKey(v.fields.raum) ?? '',
        title: v.fields.titel ?? '—',
        subtitle: (
          <span>
            {zeit}{referent(v) ? ` · ${referent(v)}` : ''}
            <br />
            <b>{avg !== null ? `Ø ${fmtAvg(avg)} ★` : tx('Noch keine Bewertung')}</b>
            {n > 0 ? ` · ${countOf('rueckmeldungen', n, appLabel('rueckmeldungen'))}` : ''}
          </span>
        ),
      };
    });

  const qrVortrag = vortraege.find(v => v.record_id === qrId) ?? vortraege[0];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{gruss(clock)}</h1>
          <p className="text-muted-foreground">{kontext}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <a href="#/ansicht/beamer" target="_blank" rel="noreferrer">
              <IconPresentation size={16} className="shrink-0" /> {tx('Beamer-Ansicht')}
            </a>
          </Button>
          {crud.vortraege.canWrite && (
            <Button onClick={() => crud.vortraege.openCreate({})}>
              <IconPlus size={16} className="shrink-0" /> {tx('Neuer Vortrag')}
            </Button>
          )}
        </div>
      </div>

      <DashboardGrid
        variant="wide"
        kpis={
          <StatStrip>
            <StatStripItem
              title={tx('Ø Sterne gesamt')}
              value={overallAvg !== null ? fmtAvg(overallAvg) : '—'}
              icon={<IconStar size={18} className="text-muted-foreground" />}
            />
            <StatStripItem
              title={appLabel('rueckmeldungen')}
              value={enrichedRueckmeldungen.length}
              icon={<IconMessage size={18} className="text-muted-foreground" />}
            />
            <StatStripItem
              title={tx('Ohne Rückmeldung')}
              value={ohneRueckmeldung.length}
              tone={ohneRueckmeldung.length > 0 ? 'warning' : 'default'}
              onClick={() => setOnlyEmpty(f => !f)}
              active={onlyEmpty}
            />
          </StatStrip>
        }
        primary={
          <KanbanWidget
            columns={columns}
            cards={cards}
            onCardClick={c => {
              const v = vortraege.find(x => x.record_id === c.id);
              if (v) crud.vortraege.openDetail(v);
            }}
          />
        }
        aside={
          <>
            <WorkList
              title={tx('Freigegebene Fragen')}
              icon={<IconQuestionMark size={16} />}
              items={fragen.map(r => ({
                id: r.record_id,
                title: r.fields.kommentar ?? '',
                secondLine: <span className="text-muted-foreground">{r.vortragName}</span>,
              }))}
              onItemClick={id => {
                const r = enrichedRueckmeldungen.find(x => x.record_id === id);
                if (r) crud.rueckmeldungen.openDetail(r);
              }}
              empty={{ text: tx('Noch keine Frage zur Anzeige freigegeben.') }}
            />
            <ChartWidget
              title={tx('Wie war die Länge?')}
              rows={enrichedRueckmeldungen.map(r => ({ id: `rueckmeldungen:${r.record_id}`, data: r }))}
              dimension={{ kind: 'category', accessor: r => r.data.fields.laenge }}
            />
            <div className="overflow-hidden rounded-xl border border-border bg-card p-4 space-y-3">
              <div className="flex items-center gap-2 font-medium">
                <IconQrcode size={16} className="shrink-0" />
                <span className="truncate">{tx('QR-Code für die letzte Folie')}</span>
              </div>
              {qrVortrag ? (
                <>
                  <Select value={qrVortrag.record_id} onValueChange={setQrId}>
                    <SelectTrigger className="w-full min-w-0"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {vortraege.map(v => (
                        <SelectItem key={v.record_id} value={v.record_id}>{v.fields.titel ?? v.record_id}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <VortragBewertenQr recordId={qrVortrag.record_id} size={180} />
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{tx('Lege zuerst einen Vortrag an.')}</p>
              )}
            </div>
          </>
        }
      />
      {crud.surfaces}
    </div>
  );
}
