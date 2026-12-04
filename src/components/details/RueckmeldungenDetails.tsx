import type { Rueckmeldungen, Vortraege } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import {
  RecordSection, RecordField, RecordRelation, RecordAttachments,
} from '@/components/widgets/RecordView';
import { t, appLabel, fieldLabel } from '@/i18n';
import { usePermissions } from '@/lib/permissions';
import { displayNameOf } from '@/lib/journey/rules';

export interface RueckmeldungenDetailsProps {
  /** Der Record — enriched oder roh; alle Felder werden hier gerendert. */
  record: Rueckmeldungen;
  /** N:1-Ziel „Vortraege": volle Liste (Hook-Array) — der Block löst Name + Schlüsselfelder selbst auf. */
  vortraegeList: Vortraege[];
  /** Klick auf die Vortraege-Relation → overlay.push auf dessen Detail. */
  onOpenVortraege?: (record: Vortraege) => void;
}

export function RueckmeldungenDetails({
  record,
  vortraegeList,
  onOpenVortraege,
}: RueckmeldungenDetailsProps) {
  // attachments are a write to this record — read-only without the platform right
  const perms = usePermissions();
  const vortragTarget = vortraegeList.find(r => r.record_id === extractRecordId(record.fields.vortrag));
  return (
    <>
      <RecordSection title={t('details')} cols={2}>
        <RecordField label={fieldLabel('rueckmeldungen', 'sterne')} value={record.fields.sterne} format="pill" />
        <RecordField label={fieldLabel('rueckmeldungen', 'laenge')} value={record.fields.laenge} format="pill" />
        <RecordField label={fieldLabel('rueckmeldungen', 'kommentar')} value={record.fields.kommentar} format="longtext" className="md:col-span-2" />
        <RecordField label={fieldLabel('rueckmeldungen', 'oeffentlich_zeigen')} value={record.fields.oeffentlich_zeigen} format="bool" />
      </RecordSection>

      {/* N:1 — verknüpfte Records: IMMER klickbar, nie eine Text-Sackgasse. */}
      <RecordSection title={t('relations')} cols={1}>
        <RecordRelation
          label={fieldLabel('rueckmeldungen', 'vortrag')}
          name={vortragTarget ? (displayNameOf('vortraege', vortragTarget.fields as Record<string, unknown>) || '—') : '—'}
          meta={[vortragTarget?.fields.referent_vorname, vortragTarget?.fields.referent_nachname].filter(Boolean).join(' · ') || undefined}
          onClick={vortragTarget && onOpenVortraege ? () => onOpenVortraege!(vortragTarget!) : undefined}
        />
      </RecordSection>

      <RecordAttachments appId={APP_IDS.RUECKMELDUNGEN} recordId={record.record_id} readOnly={!perms.canWrite('rueckmeldungen')} />
    </>
  );
}
