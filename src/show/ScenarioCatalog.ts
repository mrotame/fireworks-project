export type ScenarioId = 'black' | 'night-beach';

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  shortDescription: string;
  includesWaterSurface: boolean;
  hasAmbientAnimation: boolean;
  hasTerrainSurface: boolean;
  /** Recommended automatic launch depth in cm (1:10 scale: 1 cm = 10 cm in 3D world) */
  defaultLaunchDepthCm: number;
}

export const DEFAULT_SCENARIO_ID: ScenarioId = 'black';

/** Stable binary enum order for .fw v5+ encoding/decoding */
export const SCENARIO_ORDER: readonly ScenarioId[] = ['black', 'night-beach'];

export const SCENARIO_CATALOG: readonly ScenarioDefinition[] = [
  {
    id: 'black',
    name: 'Fundo Preto',
    shortDescription: 'Céu noturno minimalista totalmente preto',
    includesWaterSurface: false,
    hasAmbientAnimation: false,
    hasTerrainSurface: false,
    defaultLaunchDepthCm: 660,
  },
  {
    id: 'night-beach',
    name: 'Praia à Noite',
    shortDescription:
      'Cenário 3D costeiro noturno com nuvens volumétricas, ondas quebrando e areia úmida',
    includesWaterSurface: true,
    hasAmbientAnimation: true,
    hasTerrainSurface: true,
    defaultLaunchDepthCm: 1500,
  },
];

export function isValidScenarioId(value: string): value is ScenarioId {
  return (SCENARIO_ORDER as readonly string[]).includes(value);
}

export function getScenarioDefinition(id: ScenarioId): ScenarioDefinition {
  return (
    SCENARIO_CATALOG.find((entry) => entry.id === id) ?? SCENARIO_CATALOG[0]
  );
}
