import type { Rueckmeldungen } from './app';

export type EnrichedRueckmeldungen = Rueckmeldungen & {
  vortragName: string;
};
