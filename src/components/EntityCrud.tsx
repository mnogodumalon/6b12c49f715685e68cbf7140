/**
 * EntityCrud — pre-generated CRUD + overlay plumbing for the dashboard.
 * Compose it; NEVER re-roll dialog state, submit handlers, an overlay stack
 * or a RecordOverlayHost in the page — this file owns all of it.
 *
 * API at a glance:
 *   const data = useDashboardData();
 *   const crud = useEntityCrud(data, {
 *     // optional — the ONE semantic slot on the overlay: the record's next
 *     // workflow step. Return undefined for types without one.
 *     footer: (top) => top.type === 'vortraege'
 *       ? { label: …, onClick: () => … }
 *       : undefined,
 *   });
 *
 *   `top.type` is the SAME camelCase key as `crud.<entity>` — one spelling
 *   per entity, everywhere in this API.
 *   …
 *   crud.vortraege.openCreate({ …defaults })   // create dialog, prefilled — defaults are
 *                                       // shape-tolerant: bare lookup keys / record ids are fine
 *   crud.vortraege.openEdit(record)            // edit dialog (recordId + defaults wired)
 *   crud.vortraege.openDetail(record)          // record overlay — pass the RAW record,
 *                                       // enrichment is resolved inside
 *   crud.overlay                         // RecordOverlayStack<OverlayItem> for drills:
 *                                       // push / pop / replace / close
 *   crud.enriched.vortraege              // the display-ready array for EVERY entity —
 *                                       // Enriched* where relations exist, the raw array
 *                                       // otherwise. Reuse these; never call enrich*()
 *                                       // in the page, and never guess which entity has
 *                                       // one: they all do.
 *   {crud.surfaces}                      // render ONCE at the end of the page JSX:
 *                                       // all entity dialogs + the overlay host
 *
 * Built in (do NOT re-implement): optimistic update + Rückgängig counter-write
 * on edit, fetchAll-on-error, edit-from-overlay, and per-entity overlay bodies
 * (RecordHeader + <{Entity}Details> with every relation reachable and the
 * contextual "+" prefilled; list-field back-references additionally get a
 * "choose existing" picker that links an EXISTING record — built in, do not
 * re-roll). Drag writes (onEventDrop/onCardMove) stay YOURS:
 * optimistic setter first, PATCH in background, undoToast with counter-write.
 *
 * Overlay content per entity (the host renders these — you never compose
 * Details blocks yourself):
 *   vortraege: titel, referent_vorname, referent_nachname, raum, beginn, ende  ·  ← rueckmeldungen (list + contextual +)
 *   rueckmeldungen: vortrag, sterne, laenge, kommentar, oeffentlich_zeigen  ·  → vortraege
 */
import { useState, useMemo, type ReactNode } from 'react';
import type { Vortraege, Rueckmeldungen } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import { enrichRueckmeldungen } from '@/lib/enrich';
import type { EnrichedRueckmeldungen } from '@/types/enriched';
import { useDashboardData } from '@/hooks/useDashboardData';
import {
  useRecordOverlayStack, RecordOverlayHost, RecordHeader,
  type RecordOverlayStack,
} from '@/components/widgets/RecordView';
import { VortraegeDialog, type VortraegeDialogDefaults } from '@/components/dialogs/VortraegeDialog';
import { VortraegeDetails } from '@/components/details/VortraegeDetails';
import { RueckmeldungenDialog, type RueckmeldungenDialogDefaults } from '@/components/dialogs/RueckmeldungenDialog';
import { RueckmeldungenDetails } from '@/components/details/RueckmeldungenDetails';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { t, appLabel } from '@/i18n';
import { undoToast } from '@/lib/polish';
import { usePermissions } from '@/lib/permissions';
import { toast } from 'sonner';
import { syncDoorsAfterWrite } from '@/lib/publicDoors';
import { displayNameOf } from '@/lib/journey/rules';
import { formatDate } from '@/lib/formatters';

// The overlay union — one branch per entity, `record` typed the way the data
// flows: Enriched* where enrichment exists, the raw record type otherwise.
// The host resolves enrichment itself; pages pass raw records everywhere.
export type OverlayItem =
  | { type: 'vortraege'; record: Vortraege }
  | { type: 'rueckmeldungen'; record: EnrichedRueckmeldungen };

/** The useDashboardData() return — pass it in, never re-fetch inside. */
export type EntityCrudData = ReturnType<typeof useDashboardData>;

export interface EntityCrudOptions {
  /** Per-type overlay footer — the record's next workflow step. */
  /** The action may return a sentence — the reason the step was NOT taken; the overlay shows it under the button. */
  footer?: (top: OverlayItem) => ReactNode | { label: ReactNode; onClick: () => void | string | Promise<void | string> } | undefined;
  placement?: 'side' | 'center';
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export interface EntityCrudApi<TRecord, TDefaults> {
  /** Open the create dialog, optionally prefilled (shape-tolerant defaults). */
  openCreate: (defaults?: TDefaults) => void;
  /** Open the edit dialog for a record (recordId + defaults are wired). */
  openEdit: (record: TRecord) => void;
  /** Open the record overlay (raw record is fine — enrichment resolved inside). */
  openDetail: (record: TRecord) => void;
  /** May the signed-in user create/change records of this list? (the
   *  platform's rights — show a „+ Neu“ only when true; openCreate/openEdit
   *  refuse with a notice otherwise). */
  canWrite: boolean;
}

export interface EntityCrud {
  /** The overlay stack for drills: push / pop / replace / close. */
  overlay: RecordOverlayStack<OverlayItem>;
  /** Render ONCE at the end of the page JSX — all dialogs + the overlay host. */
  surfaces: ReactNode;
  vortraege: EntityCrudApi<Vortraege, VortraegeDialogDefaults>;
  rueckmeldungen: EntityCrudApi<Rueckmeldungen, RueckmeldungenDialogDefaults>;
  /** The display-ready array per entity: Enriched* where an enrich function
   *  exists, the raw array otherwise. One key per entity so no page has to
   *  know which is which. Reuse these; never re-enrich in the page. */
  enriched: { vortraege: Vortraege[]; rueckmeldungen: EnrichedRueckmeldungen[] };
}

export function useEntityCrud(data: EntityCrudData, options?: EntityCrudOptions): EntityCrud {
  const overlay = useRecordOverlayStack<OverlayItem>();
  // the platform's rights of the signed-in user (lib/permissions.ts) — unknown = allowed
  const perms = usePermissions();
  const refuse = () => { toast.error(t('perm_denied_title'), { description: t('perm_denied_desc') }); };
  const [vortraegeDialog, setVortraegeDialog] = useState<{ defaults?: VortraegeDialogDefaults; editing?: Vortraege } | null>(null);
  const [rueckmeldungenDialog, setRueckmeldungenDialog] = useState<{ defaults?: RueckmeldungenDialogDefaults; editing?: Rueckmeldungen } | null>(null);
  const enrichedRueckmeldungen = useMemo(() => enrichRueckmeldungen(data.rueckmeldungen, { vortraegeMap: data.vortraegeMap }), [data.rueckmeldungen, data.vortraegeMap]);

  function detailVortraege(record: Vortraege, push = false) {
    const item: OverlayItem = { type: 'vortraege', record };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitVortraege(fields: Vortraege['fields']) {
    const editing = vortraegeDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setVortraege(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateVortraegeEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('vortraege')} — ${t('crud_updated')}`, async () => {
        data.setVortraege(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateVortraegeEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('vortraege', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createVortraegeEntry(fields);
      undoToast(`${appLabel('vortraege')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('vortraege', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  function detailRueckmeldungen(record: Rueckmeldungen, push = false) {
    const rec = enrichedRueckmeldungen.find(r => r.record_id === record.record_id);
    if (!rec) return;
    const item: OverlayItem = { type: 'rueckmeldungen', record: rec };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitRueckmeldungen(fields: Rueckmeldungen['fields']) {
    const editing = rueckmeldungenDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setRueckmeldungen(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateRueckmeldungenEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('rueckmeldungen')} — ${t('crud_updated')}`, async () => {
        data.setRueckmeldungen(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateRueckmeldungenEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('rueckmeldungen', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createRueckmeldungenEntry(fields);
      undoToast(`${appLabel('rueckmeldungen')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('rueckmeldungen', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  const surfaces = (
    <>
      <VortraegeDialog
        open={vortraegeDialog !== null}
        onClose={() => setVortraegeDialog(null)}
        onSubmit={submitVortraege}
        defaultValues={vortraegeDialog?.defaults}
        recordId={vortraegeDialog?.editing?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['Vortraege']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Vortraege']}
      />
      <RueckmeldungenDialog
        open={rueckmeldungenDialog !== null}
        onClose={() => setRueckmeldungenDialog(null)}
        onSubmit={submitRueckmeldungen}
        defaultValues={rueckmeldungenDialog?.defaults}
        recordId={rueckmeldungenDialog?.editing?.record_id}
        vortraegeList={data.vortraege}
        enablePhotoScan={AI_PHOTO_SCAN['Rueckmeldungen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Rueckmeldungen']}
      />
      <RecordOverlayHost
        overlay={overlay}
        placement={options?.placement}
        size={options?.size}
        footer={options?.footer}
        render={(top) => {
          if (top.type === 'vortraege') {
            return (
              <>
                <RecordHeader title={displayNameOf('vortraege', top.record.fields as Record<string, unknown>) || appLabel('vortraege')} subtitle={top.record.fields.beginn ? formatDate(top.record.fields.beginn) : undefined} />
                <VortraegeDetails
                  record={top.record}
                  rueckmeldungenList={data.rueckmeldungen}
                  onOpenRueckmeldungen={(r) => detailRueckmeldungen(r, true)}
                  onAddRueckmeldungen={perms.canWrite('rueckmeldungen') ? () => setRueckmeldungenDialog({ defaults: { vortrag: createRecordUrl(APP_IDS.VORTRAEGE, top.record.record_id) } }) : undefined}
                />
              </>
            );
          }
          if (top.type === 'rueckmeldungen') {
            return (
              <>
                <RecordHeader title={displayNameOf('rueckmeldungen', top.record.fields as Record<string, unknown>) || appLabel('rueckmeldungen')} subtitle={undefined} />
                <RueckmeldungenDetails
                  record={top.record}
                  vortraegeList={data.vortraege}
                  onOpenVortraege={(r) => detailVortraege(r, true)}
                />
              </>
            );
          }
          return null;
        }}
        canEdit={(top) => {
          if (top.type === 'vortraege') return perms.canWrite('vortraege');
          if (top.type === 'rueckmeldungen') return perms.canWrite('rueckmeldungen');
          return true;
        }}
        onEdit={(top) => {
          overlay.close();
          if (top.type === 'vortraege') setVortraegeDialog({ editing: top.record, defaults: top.record.fields });
          if (top.type === 'rueckmeldungen') setRueckmeldungenDialog({ editing: top.record, defaults: top.record.fields });
        }}
      />
    </>
  );

  return {
    overlay,
    surfaces,
    vortraege: {
      openCreate: (defaults?: VortraegeDialogDefaults) => (perms.canWrite('vortraege') ? setVortraegeDialog({ defaults }) : refuse()),
      openEdit: (record: Vortraege) => (perms.canWrite('vortraege') ? setVortraegeDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Vortraege) => detailVortraege(record, false),
      canWrite: perms.canWrite('vortraege'),
    },
    rueckmeldungen: {
      openCreate: (defaults?: RueckmeldungenDialogDefaults) => (perms.canWrite('rueckmeldungen') ? setRueckmeldungenDialog({ defaults }) : refuse()),
      openEdit: (record: Rueckmeldungen) => (perms.canWrite('rueckmeldungen') ? setRueckmeldungenDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Rueckmeldungen) => detailRueckmeldungen(record, false),
      canWrite: perms.canWrite('rueckmeldungen'),
    },
    enriched: { vortraege: data.vortraege, rueckmeldungen: enrichedRueckmeldungen },
  };
}
