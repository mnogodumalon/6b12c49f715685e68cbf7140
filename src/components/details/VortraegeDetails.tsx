import type { Vortraege, Rueckmeldungen } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import {
  RecordSection, RecordField, RecordRelation, RecordAttachments,
} from '@/components/widgets/RecordView';
import { t, appLabel, fieldLabel } from '@/i18n';
import { SatelliteSection } from '@/components/SatelliteSection';
import { usePermissions } from '@/lib/permissions';
import { displayNameOf } from '@/lib/journey/rules';

export interface VortraegeDetailsProps {
  /** Der Record — enriched oder roh; alle Felder werden hier gerendert. */
  record: Vortraege;
  /** 1:N „Rückmeldungen" (vortrag): VOLLE Liste — der Block filtert auf diesen Record. */
  rueckmeldungenList: Rueckmeldungen[];
  /** Zeilen-Klick → overlay.push auf das Rueckmeldungen-Detail (nie der Edit-Dialog). */
  onOpenRueckmeldungen: (record: Rueckmeldungen) => void;
  /** Kontextuelles „+": öffnet den Rueckmeldungen-Dialog mit diesem Record vorgesetzt. */
  onAddRueckmeldungen?: () => void;
}

export function VortraegeDetails({
  record,
  rueckmeldungenList,
  onOpenRueckmeldungen,
  onAddRueckmeldungen,
}: VortraegeDetailsProps) {
  // attachments are a write to this record — read-only without the platform right
  const perms = usePermissions();
  return (
    <>
      <RecordSection title={t('details')} cols={2}>
        <RecordField label={fieldLabel('vortraege', 'titel')} value={record.fields.titel} format="text" />
        <RecordField label={fieldLabel('vortraege', 'referent_vorname')} value={record.fields.referent_vorname} format="text" />
        <RecordField label={fieldLabel('vortraege', 'referent_nachname')} value={record.fields.referent_nachname} format="text" />
        <RecordField label={fieldLabel('vortraege', 'raum')} value={record.fields.raum} format="pill" />
        <RecordField label={fieldLabel('vortraege', 'beginn')} value={record.fields.beginn} format="datetime" />
        <RecordField label={fieldLabel('vortraege', 'ende')} value={record.fields.ende} format="datetime" />
      </RecordSection>

      <SatelliteSection
        title={appLabel('rueckmeldungen')}
        items={rueckmeldungenList.filter(r => extractRecordId(r.fields.vortrag) === record.record_id)}
        map={r => ({ name: displayNameOf('rueckmeldungen', r.fields as Record<string, unknown>) || appLabel('rueckmeldungen'), meta: undefined })}
        onOpen={onOpenRueckmeldungen}
        onAdd={onAddRueckmeldungen}
        getKey={r => r.record_id}
      />

      <RecordAttachments appId={APP_IDS.VORTRAEGE} recordId={record.record_id} readOnly={!perms.canWrite('vortraege')} />
    </>
  );
}
